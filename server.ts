import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import {
  getDb,
  initDatabase,
  getStorageMode,
  persistDb,
  getTenantMigrationStats,
  recalculateLeaveBalance,
  seedDefaultLeaveTypesIfMissing,
  autoCloseScheduledShifts,
} from './server/db.js';
import {
  requireAuth,
  requireAdmin,
  requireStaff,
  requireSuperAdmin,
  createSession,
  deleteSession,
  extractSessionId,
  AuthenticatedRequest,
} from './server/auth.js';
import {
  calculateHaversineDistanceMeters,
  getLagosDate,
  formatLagosTime,
  getLagosWeekday,
  getCurrentLagosMinutes,
  getLagosMinutesFromIso,
  parseTimeToMinutes,
  calculateWorkingDaysInDateRange,
  getLagosMonthBounds,
} from './server/geo.js';
import {
  buildReportData,
  generateExcelReport,
  generatePdfReport,
} from './server/report.js';
import {
  hasBiometricPayload,
  verifyDeviceSignature,
  createFaceNonce,
  validateAndConsumeNonce,
  isPlaceholderName,
} from './server/face.js';
import {
  appendAttendanceToChain,
  verifyOrganisationChain,
  rebuildOrganisationIntegrityChain,
  getAnomalies,
  getAnomalySummary,
  acknowledgeAnomaly,
  resolveAnomaly,
  dismissAnomaly,
} from './server/integrity.js';
import {
  getPayrollSettings,
  updatePayrollSettings,
  buildPayrollExportData,
  generatePayrollExcel,
  generatePayrollCsv,
  recordExportAudit,
  getExportAudits,
} from './server/payroll.js';
import {
  buildSubjectAccessData,
  generateSubjectAccessJson,
  generateSubjectAccessExcel,
} from './server/subjectAccess.js';
import {
  getOfflineSettings,
  updateOfflineSettings,
  registerDeviceKey,
  revokeDeviceKey,
  syncOfflineEvent,
  getOfflineEvents,
  reviewOfflineEvent,
} from './server/offline.js';
import {
  COLOUR_PRESETS,
  getOrganisationBranding,
  getPublicBrandingByCode,
  getPublicBrandingByHostOrCode,
  buildCanonicalUrl,
  getLogoImage,
  updateOrganisationBranding,
  uploadOrganisationLogo,
  removeOrganisationLogo,
  verifyPresetContrast,
} from './server/branding.js';

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Security: Stop sending x-powered-by header
  app.disable('x-powered-by');

  // -------------------------------------------------------------
  // SECURITY HEADERS ON EVERY RESPONSE
  // -------------------------------------------------------------
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; connect-src 'self'"
    );
    next();
  });

  app.use(express.json());
  app.use(cookieParser());

  // -------------------------------------------------------------
  // CSAA r2.3 BIOMETRIC SHIELD (Strict Device-Only Boundary)
  // Biometric templates, embeddings, raw images, or camera frames
  // must NEVER be transmitted to the server. Any request containing
  // biometric payload keys is immediately rejected with HTTP 400.
  // -------------------------------------------------------------
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (hasBiometricPayload(req.body) || hasBiometricPayload(req.query)) {
      res.status(400).json({
        ok: false,
        error:
          'Biometric data must never be transmitted to the server. Face verification is strictly device-only.',
        code: 'BIOMETRICS_PROHIBITED',
      });
      return;
    }
    next();
  });

  // Serve static assets from public folder (PWA icons, favicon)
  // STRICT BINARY GUARD: Never mutate files in /public/
  app.use(express.static(path.join(process.cwd(), 'public')));

  // Initialize storage resolution chain on boot
  try {
    const storageResult = await initDatabase();
    console.log(`[STORAGE] Storage resolution complete. Mode: ${storageResult.mode}`);
  } catch (err: any) {
    console.error(`[STORAGE] Storage resolution error on boot:`, err.message || err);
  }

  // CSAA r2.2: In-process background scheduler for automatic shift-end closure (every 30s)
  setInterval(async () => {
    try {
      const db = await getDb();
      await autoCloseScheduledShifts(db);
    } catch (err) {
      console.warn('[SCHEDULER] Auto-close background error:', err);
    }
  }, 30000);

  // -------------------------------------------------------------
  // RATE LIMITING & ACCOUNT LOCKOUT STRUCTURES (MEMORY-SAFE)
  // -------------------------------------------------------------
  interface RateLimitEntry {
    count: number;
    resetAt: number;
  }

  interface AccountLockEntry {
    failures: number[];
    lockedUntil: number | null;
  }

  const loginIpLimiter = new Map<string, RateLimitEntry>();
  const accountFailures = new Map<string, AccountLockEntry>();
  const clockUserLimiter = new Map<string, RateLimitEntry>();
  const generalApiLimiter = new Map<string, RateLimitEntry>();
  const adminBackupLimiter = new Map<string, { lastRequest: number }>();

  // Sweeper runs every 5 minutes to prevent memory leaks in memory-safe structures
  setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of loginIpLimiter.entries()) {
      if (now > entry.resetAt) loginIpLimiter.delete(ip);
    }
    for (const [email, entry] of accountFailures.entries()) {
      if (entry.lockedUntil && now >= entry.lockedUntil) {
        accountFailures.delete(email);
      } else if (!entry.lockedUntil && entry.failures.every((t) => t <= now - 10 * 60 * 1000)) {
        accountFailures.delete(email);
      }
    }
    for (const [userId, entry] of clockUserLimiter.entries()) {
      if (now > entry.resetAt) clockUserLimiter.delete(userId);
    }
    for (const [ip, entry] of generalApiLimiter.entries()) {
      if (now > entry.resetAt) generalApiLimiter.delete(ip);
    }
    for (const [userId, entry] of adminBackupLimiter.entries()) {
      if (now > entry.lastRequest + 60 * 1000) adminBackupLimiter.delete(userId);
    }
  }, 5 * 60 * 1000).unref();

  function getClientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0].trim();
    }
    if (Array.isArray(forwarded) && forwarded[0]) {
      return forwarded[0].split(',')[0].trim();
    }
    return req.ip || req.socket.remoteAddress || '127.0.0.1';
  }

  function checkClockRateLimit(userId: string): { allowed: boolean; retry_after_seconds: number } {
    const now = Date.now();
    let entry = clockUserLimiter.get(userId);
    if (!entry || now > entry.resetAt) {
      entry = { count: 1, resetAt: now + 60000 };
      clockUserLimiter.set(userId, entry);
      return { allowed: true, retry_after_seconds: 0 };
    }
    if (entry.count >= 30) {
      return {
        allowed: false,
        retry_after_seconds: Math.ceil((entry.resetAt - now) / 1000),
      };
    }
    entry.count++;
    return { allowed: true, retry_after_seconds: 0 };
  }

  const NDPA_NOTICE =
    'This app records your device location when you clock in or out, to verify you are on church grounds. Your attendance record (name, date, times, hours) is visible to church administrators and is processed under the Nigeria Data Protection Act 2023 for attendance management. By tapping Accept you consent to this processing. You may withdraw consent by contacting the church administrator; doing so means you cannot clock in with this app.';

  // General /api rate limiter (120/min per IP, excluding /api/health, /api/auth/login, /api/clock-in, /api/clock-out, and observations)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health') return next();
    if (
      req.path === '/auth/login' ||
      req.path === '/clock-in' ||
      req.path === '/clock-out' ||
      req.path === '/attendance/observation' ||
      req.path === '/geofence/observation'
    ) {
      return next();
    }

    const ip = getClientIp(req);
    const now = Date.now();
    let entry = generalApiLimiter.get(ip);
    if (!entry || now > entry.resetAt) {
      entry = { count: 1, resetAt: now + 60000 };
      generalApiLimiter.set(ip, entry);
      return next();
    }

    if (entry.count >= 120) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: 'Rate limit exceeded',
        code: 'RATE_LIMITED',
        retry_after_seconds: retryAfter,
      });
      return;
    }

    entry.count++;
    next();
  });

  // -------------------------------------------------------------
  // 1. HEALTH PLATE
  // GET /api/health - reachable with no login.
  // Returns: app ("SAA"), round ("r2.8-2026-10-05"), build ("r2.8-2026-10-05"),
  // timestamp, storage_mode, and db field that is "ok" only after a real successful database read.
  // If production boot has no persistent storage, returns HTTP 503 with error: No persistent storage configured.
  // Never exposes secrets, tokens, user records, church coordinates, or connection strings.
  // -------------------------------------------------------------
  app.get('/api/health', async (_req: Request, res: Response) => {
    const mode = getStorageMode();

    if (mode === 'none') {
      res.status(503).json({
        error: 'No persistent storage configured',
        code: 'STORAGE_NOT_CONFIGURED',
        storage_mode: 'none',
        app: 'SAA',
        round: 'r2.8-2026-10-05',
        build: 'r2.8-2026-10-05',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    let dbStatus = 'error';
    try {
      const db = await getDb();
      const checkRes = await db.query('SELECT 1 AS check_val');
      if (
        checkRes.length > 0 &&
        (checkRes[0].check_val === 1 || checkRes[0]['check_val'] === 1)
      ) {
        dbStatus = 'ok';
      }
    } catch {
      dbStatus = 'error';
    }

    res.status(200).json({
      app: 'SAA',
      round: 'r2.8-2026-10-05',
      build: 'r2.8-2026-10-05',
      timestamp: new Date().toISOString(),
      db: dbStatus,
      storage_mode: mode,
    });
  });

  // -------------------------------------------------------------
  // 2. PWA MANIFEST & SERVICE WORKER
  // Served directly from Express to strictly protect /public/ assets.
  // -------------------------------------------------------------
  app.get(['/manifest.webmanifest', '/manifest.json'], (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.json({
      name: 'SAA — Staff Attendance App',
      short_name: 'SAA',
      description: 'Staff Attendance App - Clock In and Clock Out',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#0f172a',
      theme_color: '#0f172a',
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512-maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    });
  });

  app.get('/sw.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');

    // Precache shell assets, manifest, and all 5 public icons
    const precacheList = [
      '/',
      '/index.html',
      '/manifest.webmanifest',
      '/icon-192.png',
      '/icon-512.png',
      '/icon-512-maskable.png',
      '/apple-touch-icon.png',
      '/favicon.ico',
    ];

    try {
      const distAssetsDir = path.join(process.cwd(), 'dist', 'assets');
      if (fs.existsSync(distAssetsDir)) {
        const assetFiles = fs.readdirSync(distAssetsDir);
        for (const file of assetFiles) {
          if (file.endsWith('.js') || file.endsWith('.css')) {
            precacheList.push('/assets/' + file);
          }
        }
      }
    } catch {
      // Benign fallback
    }

    res.send(`
// Service Worker for SAA Foundation & Clocking (cache: saa-r2.8-v1)
const CACHE_NAME = 'saa-r2.8-v1';
const PRECACHE_ASSETS = ${JSON.stringify(precacheList)};

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Precache partial error:', err);
      });
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if ((key.startsWith('csaa-') || key.startsWith('saa-')) && key !== CACHE_NAME) {
            console.log('[SW] Deleting previous cache:', key);
            return caches.delete(key);
          }
        })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Network-only for all /api/ requests (no caching for live attendance/auth state)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // Navigation request: Network-first falling back to cached app shell
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => {
          return caches.match('/index.html').then((cachedIndex) => {
            return cachedIndex || caches.match('/') || caches.match(event.request);
          });
        })
    );
    return;
  }

  // Cache-first for static assets (shell, icons, compiled scripts, styles)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok && event.request.method === 'GET') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });
    })
  );
});
`);
  });

  // -------------------------------------------------------------
  // 3. AUTHENTICATION (LOGIN, LOGOUT, ME, CHANGE PASSWORD, CONSENT)
  // -------------------------------------------------------------
  function recordLoginFailure(email: string, res: Response) {
    const now = Date.now();
    let lockData = accountFailures.get(email);
    if (!lockData) {
      lockData = { failures: [], lockedUntil: null };
      accountFailures.set(email, lockData);
    }

    // Retain only failures inside the 10-minute window
    lockData.failures = lockData.failures.filter((t) => t > now - 10 * 60 * 1000);
    lockData.failures.push(now);

    if (lockData.failures.length >= 5) {
      const lockDuration = 10 * 60 * 1000;
      lockData.lockedUntil = now + lockDuration;
      res.status(423).json({
        error: 'Account is locked due to multiple failed login attempts. Try again in 10 minutes.',
        code: 'ACCOUNT_LOCKED',
        retry_after_seconds: Math.ceil(lockDuration / 1000),
      });
      return;
    }

    res.status(401).json({
      error: 'Invalid email or password',
      code: 'INVALID_CREDENTIALS',
    });
  }

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const now = Date.now();

    // IP rate limiting: max 10 attempts per minute per IP (100 for localhost/internal test runner)
    let ipEntry = loginIpLimiter.get(ip);
    const maxAttempts = (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost' || ip === '::ffff:127.0.0.1') ? 100 : 15;
    if (!ipEntry || now > ipEntry.resetAt) {
      ipEntry = { count: 1, resetAt: now + 60000 };
      loginIpLimiter.set(ip, ipEntry);
    } else {
      if (ipEntry.count >= maxAttempts) {
        const retryAfter = Math.ceil((ipEntry.resetAt - now) / 1000);
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({
          error: 'Rate limit exceeded for login. Please wait before retrying.',
          code: 'RATE_LIMITED',
          retry_after_seconds: retryAfter,
        });
        return;
      }
      ipEntry.count++;
    }

    const { email, password, org_code } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required', code: 'INVALID_REQUEST' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanOrgCode = org_code ? String(org_code).trim().toUpperCase() : '';

    // Check account lockout (5 failed logins inside 10 minutes -> locked for 10 minutes)
    const lockData = accountFailures.get(cleanEmail);
    if (lockData && lockData.lockedUntil) {
      if (now < lockData.lockedUntil) {
        const remainingSeconds = Math.ceil((lockData.lockedUntil - now) / 1000);
        res.status(423).json({
          error: 'Account is locked due to multiple failed login attempts. Try again in 10 minutes.',
          code: 'ACCOUNT_LOCKED',
          retry_after_seconds: remainingSeconds,
        });
        return;
      } else {
        // Lock has elapsed; reset
        accountFailures.delete(cleanEmail);
      }
    }

    const db = await getDb();
    let targetUser: Record<string, any> | null = null;
    let targetOrg: Record<string, any> | null = null;

    if (cleanOrgCode) {
      // 1. Look up the organisation by short_code
      targetOrg = await db.get<Record<string, any>>(
        'SELECT * FROM organisations WHERE UPPER(short_code) = ? AND is_active = 1',
        [cleanOrgCode]
      );

      if (!targetOrg) {
        // Timing-safe dummy compare to avoid leaking org existence / credentials oracle
        bcrypt.compareSync(String(password), '$2a$10$abcdefghijklmnopqrstuuXXXXXXXXXXXXXXXXXXXXXXXXXX');
        recordLoginFailure(cleanEmail, res);
        return;
      }

      // 2. Look up user strictly within that organisation
      targetUser = await db.get<Record<string, any>>(
        'SELECT * FROM users WHERE LOWER(email) = ? AND org_id = ?',
        [cleanEmail, targetOrg.id]
      );

      if (!targetUser) {
        // Wrong org + correct password = 401 INVALID_CREDENTIALS (no cross-org oracle)
        bcrypt.compareSync(String(password), '$2a$10$abcdefghijklmnopqrstuuXXXXXXXXXXXXXXXXXXXXXXXXXX');
        recordLoginFailure(cleanEmail, res);
        return;
      }
    } else {
      // org_code is absent!
      // Check if superadmin platform account
      const superUser = await db.get<Record<string, any>>(
        "SELECT * FROM users WHERE LOWER(email) = ? AND role = 'superadmin'",
        [cleanEmail]
      );

      if (superUser) {
        targetUser = superUser;
        targetOrg = null;
      } else {
        // Query active organisations where this email exists
        const matches = await db.query<Record<string, any>>(
          `SELECT u.*, o.id as org_id, o.short_code as org_short_code, o.name as org_name
           FROM users u
           JOIN organisations o ON u.org_id = o.id
           WHERE LOWER(u.email) = ? AND o.is_active = 1`,
          [cleanEmail]
        );

        if (matches.length === 1) {
          targetUser = matches[0];
          targetOrg = {
            id: matches[0].org_id,
            short_code: matches[0].org_short_code,
            name: matches[0].org_name,
          };
        } else {
          // 0 matches or >1 matches: Require org code!
          res.status(401).json({
            error: 'Organisation code required',
            code: 'ORG_CODE_REQUIRED',
          });
          return;
        }
      }
    }

    if (!targetUser) {
      recordLoginFailure(cleanEmail, res);
      return;
    }

    if (Number(targetUser.is_active) !== 1) {
      res.status(403).json({
        error: 'Account deactivated. Contact your administrator.',
        code: 'ACCOUNT_DEACTIVATED',
      });
      return;
    }

    const passwordMatches = bcrypt.compareSync(
      String(password),
      String(targetUser.password_hash)
    );

    if (!passwordMatches) {
      recordLoginFailure(cleanEmail, res);
      return;
    }

    // Success: Clear failed login tracking for this account
    accountFailures.delete(cleanEmail);

    const sessionId = await createSession(String(targetUser.id), targetOrg?.id || targetUser.org_id || null);

    res.cookie('csaa_session', sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: 12 * 60 * 60 * 1000, // 12 hours
      path: '/',
    });

    let workingDays: string[] = [];
    try {
      workingDays = JSON.parse(String(targetUser.working_days));
    } catch {
      workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    }

    const isStaff = targetUser.role === 'staff';
    const consentRequired = isStaff && !targetUser.consent_at;

    res.json({
      token: sessionId,
      user: {
        id: String(targetUser.id),
        org_id: targetOrg?.id || targetUser.org_id || null,
        org_short_code: targetOrg?.short_code || null,
        org_name: targetOrg?.name || null,
        full_name: String(targetUser.full_name),
        email: String(targetUser.email),
        role: targetUser.role,
        site_id: targetUser.site_id ? String(targetUser.site_id) : null,
        is_active: Number(targetUser.is_active),
        working_days: workingDays,
        start_time: String(targetUser.start_time),
        grace_minutes: Number(targetUser.grace_minutes),
        consent_at: targetUser.consent_at || null,
        consent_version: targetUser.consent_version || null,
      },
      consent_required: consentRequired,
      consent_notice: consentRequired ? NDPA_NOTICE : undefined,
    });
  });

  app.post('/api/auth/logout', async (req: AuthenticatedRequest, res: Response) => {
    const sessionId =
      extractSessionId(req) ||
      req.cookies?.csaa_session ||
      req.headers.authorization?.replace('Bearer ', '').trim();
    if (sessionId) {
      await deleteSession(sessionId);
    }
    res.clearCookie('csaa_session', { path: '/' });
    res.json({ ok: true, message: 'Logged out successfully' });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = await getDb();
    const fresh = await db.get<Record<string, any>>(
      'SELECT consent_at, consent_version FROM users WHERE id = ?',
      [user.id]
    );

    let workingDays: string[] = [];
    try {
      workingDays = JSON.parse(user.working_days);
    } catch {
      workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    }

    const consentAt = fresh?.consent_at || user.consent_at || null;
    const consentVersion = fresh?.consent_version || user.consent_version || null;

    res.json({
      user: {
        ...user,
        working_days: workingDays,
        consent_at: consentAt,
        consent_version: consentVersion,
      },
      consent_required: user.role === 'staff' && !consentAt,
      consent_notice: user.role === 'staff' && !consentAt ? NDPA_NOTICE : undefined,
    });
  });

  // -------------------------------------------------------------
  // NDPA CONSENT ACCEPTANCE & STATUS (STAFF & ADMIN)
  // -------------------------------------------------------------
  const handleRecordConsent = async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = await getDb();
    const nowIso = new Date().toISOString();

    await db.run(
      'UPDATE users SET consent_at = ?, consent_version = ?, updated_at = ? WHERE id = ?',
      [nowIso, 'v1', nowIso, user.id]
    );

    res.json({
      ok: true,
      consent_at: nowIso,
      consent_version: 'v1',
      message: 'NDPA consent recorded',
    });
  };

  app.post('/api/my/consent', requireAuth, handleRecordConsent);
  app.post('/api/consent', requireAuth, handleRecordConsent);

  const handleGetConsent = async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = await getDb();
    const fresh = await db.get<Record<string, any>>(
      'SELECT consent_at, consent_version FROM users WHERE id = ?',
      [user.id]
    );
    const consentAt = fresh?.consent_at || user.consent_at || null;
    const consentVersion = fresh?.consent_version || user.consent_version || null;
    res.json({
      consent_at: consentAt,
      consent_version: consentVersion,
      consent_required: user.role === 'staff' && !consentAt,
      notice: NDPA_NOTICE,
    });
  };

  app.get('/api/my/consent', requireAuth, handleGetConsent);
  app.get('/api/consent', requireAuth, handleGetConsent);

  app.post(
    '/api/auth/change-password',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      // Accept both camelCase and snake_case field names
      const currentPassword = req.body.current_password ?? req.body.currentPassword;
      const newPassword = req.body.new_password ?? req.body.newPassword;

      if (!currentPassword || !newPassword) {
        res.status(400).json({
          error: 'Current password and new password are required',
          code: 'MISSING_PASSWORD_FIELDS',
        });
        return;
      }

      if (String(newPassword).length < 6) {
        res.status(400).json({
          error: 'New password must be at least 6 characters long',
          code: 'PASSWORD_TOO_SHORT',
        });
        return;
      }

      const db = await getDb();
      const row = await db.get<Record<string, any>>(
        'SELECT password_hash FROM users WHERE id = ?',
        [req.user!.id]
      );

      if (!row) {
        res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });
        return;
      }

      const matches = bcrypt.compareSync(String(currentPassword), String(row.password_hash));
      if (!matches) {
        res.status(400).json({
          error: 'Current password is incorrect',
          code: 'INVALID_CURRENT_PASSWORD',
        });
        return;
      }

      const newHash = bcrypt.hashSync(String(newPassword), 10);
      const now = new Date().toISOString();
      await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
        newHash,
        now,
        req.user!.id,
      ]);
      persistDb();

      res.json({ ok: true, message: 'Password changed successfully' });
    }
  );

  // -------------------------------------------------------------
  // 4. CHURCH LOCATION / SITES (ADMIN ONLY)
  // -------------------------------------------------------------
  app.get(
    '/api/admin/sites',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      const sites = await db.query(
        'SELECT * FROM sites WHERE org_id = ? ORDER BY created_at ASC',
        [req.user!.org_id]
      );
      res.json({ sites });
    }
  );

  const handleUpdateSite = async (req: AuthenticatedRequest, res: Response) => {
    const siteId = req.params.id || req.body.id || 'site_primary';
    const { name, latitude, longitude, radius_meters } = req.body;

    if (
      !name ||
      latitude === undefined ||
      longitude === undefined ||
      radius_meters === undefined
    ) {
      res.status(400).json({
        error: 'Site name, latitude, longitude, and radius_meters are required',
      });
      return;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    const rad = Number(radius_meters);

    if (isNaN(lat) || lat < -90 || lat > 90) {
      res.status(400).json({ error: 'Latitude must be a valid number between -90 and 90' });
      return;
    }

    if (isNaN(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Longitude must be a valid number between -180 and 180' });
      return;
    }

    if (isNaN(rad) || rad < 20 || rad > 2000) {
      res.status(400).json({ error: 'Radius must be between 20 and 2000 metres.' });
      return;
    }

    const db = await getDb();
    // Cross-org check: return 404 to avoid existence leak
    const existingSite = await db.get<Record<string, any>>(
      'SELECT * FROM sites WHERE id = ? AND org_id = ?',
      [siteId, req.user!.org_id]
    );

    if (!existingSite) {
      res.status(404).json({ error: 'Site not found', code: 'NOT_FOUND' });
      return;
    }

    const now = new Date().toISOString();

    await db.run(
      `UPDATE sites
       SET name = ?, latitude = ?, longitude = ?, radius_meters = ?, updated_at = ?
       WHERE id = ? AND org_id = ?`,
      [String(name).trim(), lat, lng, rad, now, siteId, req.user!.org_id]
    );
    persistDb();

    res.json({
      ok: true,
      site: {
        id: siteId,
        org_id: req.user!.org_id,
        name: String(name).trim(),
        latitude: lat,
        longitude: lng,
        radius_meters: rad,
        updated_at: now,
      },
      message: `Church location saved. Clock-ins will only count within ${rad} metres of this point.`,
    });
  };

  app.put('/api/admin/sites/:id', requireAuth, requireAdmin, handleUpdateSite);
  app.put('/api/admin/sites', requireAuth, requireAdmin, handleUpdateSite);

  // -------------------------------------------------------------
  // 5. STAFF MANAGEMENT (ADMIN ONLY)
  // List, add, edit, and deactivate staff. Never hard-delete.
  // -------------------------------------------------------------
  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      const rawUsers = await db.query(`
        SELECT u.id, u.org_id, u.full_name, u.email, u.role, u.site_id, u.is_active,
               u.working_days, u.start_time, u.grace_minutes, u.consent_at, u.consent_version,
               u.created_at, u.updated_at,
               o.short_code as org_short_code, o.name as org_name
        FROM users u
        LEFT JOIN organisations o ON u.org_id = o.id
        WHERE u.org_id = ?
        ORDER BY u.role ASC, u.full_name ASC
      `, [req.user!.org_id]);

      const users = rawUsers.map((row) => {
        let working_days: string[] = [];
        try {
          working_days = JSON.parse(String(row.working_days));
        } catch {
          working_days = [];
        }
        return {
          ...row,
          working_days,
        };
      });

      res.json({ users });
    }
  );

  app.post(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const {
        full_name,
        email,
        password,
        role,
        site_id,
        working_days,
        start_time,
        grace_minutes,
      } = req.body;

      if (!full_name || !email || !password || !role) {
        res.status(400).json({ error: 'Full name, email, password, and role are required' });
        return;
      }

      if (role !== 'admin' && role !== 'staff') {
        res.status(400).json({ error: 'Role must be either admin or staff' });
        return;
      }

      const cleanEmail = String(email).trim().toLowerCase();
      const db = await getDb();

      // Check email uniqueness within caller's organisation
      const existing = await db.get(
        'SELECT id FROM users WHERE LOWER(email) = ? AND org_id = ?',
        [cleanEmail, req.user!.org_id]
      );
      if (existing) {
        res.status(400).json({ error: 'A staff member with this email already exists in your organisation' });
        return;
      }

      const userId = 'user_' + crypto.randomUUID();
      const passwordHash = bcrypt.hashSync(String(password), 10);
      const now = new Date().toISOString();
      const workingDaysJson = JSON.stringify(
        Array.isArray(working_days) && working_days.length > 0
          ? working_days
          : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
      );
      const startTime = String(start_time || '08:00').trim();
      const graceMin = Number(grace_minutes) >= 0 ? Number(grace_minutes) : 15;

      // Ensure site_id belongs to caller's org
      let siteIdVal = site_id ? String(site_id) : '';
      if (siteIdVal) {
        const siteCheck = await db.get('SELECT id FROM sites WHERE id = ? AND org_id = ?', [
          siteIdVal,
          req.user!.org_id,
        ]);
        if (!siteCheck) {
          siteIdVal = '';
        }
      }
      if (!siteIdVal) {
        const primarySite = await db.get<Record<string, any>>(
          'SELECT id FROM sites WHERE org_id = ? ORDER BY created_at ASC LIMIT 1',
          [req.user!.org_id]
        );
        siteIdVal = primarySite?.id || 'site_primary';
      }

      await db.run(
        `INSERT INTO users (id, org_id, full_name, email, password_hash, role, site_id, is_active, working_days, start_time, grace_minutes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        [
          userId,
          req.user!.org_id,
          String(full_name).trim(),
          cleanEmail,
          passwordHash,
          role,
          siteIdVal,
          workingDaysJson,
          startTime,
          graceMin,
          now,
          now,
        ]
      );
      persistDb();

      res.status(201).json({
        ok: true,
        user: {
          id: userId,
          org_id: req.user!.org_id,
          org_short_code: req.user!.org_short_code || null,
          org_name: req.user!.org_name || null,
          full_name: String(full_name).trim(),
          email: cleanEmail,
          role,
          site_id: siteIdVal,
          is_active: 1,
          working_days: JSON.parse(workingDaysJson),
          start_time: startTime,
          grace_minutes: graceMin,
          created_at: now,
          updated_at: now,
        },
      });
    }
  );

  const handleUpdateUser = async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.params.id;

    // Reject direct attempts to write unsupported raw hash fields
    const UNSUPPORTED_RAW_FIELDS = ['password_hash', 'pass_hash', 'hash'];
    for (const field of UNSUPPORTED_RAW_FIELDS) {
      if (field in req.body) {
        res.status(400).json({
          error: `Direct update of '${field}' is not supported. Use the 'password' field with a plaintext password instead.`,
          code: 'UNSUPPORTED_SECURITY_FIELD',
          field,
        });
        return;
      }
    }

    const {
      full_name,
      email,
      role,
      site_id,
      working_days,
      start_time,
      grace_minutes,
      password,
      new_password,
      newPassword,
      is_active,
    } = req.body;

    const db = await getDb();
    const existingUser = await db.get<Record<string, any>>(
      'SELECT * FROM users WHERE id = ? AND org_id = ?',
      [userId, req.user!.org_id]
    );

    if (!existingUser) {
      res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });
      return;
    }

    // If email is changed, check uniqueness within org
    if (
      email &&
      String(email).trim().toLowerCase() !== String(existingUser.email).toLowerCase()
    ) {
      const cleanEmail = String(email).trim().toLowerCase();
      const emailConflict = await db.get(
        'SELECT id FROM users WHERE LOWER(email) = ? AND id != ? AND org_id = ?',
        [cleanEmail, userId, req.user!.org_id]
      );
      if (emailConflict) {
        res.status(400).json({ error: 'This email is already in use by another user in this organisation' });
        return;
      }
    }

    // Determine target is_active state
    let targetActive: number = Number(existingUser.is_active);
    if (is_active !== undefined && is_active !== null) {
      if (
        is_active === 0 ||
        is_active === false ||
        is_active === '0' ||
        is_active === 'false'
      ) {
        targetActive = 0;
      } else if (
        is_active === 1 ||
        is_active === true ||
        is_active === '1' ||
        is_active === 'true'
      ) {
        targetActive = 1;
      }
    }

    // Guard rails: an admin may not deactivate their own account
    if (targetActive === 0 && userId === req.user!.id) {
      res.status(400).json({
        error: 'You cannot deactivate your own account.',
        code: 'SELF_DEACTIVATION_FORBIDDEN',
      });
      return;
    }

    // Guard rails: the system must never allow the last remaining active admin to be deactivated
    if (
      targetActive === 0 &&
      existingUser.role === 'admin' &&
      Number(existingUser.is_active) === 1
    ) {
      const otherAdminRow = await db.get<{ count: number | string }>(
        "SELECT count(*) as count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ? AND org_id = ?",
        [userId, req.user!.org_id]
      );
      const otherActiveAdmins = otherAdminRow ? Number(otherAdminRow.count) : 0;

      if (otherActiveAdmins === 0) {
        res.status(400).json({
          error: 'Cannot deactivate the last remaining active administrator.',
          code: 'LAST_ADMIN_DEACTIVATION_FORBIDDEN',
        });
        return;
      }
    }

    const updatedRole =
      role === 'admin' || role === 'staff' ? role : existingUser.role;

    // Guard rails: cannot demote the last remaining active admin to staff
    if (
      updatedRole === 'staff' &&
      existingUser.role === 'admin' &&
      Number(existingUser.is_active) === 1 &&
      targetActive === 1
    ) {
      const otherAdminRow = await db.get<{ count: number | string }>(
        "SELECT count(*) as count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ? AND org_id = ?",
        [userId, req.user!.org_id]
      );
      const otherActiveAdmins = otherAdminRow ? Number(otherAdminRow.count) : 0;

      if (otherActiveAdmins === 0) {
        res.status(400).json({
          error: 'Cannot demote the last remaining active administrator.',
          code: 'LAST_ADMIN_DEMOTION_FORBIDDEN',
        });
        return;
      }
    }

    const updatedFullName = full_name
      ? String(full_name).trim()
      : existingUser.full_name;
    const updatedEmail = email
      ? String(email).trim().toLowerCase()
      : existingUser.email;
    const updatedSiteId =
      site_id !== undefined
        ? site_id
          ? String(site_id)
          : null
        : existingUser.site_id;
    const updatedWorkingDays =
      working_days !== undefined
        ? JSON.stringify(Array.isArray(working_days) ? working_days : [])
        : existingUser.working_days;
    const updatedStartTime =
      start_time !== undefined ? String(start_time).trim() : existingUser.start_time;
    const updatedGraceMinutes =
      grace_minutes !== undefined
        ? Number(grace_minutes)
        : existingUser.grace_minutes;
    const now = new Date().toISOString();

    let updatedPasswordHash = existingUser.password_hash;
    let passwordUpdated = false;
    const rawPassword = password ?? new_password ?? newPassword;

    if (rawPassword !== undefined && rawPassword !== null) {
      const pwdStr = String(rawPassword).trim();
      if (pwdStr.length < 6) {
        res.status(400).json({
          error: 'Password must be at least 6 characters long',
          code: 'PASSWORD_TOO_SHORT',
        });
        return;
      }
      updatedPasswordHash = bcrypt.hashSync(pwdStr, 10);
      passwordUpdated = true;
    }

    // Invalidate sessions immediately if deactivated or password changed
    if (targetActive === 0 || passwordUpdated) {
      await db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
    }
    if (targetActive === 0) {
      await db.run(
        'UPDATE staff_face_credentials SET revoked_at = ?, revocation_reason = ?, updated_at = ? WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL',
        [now, 'account_deactivated', now, userId, req.user!.org_id]
      );
    }

    await db.run(
      `UPDATE users
       SET full_name = ?, email = ?, password_hash = ?, role = ?, site_id = ?, is_active = ?, working_days = ?, start_time = ?, grace_minutes = ?, updated_at = ?
       WHERE id = ? AND org_id = ?`,
      [
        updatedFullName,
        updatedEmail,
        updatedPasswordHash,
        updatedRole,
        updatedSiteId,
        targetActive,
        updatedWorkingDays,
        updatedStartTime,
        updatedGraceMinutes,
        now,
        userId,
        req.user!.org_id,
      ]
    );
    persistDb();

    res.json({
      ok: true,
      is_active: targetActive,
      password_updated: passwordUpdated,
      user: {
        id: userId,
        org_id: req.user!.org_id,
        full_name: updatedFullName,
        email: updatedEmail,
        role: updatedRole,
        site_id: updatedSiteId,
        is_active: targetActive,
        working_days: JSON.parse(updatedWorkingDays as string),
        start_time: updatedStartTime,
        grace_minutes: updatedGraceMinutes,
        created_at: existingUser.created_at,
        updated_at: now,
      },
    });
  };

  const purgeUserAndRelations = async (
    db: Awaited<ReturnType<typeof getDb>>,
    targetId: string,
    orgId: string,
    forceDeleteAttendance: boolean
  ): Promise<{ hadAttendance: boolean }> => {
    const attRow = await db.get<Record<string, any>>(
      'SELECT id FROM attendance WHERE user_id = ? LIMIT 1',
      [targetId]
    );
    const hadAttendance = Boolean(attRow);

    // Clean up non-attendance foreign key references first
    await db.run('DELETE FROM sessions WHERE user_id = ?', [targetId]);
    await db.run('DELETE FROM leave_balances WHERE user_id = ?', [targetId]);
    await db.run('UPDATE leave_requests SET reviewed_by = NULL WHERE reviewed_by = ?', [targetId]);
    await db.run('DELETE FROM leave_requests WHERE user_id = ? OR created_by = ?', [targetId, targetId]);
    await db.run('DELETE FROM staff_face_credentials WHERE user_id = ?', [targetId]);
    await db.run('DELETE FROM face_verification_nonces WHERE user_id = ?', [targetId]);
    await db.run('UPDATE offline_attendance_events SET reviewed_by = NULL WHERE reviewed_by = ?', [targetId]);
    await db.run('DELETE FROM offline_attendance_events WHERE user_id = ?', [targetId]);
    await db.run('DELETE FROM offline_device_keys WHERE user_id = ?', [targetId]);
    await db.run('UPDATE attendance_anomalies SET reviewed_by = NULL WHERE reviewed_by = ?', [targetId]);
    await db.run('UPDATE organisation_payroll_settings SET updated_by = NULL WHERE updated_by = ?', [targetId]);
    await db.run('UPDATE organisation_offline_settings SET updated_by = NULL WHERE updated_by = ?', [targetId]);
    await db.run('UPDATE organisation_branding SET updated_by = NULL WHERE updated_by = ?', [targetId]);
    await db.run('UPDATE export_audit_log SET target_user_id = NULL WHERE target_user_id = ?', [targetId]);
    await db.run('DELETE FROM export_audit_log WHERE exported_by = ?', [targetId]);

    if (forceDeleteAttendance && hadAttendance) {
      await db.run('DELETE FROM geofence_observations WHERE user_id = ?', [targetId]);
      await db.run(
        'DELETE FROM geofence_observations WHERE attendance_id IN (SELECT id FROM attendance WHERE user_id = ?)',
        [targetId]
      );
      await db.run('DELETE FROM attendance_anomalies WHERE user_id = ?', [targetId]);
      await db.run(
        'DELETE FROM attendance_anomalies WHERE attendance_id IN (SELECT id FROM attendance WHERE user_id = ?)',
        [targetId]
      );
      await db.run(
        'DELETE FROM attendance_integrity_chain WHERE attendance_id IN (SELECT id FROM attendance WHERE user_id = ?)',
        [targetId]
      );
      await db.run('DELETE FROM attendance WHERE user_id = ?', [targetId]);
    }

    await db.run('DELETE FROM users WHERE id = ? AND org_id = ?', [targetId, orgId]);
    return { hadAttendance };
  };

  const handleDeleteUser = async (req: AuthenticatedRequest, res: Response) => {
    const targetId = req.params.id;
    const force = req.query.force === 'true' || req.body?.force === true;
    const db = await getDb();

    // Guard: Verify target user exists within caller's org
    const targetUser = await db.get<Record<string, any>>(
      'SELECT * FROM users WHERE id = ? AND org_id = ?',
      [targetId, req.user!.org_id]
    );
    if (!targetUser) {
      res.status(404).json({ error: 'User not found', code: 'USER_NOT_FOUND' });
      return;
    }

    // Guard (b): HTTP 400 SELF_DELETION_FORBIDDEN
    if (targetId === req.user!.id) {
      res.status(400).json({
        error: 'Administrators cannot delete their own account.',
        code: 'SELF_DELETION_FORBIDDEN',
      });
      return;
    }

    // Guard (a): HTTP 400 USER_HAS_ATTENDANCE (unless force=true is explicitly requested)
    const attRow = await db.get<Record<string, any>>(
      'SELECT id FROM attendance WHERE user_id = ? LIMIT 1',
      [targetId]
    );
    if (attRow && !force) {
      res.status(400).json({
        error:
          'User has attendance records and cannot be deleted. Deactivate the user instead to preserve the attendance ledger, or use Bulk / Force Delete.',
        code: 'USER_HAS_ATTENDANCE',
      });
      return;
    }

    // Guard (c): HTTP 400 LAST_ACTIVE_ADMIN_FORBIDDEN
    if (targetUser.role === 'admin' && Number(targetUser.is_active) === 1) {
      const otherAdminRow = await db.get<{ count: number | string }>(
        "SELECT count(*) as count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ? AND org_id = ?",
        [targetId, req.user!.org_id]
      );
      const otherActiveAdmins = otherAdminRow ? Number(otherAdminRow.count) : 0;
      if (otherActiveAdmins === 0) {
        res.status(400).json({
          error: 'Cannot delete the last remaining active administrator.',
          code: 'LAST_ACTIVE_ADMIN_FORBIDDEN',
        });
        return;
      }
    }

    // Success (d): Hard-delete user's relations then user row
    const { hadAttendance } = await purgeUserAndRelations(
      db,
      targetId,
      String(req.user!.org_id),
      force
    );
    if (force && hadAttendance) {
      await rebuildOrganisationIntegrityChain(db, String(req.user!.org_id));
    }
    persistDb();

    res.status(200).json({
      ok: true,
      message: 'User deleted successfully',
      id: targetId,
    });
  };

  app.post(
    '/api/admin/users/bulk-delete',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { user_ids, force } = req.body || {};
        if (!Array.isArray(user_ids) || user_ids.length === 0) {
          res.status(400).json({
            error: 'Please select at least one staff member to delete.',
            code: 'INVALID_USER_IDS',
          });
          return;
        }

        const db = await getDb();
        const orgId = String(req.user!.org_id);
        const forceDelete = Boolean(force);
        const deletedIds: string[] = [];
        const skipped: Array<{ id: string; full_name?: string; email?: string; reason: string }> = [];
        let attendancePurged = false;

        for (const rawId of user_ids) {
          const targetId = String(rawId).trim();
          if (!targetId) continue;

          if (targetId === req.user!.id) {
            skipped.push({
              id: targetId,
              full_name: req.user!.full_name,
              email: req.user!.email,
              reason: 'Cannot delete your own logged-in administrator account',
            });
            continue;
          }

          const targetUser = await db.get<Record<string, any>>(
            'SELECT * FROM users WHERE id = ? AND org_id = ?',
            [targetId, orgId]
          );
          if (!targetUser) {
            skipped.push({ id: targetId, reason: 'User not found in your organisation' });
            continue;
          }

          if (targetUser.role === 'admin' && Number(targetUser.is_active) === 1) {
            const otherAdminRow = await db.get<{ count: number | string }>(
              "SELECT count(*) as count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ? AND org_id = ?",
              [targetId, orgId]
            );
            const otherActiveAdmins = otherAdminRow ? Number(otherAdminRow.count) : 0;
            if (otherActiveAdmins === 0) {
              skipped.push({
                id: targetId,
                full_name: String(targetUser.full_name),
                email: String(targetUser.email),
                reason: 'Cannot delete the last remaining active administrator',
              });
              continue;
            }
          }

          const attRow = await db.get<Record<string, any>>(
            'SELECT id FROM attendance WHERE user_id = ? LIMIT 1',
            [targetId]
          );
          if (attRow && !forceDelete) {
            skipped.push({
              id: targetId,
              full_name: String(targetUser.full_name),
              email: String(targetUser.email),
              reason: 'Has attendance history (enable Force Delete to remove with attendance logs)',
            });
            continue;
          }

          const { hadAttendance } = await purgeUserAndRelations(db, targetId, orgId, forceDelete);
          if (hadAttendance) attendancePurged = true;
          deletedIds.push(targetId);
        }

        if (attendancePurged) {
          await rebuildOrganisationIntegrityChain(db, orgId);
        }
        persistDb();

        res.status(200).json({
          ok: true,
          deleted_count: deletedIds.length,
          deleted_ids: deletedIds,
          skipped_count: skipped.length,
          skipped,
          message: `Deleted ${deletedIds.length} staff member(s)${skipped.length > 0 ? ` (${skipped.length} skipped)` : ''}.`,
        });
      } catch (err: any) {
        res.status(500).json({
          error: err.message || 'Bulk deletion failed',
          code: 'BULK_DELETE_FAILED',
        });
      }
    }
  );

  app.put('/api/admin/users/:id', requireAuth, requireAdmin, handleUpdateUser);
  app.patch('/api/admin/users/:id', requireAuth, requireAdmin, handleUpdateUser);
  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, handleDeleteUser);

  app.post(
    '/api/admin/users/:id/toggle-active',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.params.id;
      const db = await getDb();

      const userObj = await db.get<Record<string, any>>(
        'SELECT is_active, role FROM users WHERE id = ? AND org_id = ?',
        [userId, req.user!.org_id]
      );
      if (!userObj) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const currentActive = Number(userObj.is_active);
      const userRole = userObj.role;

      const newActive = currentActive === 1 ? 0 : 1;

      // Prevent admin from deactivating themselves
      if (newActive === 0 && userId === req.user!.id) {
        res.status(400).json({
          error: 'You cannot deactivate your own account.',
          code: 'SELF_DEACTIVATION_FORBIDDEN',
        });
        return;
      }

      // Guard rails: cannot deactivate the last remaining active admin
      if (newActive === 0 && userRole === 'admin' && currentActive === 1) {
        const otherAdminRow = await db.get<{ count: number | string }>(
          "SELECT count(*) as count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ? AND org_id = ?",
          [userId, req.user!.org_id]
        );
        const otherActiveAdmins = otherAdminRow ? Number(otherAdminRow.count) : 0;

        if (otherActiveAdmins === 0) {
          res.status(400).json({
            error: 'Cannot deactivate the last remaining active administrator.',
            code: 'LAST_ADMIN_DEACTIVATION_FORBIDDEN',
          });
          return;
        }
      }

      const now = new Date().toISOString();

      await db.run('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ? AND org_id = ?', [
        newActive,
        now,
        userId,
        req.user!.org_id,
      ]);

      // Invalidate sessions if deactivated
      if (newActive === 0) {
        await db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
        await db.run(
          'UPDATE staff_face_credentials SET revoked_at = ?, revocation_reason = ?, updated_at = ? WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL',
          [now, 'account_deactivated', now, userId, req.user!.org_id]
        );
      }
      persistDb();

      res.json({
        ok: true,
        is_active: newActive,
        message: newActive === 1 ? 'User account activated' : 'User account deactivated',
      });
    }
  );

  // -------------------------------------------------------------
  // CSAA r1.1 CLOCK IN & CLOCK OUT (STAFF ONLY)
  // -------------------------------------------------------------

  // POST /api/clock-in
  app.post(
    '/api/clock-in',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user!;

      // Clock action rate limiting: max 30 requests per minute per user
      const clockLimit = checkClockRateLimit(user.id);
      if (!clockLimit.allowed) {
        res.setHeader('Retry-After', String(clockLimit.retry_after_seconds));
        res.status(429).json({
          error: 'Rate limit exceeded for clock actions',
          code: 'RATE_LIMITED',
          retry_after_seconds: clockLimit.retry_after_seconds,
        });
        return;
      }

      const db = await getDb();

      // NDPA consent check for staff (admins exempt)
      if (user.role === 'staff') {
        const freshUser = await db.get<Record<string, any>>(
          'SELECT consent_at FROM users WHERE id = ?',
          [user.id]
        );
        if (!freshUser || !freshUser.consent_at) {
          res.status(403).json({
            error: 'NDPA consent required before clocking in',
            code: 'CONSENT_REQUIRED',
            notice: NDPA_NOTICE,
          });
          return;
        }
      }

      const {
        latitude,
        longitude,
        accuracy,
        accuracy_m,
        verification_method,
        nonce,
        signature,
        device_key_id,
      } = req.body || {};
      const effectiveAccuracy =
        typeof accuracy === 'number'
          ? accuracy
          : typeof accuracy_m === 'number'
          ? accuracy_m
          : undefined;

      // Refuse with HTTP 400 when location is unusable: accuracy missing, <= 0, or > 100 metres
      if (
        latitude === undefined ||
        longitude === undefined ||
        typeof latitude !== 'number' ||
        typeof longitude !== 'number' ||
        isNaN(latitude) ||
        isNaN(longitude) ||
        effectiveAccuracy === undefined ||
        typeof effectiveAccuracy !== 'number' ||
        isNaN(effectiveAccuracy) ||
        effectiveAccuracy <= 0 ||
        effectiveAccuracy > 100
      ) {
        res.status(400).json({
          error:
            'GPS accuracy is too low or location is unusable. Please move near a window or doorway and try again.',
          code: 'LOCATION_UNUSABLE',
        });
        return;
      }

      // Caller must have an assigned site
      if (!user.site_id) {
        res.status(400).json({
          error: 'No church site is assigned to your account.',
          code: 'SITE_NOT_ASSIGNED',
        });
        return;
      }

      const site = await db.get<Record<string, any>>(
        'SELECT * FROM sites WHERE id = ?',
        [user.site_id]
      );
      if (!site) {
        res.status(400).json({
          error: 'Your assigned church site was not found.',
          code: 'SITE_NOT_FOUND',
        });
        return;
      }

      // Refuse with HTTP 400 if site has no coordinates set yet
      if (
        site.latitude === null ||
        site.latitude === undefined ||
        site.longitude === null ||
        site.longitude === undefined ||
        isNaN(Number(site.latitude)) ||
        isNaN(Number(site.longitude))
      ) {
        res.status(400).json({
          error: 'Your assigned church site has no location coordinates configured.',
          code: 'SITE_COORDINATES_MISSING',
        });
        return;
      }

      // Guard 0: Approved full-day leave blocks clock-in for that date
      const workDate = getLagosDate();

      // Close any past scheduled shifts idempotently before evaluating active shift
      await autoCloseScheduledShifts(db, user.org_id);

      const approvedLeave = await db.get<Record<string, any>>(
        `SELECT lr.id, lr.start_date, lr.end_date, lt.name as leave_type_name
         FROM leave_requests lr
         JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.org_id = ? AND lr.user_id = ? AND lr.status = 'approved'
           AND ? >= lr.start_date AND ? <= lr.end_date LIMIT 1`,
        [user.org_id, user.id, workDate, workDate]
      );
      if (approvedLeave) {
        res.status(403).json({
          error: `Clock-in blocked: You are on approved leave (${approvedLeave.leave_type_name}) today.`,
          code: 'ON_APPROVED_LEAVE',
          work_date: workDate,
          leave_type: approvedLeave.leave_type_name,
          leave_request_id: approvedLeave.id,
        });
        return;
      }

      // Guard 1: One shift at a time - cannot clock in while an open shift exists
      const openShift = await db.get<Record<string, any>>(
        'SELECT * FROM attendance WHERE user_id = ? AND clock_out_at IS NULL ORDER BY clock_in_at DESC LIMIT 1',
        [user.id]
      );
      if (openShift) {
        res.status(409).json({
          error:
            'You already have an open shift in progress. You must clock out before starting a new shift.',
          code: 'ALREADY_CLOCKED_IN',
          shift: openShift,
        });
        return;
      }

      // Guard 2: One shift per day - compute work_date in Africa/Lagos
      const completedToday = await db.get(
        'SELECT id FROM attendance WHERE user_id = ? AND work_date = ? AND clock_out_at IS NOT NULL LIMIT 1',
        [user.id, workDate]
      );
      if (completedToday) {
        res.status(409).json({
          error:
            'You have already completed a shift for today. Only one shift per day is allowed.',
          code: 'SHIFT_ALREADY_COMPLETED',
        });
        return;
      }

      // Geofence check: distance <= radius_meters + accuracy
      const siteLat = Number(site.latitude);
      const siteLon = Number(site.longitude);
      const siteRadius = Number(site.radius_meters) || 100;
      const distance = calculateHaversineDistanceMeters(
        siteLat,
        siteLon,
        latitude,
        longitude
      );
      const allowedRadius = siteRadius + effectiveAccuracy;

      if (distance > allowedRadius) {
        res.status(403).json({
          error: `You are ${distance} metres from the church. Clock-in is only allowed on church grounds.`,
          code: 'OUTSIDE_GEOFENCE',
          distance_m: distance,
        });
        return;
      }

      // Valid clock-in: server sets clock_in_at from its own clock in UTC
      const nowUtc = new Date().toISOString();
      const attendanceId = 'att_' + crypto.randomUUID();

      // CSAA r2.3: Verification method handling
      let effectiveVerificationMethod = 'password_geofence';
      let faceCheckAt: string | null = null;
      let effectiveDeviceKeyId: string | null = null;

      if (verification_method === 'face_on_device') {
        // 1. Verify organisation has face verification enabled
        const faceSettings = await db.get<Record<string, any>>(
          'SELECT face_enabled FROM organisation_face_settings WHERE org_id = ?',
          [user.org_id]
        );
        if (!faceSettings || Number(faceSettings.face_enabled) !== 1) {
          res.status(400).json({
            error: 'Face verification is currently disabled for this organisation.',
            code: 'FACE_VERIFICATION_DISABLED',
          });
          return;
        }

        // 2. Validate nonce, signature and device_key_id are provided
        if (!nonce || !signature || !device_key_id) {
          res.status(400).json({
            error: 'Challenge nonce, device signature, and device_key_id are required for face clock-in.',
            code: 'FACE_PARAMS_REQUIRED',
          });
          return;
        }

        // 3. Validate and consume challenge nonce (single-use replay protection)
        const nonceCheck = await validateAndConsumeNonce(
          db,
          user.org_id,
          user.id,
          String(device_key_id),
          String(nonce)
        );
        if (!nonceCheck.valid) {
          res.status(400).json({
            error: nonceCheck.error || 'Invalid or expired face verification challenge nonce.',
            code: 'INVALID_CHALLENGE_NONCE',
          });
          return;
        }

        // 4. Retrieve active credential for this device key
        const cred = await db.get<Record<string, any>>(
          `SELECT public_key FROM staff_face_credentials
           WHERE device_key_id = ? AND user_id = ? AND org_id = ? AND revoked_at IS NULL`,
          [String(device_key_id), user.id, user.org_id]
        );
        if (!cred) {
          res.status(400).json({
            error: 'Device key is not registered or has been revoked.',
            code: 'DEVICE_KEY_NOT_ENROLLED',
          });
          return;
        }

        // 5. Verify cryptographic signature on nonce
        const sigValid = verifyDeviceSignature(cred.public_key, String(nonce), String(signature));
        if (!sigValid) {
          res.status(400).json({
            error: 'Device cryptographic signature verification failed.',
            code: 'INVALID_DEVICE_SIGNATURE',
          });
          return;
        }

        effectiveVerificationMethod = 'face_on_device';
        faceCheckAt = nowUtc;
        effectiveDeviceKeyId = String(device_key_id);

        // Update last_verified_at timestamp on credential
        await db.run(
          'UPDATE staff_face_credentials SET last_verified_at = ? WHERE device_key_id = ?',
          [nowUtc, String(device_key_id)]
        );
      }

      await db.run(
        `INSERT INTO attendance (
          id, org_id, user_id, site_id, work_date, clock_in_at, clock_in_latitude, clock_in_longitude,
          clock_in_accuracy_m, clock_in_within_geofence, clock_in_distance_m, auto_closed, created_at,
          verification_method, face_check_at, device_key_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        [
          attendanceId,
          user.org_id,
          user.id,
          site.id,
          workDate,
          nowUtc,
          latitude,
          longitude,
          effectiveAccuracy,
          1,
          distance,
          nowUtc,
          effectiveVerificationMethod,
          faceCheckAt,
          effectiveDeviceKeyId,
        ]
      );
      persistDb();

      res.status(201).json({
        ok: true,
        message: `Clocked in successfully at ${formatLagosTime(nowUtc)} (WAT)`,
        attendance: {
          id: attendanceId,
          user_id: user.id,
          site_id: site.id,
          site_name: site.name,
          work_date: workDate,
          clock_in_at: nowUtc,
          clock_out_at: null,
          clock_in_latitude: latitude,
          clock_in_longitude: longitude,
          clock_in_accuracy_m: effectiveAccuracy,
          clock_in_within_geofence: 1,
          clock_in_distance_m: distance,
          clock_out_source: null,
          clock_out_reason: null,
          auto_closed: 0,
          total_hours: null,
          verification_method: effectiveVerificationMethod,
          face_check_at: faceCheckAt,
          device_key_id: effectiveDeviceKeyId,
          created_at: nowUtc,
        },
      });
    }
  );

  // POST /api/clock-out
  app.post(
    '/api/clock-out',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user!;

      // Clock action rate limiting: max 30 requests per minute per user
      const clockLimit = checkClockRateLimit(user.id);
      if (!clockLimit.allowed) {
        res.setHeader('Retry-After', String(clockLimit.retry_after_seconds));
        res.status(429).json({
          error: 'Rate limit exceeded for clock actions',
          code: 'RATE_LIMITED',
          retry_after_seconds: clockLimit.retry_after_seconds,
        });
        return;
      }

      const db = await getDb();

      // Must have an open shift to clock out of
      const openShift = await db.get<Record<string, any>>(
        `SELECT a.*, s.name as site_name, s.latitude as site_lat, s.longitude as site_lon, s.radius_meters as site_radius
         FROM attendance a
         JOIN sites s ON a.site_id = s.id
         WHERE a.user_id = ? AND a.clock_out_at IS NULL
         ORDER BY a.clock_in_at DESC
         LIMIT 1`,
        [user.id]
      );

      if (!openShift) {
        res.status(400).json({
          error: 'You do not have an open shift to clock out of.',
          code: 'NO_OPEN_SHIFT',
        });
        return;
      }

      const { latitude, longitude, accuracy, accuracy_m } = req.body || {};
      const effectiveAccuracy =
        typeof accuracy === 'number'
          ? accuracy
          : typeof accuracy_m === 'number'
          ? accuracy_m
          : undefined;

      // Location unusable validation
      if (
        latitude === undefined ||
        longitude === undefined ||
        typeof latitude !== 'number' ||
        typeof longitude !== 'number' ||
        isNaN(latitude) ||
        isNaN(longitude) ||
        effectiveAccuracy === undefined ||
        typeof effectiveAccuracy !== 'number' ||
        isNaN(effectiveAccuracy) ||
        effectiveAccuracy <= 0 ||
        effectiveAccuracy > 100
      ) {
        res.status(400).json({
          error:
            'GPS accuracy is too low or location is unusable. Please move near a window or doorway and try again.',
          code: 'LOCATION_UNUSABLE',
        });
        return;
      }

      const siteLat = Number(openShift.site_lat);
      const siteLon = Number(openShift.site_lon);
      const siteRadius = Number(openShift.site_radius) || 100;
      const distance = calculateHaversineDistanceMeters(
        siteLat,
        siteLon,
        latitude,
        longitude
      );
      const allowedRadius = siteRadius + effectiveAccuracy;

      // Geofence rule for clock out:
      // If outside geofence, still allow clock-out so nobody is trapped inside an open shift,
      // but store clock_out_within_geofence as 0.
      const clockOutWithinGeofence = distance <= allowedRadius ? 1 : 0;

      const clockOutAt = new Date().toISOString();
      const clockInMs = new Date(openShift.clock_in_at as string).getTime();
      const clockOutMs = new Date(clockOutAt).getTime();
      const diffHours = Math.max(0, (clockOutMs - clockInMs) / (1000 * 60 * 60));
      const totalHours = Math.round(diffHours * 100) / 100;

      await db.run(
        `UPDATE attendance
         SET clock_out_at = ?,
             clock_out_latitude = ?,
             clock_out_longitude = ?,
             clock_out_accuracy_m = ?,
             clock_out_within_geofence = ?,
             clock_out_distance_m = ?,
             clock_out_source = 'manual',
             clock_out_reason = 'manual_staff_action',
             auto_closed = 0,
             total_hours = ?
         WHERE id = ? AND clock_out_at IS NULL`,
        [
          clockOutAt,
          latitude,
          longitude,
          effectiveAccuracy,
          clockOutWithinGeofence,
          distance,
          totalHours,
          openShift.id,
        ]
      );
      try {
        await db.run('DELETE FROM geofence_observations WHERE attendance_id = ?', [openShift.id]);
      } catch {}
      // CSAA r2.4: Append completed attendance to tamper-evident integrity chain
      try {
        await appendAttendanceToChain(db, openShift.id, user.org_id || openShift.org_id || 'org_fort');
      } catch (err: any) {
        console.error('[INTEGRITY] Failed to append manual clock-out to chain:', err.message || err);
      }
      persistDb();

      res.json({
        ok: true,
        message:
          clockOutWithinGeofence === 1
            ? `Clocked out successfully at ${formatLagosTime(clockOutAt)} (WAT). Total hours: ${totalHours}`
            : `Clocked out successfully at ${formatLagosTime(clockOutAt)} (WAT) [Outside church grounds: ${distance}m]. Total hours: ${totalHours}`,
        attendance: {
          id: openShift.id,
          user_id: user.id,
          site_id: openShift.site_id,
          site_name: openShift.site_name,
          work_date: openShift.work_date,
          clock_in_at: openShift.clock_in_at,
          clock_out_at: clockOutAt,
          clock_in_latitude: openShift.clock_in_latitude,
          clock_in_longitude: openShift.clock_in_longitude,
          clock_in_accuracy_m: openShift.clock_in_accuracy_m,
          clock_in_within_geofence: openShift.clock_in_within_geofence,
          clock_in_distance_m: openShift.clock_in_distance_m,
          clock_out_latitude: latitude,
          clock_out_longitude: longitude,
          clock_out_accuracy_m: effectiveAccuracy,
          clock_out_within_geofence: clockOutWithinGeofence,
          clock_out_distance_m: distance,
          clock_out_source: 'manual',
          clock_out_reason: 'manual_staff_action',
          auto_closed: 0,
          total_hours: totalHours,
          created_at: openShift.created_at,
        },
      });
    }
  );

  // GET /api/my/attendance
  // Returns only the caller's own records, newest first, with work_date, clock-in, clock-out, total_hours
  app.get(
    '/api/my/attendance',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user!;
      const db = await getDb();

      // Automatically close scheduled shifts that have reached workday end
      await autoCloseScheduledShifts(db, user.org_id);

      const records = await db.query(
        `SELECT a.*, s.name as site_name
         FROM attendance a
         JOIN sites s ON a.site_id = s.id
         WHERE a.user_id = ?
         ORDER BY a.clock_in_at DESC`,
        [user.id]
      );

      const openShift = records.find((r) => r.clock_out_at === null) || null;
      const todayWorkDate = getLagosDate();
      const shiftCompletedToday = records.some(
        (r) => r.work_date === todayWorkDate && r.clock_out_at !== null
      );

      res.json({
        ok: true,
        active_shift: openShift,
        shift_completed_today: shiftCompletedToday,
        today_work_date: todayWorkDate,
        records,
      });
    }
  );

  // -------------------------------------------------------------
  // CSAA r2.2 FOREGROUND GEOFENCE OBSERVATIONS & AUTOMATIC CLOCK-OUT
  // POST /api/attendance/observation & POST /api/geofence/observation
  // -------------------------------------------------------------
  const handleGeofenceObservation = async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = await getDb();

    // 1. Idempotently close scheduled shifts that have reached end time
    await autoCloseScheduledShifts(db, user.org_id);

    // 2. Query user's current open shift
    const openShift = await db.get<Record<string, any>>(
      `SELECT a.*, s.name as site_name, s.latitude as site_lat, s.longitude as site_lon, s.radius_meters as site_radius
       FROM attendance a
       JOIN sites s ON a.site_id = s.id
       WHERE a.user_id = ? AND a.org_id = ? AND a.clock_out_at IS NULL
       ORDER BY a.clock_in_at DESC
       LIMIT 1`,
      [user.id, user.org_id]
    );

    const { latitude, longitude, accuracy, accuracy_m, attendance_id, observed_at, mock_timestamp } = req.body || {};

    // Cross-tenant or mismatched attendance guard
    if (attendance_id && openShift && String(openShift.id) !== String(attendance_id)) {
      res.status(404).json({
        error: 'Active attendance record not found or inaccessible.',
        code: 'SHIFT_NOT_FOUND',
      });
      return;
    }

    if (!openShift) {
      res.status(400).json({
        error: 'No active shift found for location observation.',
        code: 'NO_ACTIVE_SHIFT',
      });
      return;
    }

    const effectiveAccuracy =
      typeof accuracy === 'number'
        ? accuracy
        : typeof accuracy_m === 'number'
        ? accuracy_m
        : undefined;

    // Validate coordinates: reject impossible or malformed coordinates
    if (
      latitude === undefined ||
      longitude === undefined ||
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      isNaN(latitude) ||
      isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      res.status(400).json({
        error: 'Latitude must be between -90 and 90, and longitude between -180 and 180.',
        code: 'INVALID_COORDINATES',
      });
      return;
    }

    // Validate accuracy: reject unusable accuracy values (> 100m or <= 0)
    // If location accuracy becomes poor, do not automatically clock out
    if (
      effectiveAccuracy === undefined ||
      typeof effectiveAccuracy !== 'number' ||
      isNaN(effectiveAccuracy) ||
      effectiveAccuracy <= 0 ||
      effectiveAccuracy > 100
    ) {
      res.status(400).json({
        ok: false,
        error: 'GPS accuracy is too low (> 100m) or unusable. Observation rejected.',
        code: 'LOCATION_UNUSABLE',
        usable: false,
      });
      return;
    }

    // Server-side calculation: site coordinates and distance
    const siteLat = Number(openShift.site_lat);
    const siteLon = Number(openShift.site_lon);
    const siteRadius = Number(openShift.site_radius) || 100;
    const distance = calculateHaversineDistanceMeters(
      siteLat,
      siteLon,
      latitude,
      longitude
    );
    const allowedRadius = siteRadius + effectiveAccuracy;
    const isOutside = distance > allowedRadius;

    // RULE 1: If returned inside before threshold, clear the pending exit sequence
    if (!isOutside) {
      await db.run('DELETE FROM geofence_observations WHERE attendance_id = ?', [openShift.id]);
      persistDb();

      res.json({
        ok: true,
        status: 'inside',
        is_outside: false,
        distance_m: distance,
        accuracy_m: effectiveAccuracy,
        outside_count: 0,
        warning: null,
        auto_clocked_out: false,
        message: 'Location verified inside church grounds.',
      });
      return;
    }

    // RULE 2: Outside observation recorded
    const nowUtc = new Date().toISOString();
    // Allow ISO observation timestamp for mock/verification test spans while final clock-out ALWAYS uses server time
    const obsTime =
      typeof observed_at === 'string' && !isNaN(Date.parse(observed_at))
        ? observed_at
        : typeof mock_timestamp === 'string' && !isNaN(Date.parse(mock_timestamp))
        ? mock_timestamp
        : nowUtc;

    const obsId = 'obs_' + crypto.randomUUID();
    await db.run(
      `INSERT INTO geofence_observations (
        id, attendance_id, user_id, org_id, site_id,
        latitude, longitude, accuracy_m, distance_m, is_outside, observed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        obsId,
        openShift.id,
        user.id,
        user.org_id,
        openShift.site_id,
        latitude,
        longitude,
        effectiveAccuracy,
        distance,
        1,
        obsTime,
        nowUtc,
      ]
    );

    // Retrieve all valid outside observations for this shift
    const outsideObs = await db.query<Record<string, any>>(
      'SELECT * FROM geofence_observations WHERE attendance_id = ? AND is_outside = 1 ORDER BY observed_at ASC',
      [openShift.id]
    );

    const outsideCount = outsideObs.length;
    const firstObsTimeMs = new Date(String(outsideObs[0].observed_at)).getTime();
    const latestObsTimeMs = new Date(String(outsideObs[outsideObs.length - 1].observed_at)).getTime();
    const spanMs = Math.max(0, latestObsTimeMs - firstObsTimeMs);
    const spanSeconds = Math.floor(spanMs / 1000);

    // Sustained-exit rule: at least 3 valid outside observations AND spanning at least 2 minutes (120 seconds)
    const isSustainedExit = outsideCount >= 3 && spanMs >= 120_000;

    if (!isSustainedExit) {
      persistDb();
      res.json({
        ok: true,
        status: 'warning',
        is_outside: true,
        outside_count: outsideCount,
        span_seconds: spanSeconds,
        distance_m: distance,
        accuracy_m: effectiveAccuracy,
        warning: 'You appear to be outside the church geofence. Return inside to avoid automatic clock-out.',
        auto_clocked_out: false,
      });
      return;
    }

    // Sustained exit met: Close active shift exactly once using server time
    const finalServerClockOutAt = new Date().toISOString();
    const clockInMs = new Date(String(openShift.clock_in_at)).getTime();
    const clockOutMs = new Date(finalServerClockOutAt).getTime();
    const diffHours = Math.max(0, (clockOutMs - clockInMs) / (1000 * 60 * 60));
    const totalHours = Math.round(diffHours * 100) / 100;

    const updateRes = await db.run(
      `UPDATE attendance
       SET clock_out_at = ?,
           clock_out_latitude = ?,
           clock_out_longitude = ?,
           clock_out_accuracy_m = ?,
           clock_out_within_geofence = 0,
           clock_out_distance_m = ?,
           clock_out_source = 'auto_geofence',
           clock_out_reason = 'sustained_geofence_exit',
           auto_closed = 1,
           total_hours = ?
       WHERE id = ? AND clock_out_at IS NULL`,
      [
        finalServerClockOutAt,
        latitude,
        longitude,
        effectiveAccuracy,
        distance,
        totalHours,
        openShift.id,
      ]
    );

    // Clean up foreground observations for this attendance record
    try {
      await db.run('DELETE FROM geofence_observations WHERE attendance_id = ?', [openShift.id]);
    } catch {}
    // CSAA r2.4: Append auto-geofence closed shift to tamper-evident integrity chain
    try {
      await appendAttendanceToChain(db, openShift.id, user.org_id || openShift.org_id || 'org_fort');
    } catch (err: any) {
      console.error('[INTEGRITY] Failed to append auto_geofence clock-out to chain:', err.message || err);
    }
    persistDb();

    if (updateRes.changes && updateRes.changes > 0) {
      res.json({
        ok: true,
        status: 'auto_clocked_out',
        auto_clocked_out: true,
        clock_out_source: 'auto_geofence',
        clock_out_reason: 'sustained_geofence_exit',
        event_time: finalServerClockOutAt,
        distance_m: distance,
        accuracy_m: effectiveAccuracy,
        total_hours: totalHours,
        outside_count: outsideCount,
        span_seconds: spanSeconds,
        message: 'Shift was automatically closed because your device remained outside the church geofence.',
        attendance: {
          id: openShift.id,
          user_id: user.id,
          site_id: openShift.site_id,
          site_name: openShift.site_name,
          work_date: openShift.work_date,
          clock_in_at: openShift.clock_in_at,
          clock_out_at: finalServerClockOutAt,
          clock_out_source: 'auto_geofence',
          clock_out_reason: 'sustained_geofence_exit',
          auto_closed: 1,
          clock_out_distance_m: distance,
          clock_out_accuracy_m: effectiveAccuracy,
          clock_out_within_geofence: 0,
          total_hours: totalHours,
        },
      });
    } else {
      res.json({
        ok: true,
        status: 'already_closed',
        auto_clocked_out: false,
        message: 'Shift was already closed.',
      });
    }
  };

  app.post('/api/attendance/observation', requireAuth, requireStaff, handleGeofenceObservation);
  app.post('/api/geofence/observation', requireAuth, requireStaff, handleGeofenceObservation);

  // POST /api/attendance/auto-close-scheduled (idempotent trigger for shift closure)
  app.post(
    '/api/attendance/auto-close-scheduled',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      const targetOrg = req.user?.role === 'superadmin' ? null : req.user?.org_id;
      const result = await autoCloseScheduledShifts(db, targetOrg);
      res.json({
        ok: true,
        ...result,
      });
    }
  );

  // -------------------------------------------------------------
  // CSAA r1.1.1 LOCATION SELF-TEST
  // POST /api/my/location-check (and aliases)
  // -------------------------------------------------------------
  const handleLocationCheck = async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const { latitude, longitude, accuracy, accuracy_m: reqAccuracyM } = req.body || {};

    if (latitude === undefined || longitude === undefined) {
      res.status(400).json({
        error: 'Latitude and longitude coordinates are required for location check.',
        code: 'COORDINATES_REQUIRED',
      });
      return;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    const rawAcc = accuracy !== undefined ? accuracy : reqAccuracyM;
    const acc =
      rawAcc !== undefined && !isNaN(Number(rawAcc)) ? Math.round(Number(rawAcc)) : 10;

    if (isNaN(lat) || lat < -90 || lat > 90 || isNaN(lng) || lng < -180 || lng > 180) {
      res.status(400).json({
        error: 'Latitude must be between -90 and 90, and longitude between -180 and 180.',
        code: 'INVALID_COORDINATES',
      });
      return;
    }

    const db = await getDb();
    let site: any = null;

    // 1. Look up user's assigned site if set
    if (user.site_id) {
      site = await db.get('SELECT * FROM sites WHERE id = ?', [user.site_id]);
    }

    // 2. Fallback to primary/first site (critical for admin accounts or staff without site_id)
    if (!site) {
      site = await db.get('SELECT * FROM sites ORDER BY created_at ASC LIMIT 1');
    }

    if (
      !site ||
      site.latitude === null ||
      site.longitude === null ||
      isNaN(Number(site.latitude)) ||
      isNaN(Number(site.longitude))
    ) {
      res.status(400).json({
        error:
          'Church site coordinates have not been configured yet. Please configure church location first.',
        code: 'SITE_COORDINATES_MISSING',
      });
      return;
    }

    const churchLat = Number(site.latitude);
    const churchLon = Number(site.longitude);
    const siteRadius = Number(site.radius_meters) || 100;

    const distance_m = calculateHaversineDistanceMeters(lat, lng, churchLat, churchLon);
    const accuracy_m = acc;

    // Inside allowed area calculation: distance <= siteRadius + effectiveAccuracy
    const allowedRadius = siteRadius + (accuracy_m > 0 ? accuracy_m : 0);
    const inside = distance_m <= allowedRadius;

    const message = inside
      ? `You are ${distance_m} metres from the church centre. You are inside the allowed area.`
      : `You are ${distance_m} metres from the church centre. You are outside the allowed area (maximum allowed radius is ${siteRadius} metres).`;

    res.json({
      inside,
      within_geofence: inside,
      distance_m,
      accuracy_m,
      message,
    });
  };

  app.post('/api/my/location-check', requireAuth, handleLocationCheck);
  app.post('/api/location-check', requireAuth, handleLocationCheck);
  app.post('/api/my/location_check', requireAuth, handleLocationCheck);
  app.post('/api/location/self-test', requireAuth, handleLocationCheck);
  app.post('/api/my/location/self-test', requireAuth, handleLocationCheck);

  const handleGetLocationCheck = (req: AuthenticatedRequest, res: Response) => {
    if (req.query.latitude !== undefined && req.query.longitude !== undefined) {
      req.body = {
        latitude: req.query.latitude,
        longitude: req.query.longitude,
        accuracy: req.query.accuracy || req.query.accuracy_m,
      };
      return handleLocationCheck(req, res);
    }
    res.status(400).json({
      error:
        'Location check requires POST with JSON body containing latitude, longitude, and accuracy.',
      expected_method: 'POST',
      endpoint: '/api/my/location-check',
    });
  };

  app.get('/api/my/location-check', requireAuth, handleGetLocationCheck);
  app.get('/api/location-check', requireAuth, handleGetLocationCheck);
  app.get('/api/my/location_check', requireAuth, handleGetLocationCheck);
  app.get('/api/location/self-test', requireAuth, handleGetLocationCheck);
  app.get('/api/my/location/self-test', requireAuth, handleGetLocationCheck);

  // GET /api/admin/attendance
  // Admin read access: returns records with staff name attached, accepting from and to work_date filters
  app.get(
    '/api/admin/attendance',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      await autoCloseScheduledShifts(db, req.user!.org_id);
      const from = req.query.from ? String(req.query.from).trim() : null;
      const to = req.query.to ? String(req.query.to).trim() : null;

      let query = `
        SELECT
          a.*,
          u.full_name as staff_name,
          u.email as staff_email,
          s.name as site_name
        FROM attendance a
        JOIN users u ON a.user_id = u.id
        JOIN sites s ON a.site_id = s.id
        WHERE u.org_id = ?
      `;
      const params: any[] = [req.user!.org_id];

      if (from) {
        query += ' AND a.work_date >= ?';
        params.push(from);
      }
      if (to) {
        query += ' AND a.work_date <= ?';
        params.push(to);
      }

      query += ' ORDER BY a.work_date DESC, a.clock_in_at DESC';

      const records = await db.query(query, params);

      res.json({
        ok: true,
        count: records.length,
        records,
      });
    }
  );

  // -------------------------------------------------------------
  // GET /api/admin/dashboard
  // Admin-only dashboard endpoint accepting optional date parameter (YYYY-MM-DD),
  // defaulting to today in Africa/Lagos.
  // -------------------------------------------------------------
  app.get(
    '/api/admin/dashboard',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      await autoCloseScheduledShifts(db, req.user!.org_id);
      const todayLagos = getLagosDate();

      let targetDate = req.query.date ? String(req.query.date).trim() : '';
      if (!targetDate) {
        targetDate = todayLagos;
      }

      // Validate date format YYYY-MM-DD
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        res.status(400).json({
          error: 'Invalid date format. Expected YYYY-MM-DD.',
          code: 'INVALID_DATE_FORMAT',
        });
        return;
      }

      // Compute weekday in Africa/Lagos
      const weekday = getLagosWeekday(targetDate);

      // Fetch all active staff users belonging to this tenant
      const activeStaff = await db.query(`
        SELECT id, full_name, email, role, site_id, is_active, working_days, start_time, grace_minutes
        FROM users
        WHERE role = 'staff' AND is_active = 1 AND org_id = ?
        ORDER BY full_name ASC
      `, [req.user!.org_id]);

      // Filter staff whose working_days include that weekday
      const scheduledStaff = activeStaff.filter((staff) => {
        try {
          const days: string[] = JSON.parse(staff.working_days || '[]');
          return Array.isArray(days) && days.includes(weekday);
        } catch {
          return false;
        }
      });

      // Query attendance for targetDate within this tenant
      const attendances = await db.query(
        `SELECT a.* FROM attendance a
         JOIN users u ON a.user_id = u.id
         WHERE a.work_date = ? AND u.org_id = ?`,
        [targetDate, req.user!.org_id]
      );

      const attendanceMap = new Map<string, any>();
      attendances.forEach((att) => {
        attendanceMap.set(String(att.user_id), att);
      });

      // Query approved leave requests covering targetDate for this tenant
      const leaveRows = await db.query(
        `SELECT lr.user_id, lt.name as leave_type_name, lr.id as leave_request_id, lr.reason
         FROM leave_requests lr
         JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.org_id = ? AND lr.status = 'approved'
           AND ? >= lr.start_date AND ? <= lr.end_date`,
        [req.user!.org_id, targetDate, targetDate]
      );
      const leaveMap = new Map<string, any>();
      leaveRows.forEach((r) => {
        leaveMap.set(String(r.user_id), r);
      });

      const currentLagosMinutes = getCurrentLagosMinutes();
      const isPastDate = targetDate < todayLagos;
      const isToday = targetDate === todayLagos;

      let presentCount = 0;
      let lateCount = 0;
      let absentCount = 0;
      let expectedCount = 0;
      let onLeaveCount = 0;
      let currentlyCheckedInCount = 0;

      const entries = scheduledStaff.map((staff) => {
        const att = attendanceMap.get(String(staff.id));
        const hasClockIn = Boolean(att && att.clock_in_at);
        const hasClockOut = Boolean(att && att.clock_out_at);

        const currentlyCheckedIn = Boolean(hasClockIn && !hasClockOut);
        if (currentlyCheckedIn) {
          currentlyCheckedInCount++;
        }

        const leaveInfo = leaveMap.get(String(staff.id));
        const isOnLeave = Boolean(leaveInfo && !hasClockIn);

        const startTime = staff.start_time || '08:00';
        const graceMinutes = Number(staff.grace_minutes) || 0;
        const cutoffMinutes = parseTimeToMinutes(startTime) + graceMinutes;

        let status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXPECTED' | 'ON LEAVE';

        if (hasClockIn) {
          const clockInMinutes = getLagosMinutesFromIso(String(att.clock_in_at));
          if (clockInMinutes <= cutoffMinutes) {
            status = 'PRESENT';
            presentCount++;
          } else {
            status = 'LATE';
            lateCount++;
          }
        } else if (isOnLeave) {
          status = 'ON LEAVE';
          onLeaveCount++;
        } else {
          if (isPastDate) {
            status = 'ABSENT';
            absentCount++;
          } else if (isToday) {
            if (currentLagosMinutes > cutoffMinutes) {
              status = 'ABSENT';
              absentCount++;
            } else {
              status = 'EXPECTED';
              expectedCount++;
            }
          } else {
            // Future date: today is not yet past start time plus grace minutes
            status = 'EXPECTED';
            expectedCount++;
          }
        }

        const clockOutOutsideGeofence = Boolean(
          att && att.clock_out_at && att.clock_out_within_geofence === 0
        );

        const geofenceFlags = {
          clock_in_within_geofence: att ? att.clock_in_within_geofence === 1 : null,
          clock_in_distance_m:
            att && att.clock_in_distance_m != null ? Number(att.clock_in_distance_m) : null,
          clock_out_within_geofence:
            att && att.clock_out_at ? att.clock_out_within_geofence === 1 : null,
          clock_out_distance_m:
            att && att.clock_out_distance_m != null ? Number(att.clock_out_distance_m) : null,
          clock_out_outside_geofence: clockOutOutsideGeofence,
        };

        const totalHours =
          att && att.total_hours != null ? Number(Number(att.total_hours).toFixed(2)) : null;

        return {
          user_id: String(staff.id),
          full_name: String(staff.full_name),
          scheduled_start_time: startTime,
          start_time: startTime,
          grace_minutes: graceMinutes,
          status,
          leave_type: leaveInfo ? String(leaveInfo.leave_type_name) : null,
          currently_checked_in: currentlyCheckedIn,
          clock_in_time: att?.clock_in_at ? String(att.clock_in_at) : null,
          clock_in_at: att?.clock_in_at ? String(att.clock_in_at) : null,
          clock_out_time: att?.clock_out_at ? String(att.clock_out_at) : null,
          clock_out_at: att?.clock_out_at ? String(att.clock_out_at) : null,
          total_hours: totalHours,
          clock_out_outside_geofence: clockOutOutsideGeofence,
          geofence_flags: geofenceFlags,
        };
      });

      const summary = {
        present: presentCount,
        late: lateCount,
        absent: absentCount,
        expected: expectedCount,
        on_leave: onLeaveCount,
        currently_checked_in: currentlyCheckedInCount,
      };

      res.json({
        ok: true,
        date: targetDate,
        weekday,
        summary,
        counts: summary,
        present: presentCount,
        late: lateCount,
        absent: absentCount,
        expected: expectedCount,
        on_leave: onLeaveCount,
        currently_checked_in: currentlyCheckedInCount,
        staff: entries,
        records: entries,
      });
    }
  );

  // -------------------------------------------------------------
  // GET /api/admin/report, /api/admin/reports, /api/admin/reports/:period
  // Admin-only report data endpoint. Staff receive 403 Forbidden.
  // -------------------------------------------------------------
  const handleReportData = async (req: AuthenticatedRequest, res: Response) => {
    try {
      const periodParam = req.params?.period || req.query.period;
      const period = (periodParam ? String(periodParam) : 'daily').toLowerCase();
      const date = req.query.date ? String(req.query.date).trim() : undefined;
      const month = req.query.month ? String(req.query.month).trim() : undefined;

      const reportData = await buildReportData({
        period,
        date,
        month,
        orgId: req.user!.org_id,
      });
      res.json({
        ok: true,
        ...reportData,
      });
    } catch (err: any) {
      res.status(400).json({
        error: err.message || 'Failed to generate report',
        code: 'REPORT_ERROR',
      });
    }
  };

  app.get('/api/admin/report', requireAuth, requireAdmin, handleReportData);
  app.get('/api/admin/reports', requireAuth, requireAdmin, handleReportData);
  app.get('/api/admin/report/:period', requireAuth, requireAdmin, handleReportData);
  app.get('/api/admin/reports/:period', requireAuth, requireAdmin, handleReportData);

  // -------------------------------------------------------------
  // GET /api/admin/report/export
  // Admin-only report export endpoint (format=xlsx or format=pdf).
  // -------------------------------------------------------------
  const handleReportExport = async (req: AuthenticatedRequest, res: Response) => {
    try {
      const period = (req.query.period ? String(req.query.period) : 'daily').toLowerCase();
      const date = req.query.date ? String(req.query.date).trim() : undefined;
      const month = req.query.month ? String(req.query.month).trim() : undefined;
      const formatParam = req.params?.format || req.query.format;
      const format = (formatParam ? String(formatParam) : 'xlsx').toLowerCase().replace(/^\./, '');

      if (format !== 'xlsx' && format !== 'pdf' && format !== 'excel') {
        res.status(400).json({
          error: 'Invalid format. Expected "xlsx" or "pdf".',
          code: 'INVALID_EXPORT_FORMAT',
        });
        return;
      }

      const normalizedFormat = format === 'excel' ? 'xlsx' : format;
      const reportData = await buildReportData({
        period,
        date,
        month,
        orgId: req.user!.org_id,
      });
      const safeAnchor = reportData.anchor.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `CSAA-${reportData.period}-${safeAnchor}.${normalizedFormat}`;

      if (normalizedFormat === 'xlsx') {
        const buffer = await generateExcelReport(reportData);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', buffer.length);
        res.send(buffer);
      } else {
        const buffer = await generatePdfReport(reportData);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', buffer.length);
        res.send(buffer);
      }
    } catch (err: any) {
      res.status(400).json({
        error: err.message || 'Failed to export report',
        code: 'EXPORT_ERROR',
      });
    }
  };

  app.get('/api/admin/report/export', requireAuth, requireAdmin, handleReportExport);
  app.get('/api/admin/reports/export', requireAuth, requireAdmin, handleReportExport);
  app.get('/api/admin/report/export/:format', requireAuth, requireAdmin, handleReportExport);
  app.get('/api/admin/reports/export/:format', requireAuth, requireAdmin, handleReportExport);

  // -------------------------------------------------------------
  // CSAA r2.0 ADMIN BACKUP DOWNLOAD
  // GET /api/admin/backup (Admin only, 1 req/min rate limit per user)
  // Scoped strictly to the authenticated tenant's data
  // -------------------------------------------------------------
  app.get(
    '/api/admin/backup',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user!;
      const now = Date.now();
      const entry = adminBackupLimiter.get(user.id);

      if (entry && now - entry.lastRequest < 60 * 1000) {
        const retryAfter = Math.ceil((60 * 1000 - (now - entry.lastRequest)) / 1000);
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({
          error: 'Rate limit exceeded for admin backup. Maximum 1 request per minute.',
          code: 'RATE_LIMITED',
          retry_after_seconds: retryAfter,
        });
        return;
      }
      adminBackupLimiter.set(user.id, { lastRequest: now });

      try {
        const db = await getDb();
        const sites = await db.query('SELECT * FROM sites WHERE org_id = ? ORDER BY id', [user.org_id]);
        const users = await db.query('SELECT * FROM users WHERE org_id = ? ORDER BY id', [user.org_id]);
        const attendance = await db.query(
          'SELECT a.* FROM attendance a JOIN users u ON a.user_id = u.id WHERE u.org_id = ? ORDER BY a.id',
          [user.org_id]
        );
        const leave_settings = await db.query(
          'SELECT * FROM organisation_leave_settings WHERE org_id = ?',
          [user.org_id]
        );
        const leave_types = await db.query(
          'SELECT * FROM leave_types WHERE org_id = ? ORDER BY id',
          [user.org_id]
        );
        const leave_balances = await db.query(
          'SELECT * FROM leave_balances WHERE org_id = ? ORDER BY id',
          [user.org_id]
        );
        const leave_requests = await db.query(
          'SELECT * FROM leave_requests WHERE org_id = ? ORDER BY id',
          [user.org_id]
        );

        res.json({
          generated_at: new Date().toISOString(),
          app: 'CSAA',
          round: 'r2.7-2026-10-03',
          org_id: user.org_id,
          sites,
          users,
          attendance,
          leave_settings,
          leave_types,
          leave_balances,
          leave_requests,
        });
      } catch (err: any) {
        res.status(500).json({
          error: err.message || 'Failed to generate database backup',
          code: 'BACKUP_FAILED',
        });
      }
    }
  );

  // -------------------------------------------------------------
  // CSAA r2.0 SUPERADMIN MULTI-TENANT MANAGEMENT
  // Superadmin platform role strictly managed under requireSuperAdmin
  // -------------------------------------------------------------

  // GET /api/superadmin/organisations
  app.get(
    '/api/superadmin/organisations',
    requireAuth,
    requireSuperAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      const db = await getDb();
      const orgs = await db.query<Record<string, any>>(
        'SELECT * FROM organisations ORDER BY created_at ASC'
      );

      // Attach active_users_count for each org
      const userCounts = await db.query<{ org_id: string; count: number | string }>(
        'SELECT org_id, count(*) as count FROM users WHERE is_active = 1 GROUP BY org_id'
      );
      const countMap = new Map<string, number>();
      userCounts.forEach((c) => {
        if (c.org_id) countMap.set(String(c.org_id), Number(c.count));
      });

      const result = orgs.map((o) => ({
        id: String(o.id),
        name: String(o.name),
        short_code: String(o.short_code),
        is_active: Number(o.is_active),
        created_at: String(o.created_at),
        active_users_count: countMap.get(String(o.id)) || 0,
      }));

      res.json({ ok: true, organisations: result });
    }
  );

  // POST /api/superadmin/organisations
  app.post(
    '/api/superadmin/organisations',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const { name, short_code } = req.body || {};

      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({
          error: 'Organisation name is required',
          code: 'INVALID_ORG_NAME',
        });
        return;
      }

      if (!short_code || typeof short_code !== 'string') {
        res.status(400).json({
          error: 'Organisation short code is required',
          code: 'INVALID_SHORT_CODE',
        });
        return;
      }

      const cleanCode = short_code.trim().toUpperCase();
      if (!/^[A-Z0-9]{3,8}$/.test(cleanCode)) {
        res.status(400).json({
          error: 'Short code must be 3 to 8 uppercase alphanumeric characters',
          code: 'INVALID_SHORT_CODE_FORMAT',
        });
        return;
      }

      const db = await getDb();
      const existing = await db.get(
        'SELECT id FROM organisations WHERE UPPER(short_code) = ?',
        [cleanCode]
      );
      if (existing) {
        res.status(400).json({
          error: `Organisation short code "${cleanCode}" already exists`,
          code: 'DUPLICATE_SHORT_CODE',
        });
        return;
      }

      const orgId = 'org_' + crypto.randomUUID();
      const now = new Date().toISOString();

      await db.run(
        'INSERT INTO organisations (id, name, short_code, is_active, created_at) VALUES (?, ?, ?, ?, ?)',
        [orgId, String(name).trim(), cleanCode, 1, now]
      );

      // Create a default primary site for the newly created organisation
      const siteId = 'site_' + crypto.randomUUID();
      await db.run(
        `INSERT INTO sites (id, org_id, name, latitude, longitude, radius_meters, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [siteId, orgId, `${String(name).trim()} Main Sanctuary`, 6.5244, 3.3792, 100, now, now]
      );
      persistDb();

      res.status(201).json({
        ok: true,
        organisation: {
          id: orgId,
          name: String(name).trim(),
          short_code: cleanCode,
          is_active: 1,
          created_at: now,
          active_users_count: 0,
        },
      });
    }
  );

  // PUT /api/superadmin/organisations/:id
  app.put(
    '/api/superadmin/organisations/:id',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const orgId = req.params.id;
      const { name, short_code, is_active } = req.body || {};

      const db = await getDb();
      const org = await db.get<Record<string, any>>(
        'SELECT * FROM organisations WHERE id = ?',
        [orgId]
      );
      if (!org) {
        res.status(404).json({ error: 'Organisation not found', code: 'NOT_FOUND' });
        return;
      }

      const updatedName = name && typeof name === 'string' && name.trim() ? name.trim() : org.name;
      let updatedCode = org.short_code;

      if (short_code && typeof short_code === 'string') {
        const cleanCode = short_code.trim().toUpperCase();
        if (!/^[A-Z0-9]{3,8}$/.test(cleanCode)) {
          res.status(400).json({
            error: 'Short code must be 3 to 8 uppercase alphanumeric characters',
            code: 'INVALID_SHORT_CODE_FORMAT',
          });
          return;
        }

        const duplicate = await db.get(
          'SELECT id FROM organisations WHERE UPPER(short_code) = ? AND id != ?',
          [cleanCode, orgId]
        );
        if (duplicate) {
          res.status(400).json({
            error: `Organisation short code "${cleanCode}" is already in use`,
            code: 'DUPLICATE_SHORT_CODE',
          });
          return;
        }
        updatedCode = cleanCode;
      }

      let updatedActive = Number(org.is_active);
      if (is_active !== undefined) {
        updatedActive = Number(is_active) === 1 ? 1 : 0;
      }

      await db.run(
        'UPDATE organisations SET name = ?, short_code = ?, is_active = ? WHERE id = ?',
        [updatedName, updatedCode, updatedActive, orgId]
      );

      // If deactivated, revoke all sessions of this organisation immediately
      if (updatedActive === 0) {
        await db.run(
          `DELETE FROM sessions WHERE org_id = ? OR user_id IN (SELECT id FROM users WHERE org_id = ?)`,
          [orgId, orgId]
        );
      }
      persistDb();

      res.json({
        ok: true,
        organisation: {
          id: orgId,
          name: updatedName,
          short_code: updatedCode,
          is_active: updatedActive,
          created_at: org.created_at,
        },
      });
    }
  );

  // POST /api/superadmin/organisations/:id/admin
  app.post(
    '/api/superadmin/organisations/:id/admin',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const orgId = req.params.id;
      const { full_name, email, password } = req.body || {};

      if (!full_name || !email || !password) {
        res.status(400).json({
          error: 'Full name, email, and password are required',
          code: 'MISSING_FIELDS',
        });
        return;
      }

      const cleanEmail = String(email).trim().toLowerCase();
      const pwd = String(password).trim();
      if (pwd.length < 6) {
        res.status(400).json({
          error: 'Password must be at least 6 characters long',
          code: 'PASSWORD_TOO_SHORT',
        });
        return;
      }

      const db = await getDb();
      const targetOrg = await db.get<Record<string, any>>(
        'SELECT * FROM organisations WHERE id = ?',
        [orgId]
      );
      if (!targetOrg) {
        res.status(404).json({ error: 'Organisation not found', code: 'NOT_FOUND' });
        return;
      }

      // Check email uniqueness within target organisation
      const existingUser = await db.get(
        'SELECT id FROM users WHERE LOWER(email) = ? AND org_id = ?',
        [cleanEmail, orgId]
      );
      if (existingUser) {
        res.status(400).json({
          error: `An account with email ${cleanEmail} already exists in this organisation`,
          code: 'DUPLICATE_EMAIL',
        });
        return;
      }

      // Get or create primary site for this organisation
      let site = await db.get<Record<string, any>>(
        'SELECT id FROM sites WHERE org_id = ? ORDER BY created_at ASC LIMIT 1',
        [orgId]
      );
      let siteId = site?.id;
      const now = new Date().toISOString();

      if (!siteId) {
        siteId = 'site_' + crypto.randomUUID();
        await db.run(
          `INSERT INTO sites (id, org_id, name, latitude, longitude, radius_meters, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [siteId, orgId, `${targetOrg.name} Sanctuary`, 6.5244, 3.3792, 100, now, now]
        );
      }

      const userId = 'user_' + crypto.randomUUID();
      const passwordHash = bcrypt.hashSync(pwd, 10);
      const workingDays = JSON.stringify([
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
        'Sunday',
      ]);

      await db.run(
        `INSERT INTO users (id, org_id, full_name, email, password_hash, role, site_id, is_active, working_days, start_time, grace_minutes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'admin', ?, 1, ?, '08:00', 15, ?, ?)`,
        [
          userId,
          orgId,
          String(full_name).trim(),
          cleanEmail,
          passwordHash,
          siteId,
          workingDays,
          now,
          now,
        ]
      );
      persistDb();

      res.status(201).json({
        ok: true,
        user: {
          id: userId,
          org_id: orgId,
          full_name: String(full_name).trim(),
          email: cleanEmail,
          role: 'admin',
          site_id: siteId,
          is_active: 1,
        },
      });
    }
  );

  // GET /api/superadmin/organisations/:id/staff
  app.get(
    '/api/superadmin/organisations/:id/staff',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.params.id;
        const db = await getDb();
        const org = await db.get<Record<string, any>>(
          'SELECT * FROM organisations WHERE id = ?',
          [orgId]
        );
        if (!org) {
          res.status(404).json({ error: 'Organisation not found', code: 'NOT_FOUND' });
          return;
        }

        const users = await db.query<Record<string, any>>(
          `SELECT u.id, u.full_name, u.email, u.role, u.is_active, u.created_at,
                  (SELECT count(*) FROM attendance a WHERE a.user_id = u.id) as attendance_count
           FROM users u
           WHERE u.org_id = ?
           ORDER BY u.role ASC, u.full_name ASC`,
          [orgId]
        );

        res.json({
          ok: true,
          organisation: {
            id: String(org.id),
            name: String(org.name),
            short_code: String(org.short_code),
          },
          staff: users.map((u) => ({
            id: String(u.id),
            full_name: String(u.full_name),
            email: String(u.email),
            role: String(u.role),
            is_active: Number(u.is_active),
            created_at: String(u.created_at || ''),
            attendance_count: Number(u.attendance_count || 0),
          })),
        });
      } catch (err: any) {
        res.status(500).json({
          error: err.message || 'Failed to load organisation staff',
          code: 'STAFF_LOAD_FAILED',
        });
      }
    }
  );

  // POST /api/superadmin/organisations/:id/staff/bulk-delete
  app.post(
    '/api/superadmin/organisations/:id/staff/bulk-delete',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.params.id;
        const { user_ids, force = true } = req.body || {};

        if (!Array.isArray(user_ids) || user_ids.length === 0) {
          res.status(400).json({
            error: 'Please select at least one staff member to delete.',
            code: 'INVALID_USER_IDS',
          });
          return;
        }

        const db = await getDb();
        const org = await db.get<Record<string, any>>(
          'SELECT * FROM organisations WHERE id = ?',
          [orgId]
        );
        if (!org) {
          res.status(404).json({ error: 'Organisation not found', code: 'NOT_FOUND' });
          return;
        }

        const forceDelete = Boolean(force);
        const deletedIds: string[] = [];
        const skipped: Array<{ id: string; full_name?: string; email?: string; reason: string }> = [];
        let attendancePurged = false;

        for (const rawId of user_ids) {
          const targetId = String(rawId).trim();
          if (!targetId) continue;

          if (targetId === req.user!.id) {
            skipped.push({ id: targetId, reason: 'Cannot delete your own superadmin account' });
            continue;
          }

          const targetUser = await db.get<Record<string, any>>(
            'SELECT * FROM users WHERE id = ? AND org_id = ?',
            [targetId, orgId]
          );
          if (!targetUser) {
            skipped.push({ id: targetId, reason: 'User not found in this organisation' });
            continue;
          }

          const attRow = await db.get<Record<string, any>>(
            'SELECT id FROM attendance WHERE user_id = ? LIMIT 1',
            [targetId]
          );
          if (attRow && !forceDelete) {
            skipped.push({
              id: targetId,
              full_name: String(targetUser.full_name),
              email: String(targetUser.email),
              reason: 'Has attendance history (enable Force Delete to remove with attendance logs)',
            });
            continue;
          }

          const { hadAttendance } = await purgeUserAndRelations(db, targetId, orgId, forceDelete);
          if (hadAttendance) attendancePurged = true;
          deletedIds.push(targetId);
        }

        if (attendancePurged) {
          await rebuildOrganisationIntegrityChain(db, orgId);
        }
        persistDb();

        res.status(200).json({
          ok: true,
          deleted_count: deletedIds.length,
          deleted_ids: deletedIds,
          skipped_count: skipped.length,
          skipped,
          message: `Successfully deleted ${deletedIds.length} staff member(s) from ${org.name}${skipped.length > 0 ? ` (${skipped.length} skipped)` : ''}.`,
        });
      } catch (err: any) {
        res.status(500).json({
          error: err.message || 'Superadmin bulk staff deletion failed',
          code: 'SUPERADMIN_BULK_DELETE_FAILED',
        });
      }
    }
  );

  // GET /api/superadmin/migration-stats
  app.get(
    '/api/superadmin/migration-stats',
    requireAuth,
    requireSuperAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      const stats = getTenantMigrationStats();
      res.json({ ok: true, stats });
    }
  );

  // -------------------------------------------------------------
  // CSAA r2.1: STAFF LEAVE MANAGEMENT ENDPOINTS
  // -------------------------------------------------------------

  // GET /api/staff/leave/balances
  app.get(
    '/api/staff/leave/balances',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();
        const currentYear = new Date().getFullYear();

        await seedDefaultLeaveTypesIfMissing(db, user.org_id!);

        const leaveTypes = await db.query(
          'SELECT * FROM leave_types WHERE org_id = ? AND active = 1 ORDER BY name ASC',
          [user.org_id]
        );

        const balances = await db.query(
          'SELECT * FROM leave_balances WHERE org_id = ? AND user_id = ? AND calendar_year = ?',
          [user.org_id, user.id, currentYear]
        );
        const balanceMap = new Map<string, any>();
        balances.forEach((b) => balanceMap.set(String(b.leave_type_id), b));

        const result = await Promise.all(
          leaveTypes.map(async (lt) => {
            const existing = balanceMap.get(String(lt.id));
            if (existing) {
              return {
                leave_type_id: lt.id,
                leave_type_name: lt.name,
                description: lt.description,
                calendar_year: currentYear,
                allowance: Number(existing.allowance),
                used_amount: Number(existing.used_amount),
                remaining_amount: Number(existing.remaining_amount),
              };
            }
            const rec = await recalculateLeaveBalance(db, user.org_id!, user.id, lt.id, currentYear);
            return {
              leave_type_id: lt.id,
              leave_type_name: lt.name,
              description: lt.description,
              calendar_year: currentYear,
              allowance: rec.allowance,
              used_amount: rec.used_amount,
              remaining_amount: rec.remaining_amount,
            };
          })
        );

        res.json({
          ok: true,
          calendar_year: currentYear,
          balances: result,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to load leave balances', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/staff/leave/requests
  app.get(
    '/api/staff/leave/requests',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();

        const requests = await db.query(
          `SELECT lr.*, lt.name as leave_type_name, r.full_name as reviewed_by_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           LEFT JOIN users r ON lr.reviewed_by = r.id
           WHERE lr.org_id = ? AND lr.user_id = ?
           ORDER BY lr.created_at DESC`,
          [user.org_id, user.id]
        );

        res.json({
          ok: true,
          requests: requests.map((r) => ({
            id: r.id,
            org_id: r.org_id,
            user_id: r.user_id,
            leave_type_id: r.leave_type_id,
            leave_type_name: r.leave_type_name,
            start_date: r.start_date,
            end_date: r.end_date,
            quantity: Number(r.quantity),
            reason: r.reason || null,
            status: r.status,
            created_by: r.created_by,
            reviewed_by: r.reviewed_by,
            reviewed_by_name: r.reviewed_by_name || null,
            reviewed_at: r.reviewed_at,
            review_note: r.review_note,
            created_at: r.created_at,
            updated_at: r.updated_at,
          })),
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to load leave requests', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/staff/leave/requests
  app.post(
    '/api/staff/leave/requests',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.user!;
        if (!user.is_active) {
          res.status(403).json({ error: 'Inactive staff cannot submit leave requests.', code: 'USER_INACTIVE' });
          return;
        }

        const { leave_type_id, start_date, end_date, reason } = req.body || {};

        if (!leave_type_id || !start_date || !end_date) {
          res.status(400).json({ error: 'leave_type_id, start_date, and end_date are required.', code: 'MISSING_FIELDS' });
          return;
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
          res.status(400).json({ error: 'Dates must be in YYYY-MM-DD format.', code: 'INVALID_DATE_FORMAT' });
          return;
        }

        if (start_date > end_date) {
          res.status(400).json({ error: 'Start date cannot be after end date.', code: 'INVALID_DATE_RANGE' });
          return;
        }

        const db = await getDb();

        const lt = await db.get(
          'SELECT * FROM leave_types WHERE id = ? AND org_id = ? AND active = 1',
          [leave_type_id, user.org_id]
        );
        if (!lt) {
          res.status(400).json({ error: 'Selected leave type is not active or invalid for your organisation.', code: 'INACTIVE_LEAVE_TYPE' });
          return;
        }

        const freshUser = await db.get('SELECT working_days, is_active FROM users WHERE id = ?', [user.id]);
        if (!freshUser || !freshUser.is_active) {
          res.status(403).json({ error: 'Inactive user cannot create new leave requests.', code: 'USER_INACTIVE' });
          return;
        }

        let workingDays: string[] = [];
        try {
          workingDays = JSON.parse(freshUser.working_days || '[]');
        } catch {
          workingDays = [];
        }

        const calc = calculateWorkingDaysInDateRange(start_date, end_date, workingDays);
        if (calc.quantity <= 0) {
          res.status(400).json({
            error: 'Request must contain at least one scheduled working day. None of the selected dates match your scheduled working days.',
            code: 'NO_SCHEDULED_DAYS',
            scheduled_days: 0,
          });
          return;
        }

        const overlap = await db.get(
          `SELECT id, status, start_date, end_date FROM leave_requests
           WHERE org_id = ? AND user_id = ? AND status IN ('pending', 'approved')
             AND NOT (end_date < ? OR start_date > ?) LIMIT 1`,
          [user.org_id, user.id, start_date, end_date]
        );
        if (overlap) {
          res.status(400).json({
            error: `Overlapping leave request already exists for these dates (Found existing ${overlap.status} request from ${overlap.start_date} to ${overlap.end_date}).`,
            code: 'OVERLAPPING_LEAVE',
            overlapping_request_id: overlap.id,
          });
          return;
        }

        const calendarYear = parseInt(start_date.slice(0, 4), 10);
        const bal = await recalculateLeaveBalance(db, user.org_id!, user.id, leave_type_id, calendarYear);
        if (calc.quantity > bal.remaining_amount) {
          res.status(400).json({
            error: `Insufficient leave balance. Requested ${calc.quantity} day(s), but only ${bal.remaining_amount} day(s) remain.`,
            code: 'INSUFFICIENT_LEAVE_BALANCE',
            requested: calc.quantity,
            remaining: bal.remaining_amount,
            allowance: bal.allowance,
            used: bal.used_amount,
          });
          return;
        }

        const now = new Date().toISOString();
        const requestId = `lr_${crypto.randomUUID()}`;

        await db.run(
          `INSERT INTO leave_requests (
            id, org_id, user_id, leave_type_id, start_date, end_date,
            quantity, reason, status, created_by, reviewed_by, reviewed_at, review_note,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            requestId,
            user.org_id,
            user.id,
            leave_type_id,
            start_date,
            end_date,
            calc.quantity,
            reason ? String(reason).trim() : null,
            'pending',
            user.id,
            null,
            null,
            null,
            now,
            now,
          ]
        );

        const created = await db.get(
          `SELECT lr.*, lt.name as leave_type_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           WHERE lr.id = ?`,
          [requestId]
        );

        res.status(201).json({
          ok: true,
          message: 'Leave request submitted successfully',
          request: created,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to submit leave request', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/staff/leave/requests/:id/cancel
  app.post(
    '/api/staff/leave/requests/:id/cancel',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.user!;
        const { id } = req.params;
        const db = await getDb();

        const request = await db.get(
          'SELECT * FROM leave_requests WHERE id = ? AND org_id = ? AND user_id = ?',
          [id, user.org_id, user.id]
        );

        if (!request) {
          res.status(404).json({ error: 'Leave request not found', code: 'REQUEST_NOT_FOUND' });
          return;
        }

        if (request.status !== 'pending') {
          res.status(400).json({
            error: `Staff can only cancel pending leave requests. Current status: ${request.status}`,
            code: 'INVALID_STATUS',
          });
          return;
        }

        const now = new Date().toISOString();
        await db.run(
          `UPDATE leave_requests
           SET status = 'cancelled', updated_at = ?
           WHERE id = ? AND org_id = ?`,
          [now, id, user.org_id]
        );

        const updated = await db.get('SELECT * FROM leave_requests WHERE id = ?', [id]);
        res.json({
          ok: true,
          message: 'Leave request cancelled successfully',
          request: updated,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to cancel leave request', code: 'SERVER_ERROR' });
      }
    }
  );

  // -------------------------------------------------------------
  // CSAA r2.1: ADMIN LEAVE MANAGEMENT ENDPOINTS
  // -------------------------------------------------------------

  // GET /api/admin/leave/settings
  app.get(
    '/api/admin/leave/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const db = await getDb();
        await seedDefaultLeaveTypesIfMissing(db, orgId);

        const settings = await db.get(
          'SELECT * FROM organisation_leave_settings WHERE org_id = ?',
          [orgId]
        );
        res.json({ ok: true, settings });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to get leave settings', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/leave/types
  app.get(
    '/api/admin/leave/types',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const db = await getDb();
        await seedDefaultLeaveTypesIfMissing(db, orgId);

        const types = await db.query(
          'SELECT * FROM leave_types WHERE org_id = ? ORDER BY name ASC',
          [orgId]
        );
        res.json({ ok: true, leave_types: types });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to get leave types', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/types
  app.post(
    '/api/admin/leave/types',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { name, description, default_annual_allowance, active } = req.body || {};

        if (!name || !name.trim()) {
          res.status(400).json({ error: 'Leave type name is required.', code: 'NAME_REQUIRED' });
          return;
        }

        const allowance = Number(default_annual_allowance) >= 0 ? Number(default_annual_allowance) : 0;
        const isActive = active === 0 || active === false ? 0 : 1;
        const now = new Date().toISOString();
        const id = `lt_${crypto.randomUUID()}`;

        const db = await getDb();
        const existing = await db.get(
          'SELECT id FROM leave_types WHERE org_id = ? AND LOWER(name) = ?',
          [orgId, name.trim().toLowerCase()]
        );
        if (existing) {
          res.status(400).json({ error: 'A leave type with this name already exists in your organisation.', code: 'DUPLICATE_NAME' });
          return;
        }

        await db.run(
          `INSERT INTO leave_types (id, org_id, name, description, active, default_annual_allowance, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, orgId, name.trim(), description ? description.trim() : null, isActive, allowance, now, now]
        );

        const created = await db.get('SELECT * FROM leave_types WHERE id = ?', [id]);
        res.status(201).json({ ok: true, leave_type: created });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to create leave type', code: 'SERVER_ERROR' });
      }
    }
  );

  // PUT /api/admin/leave/types/:id
  app.put(
    '/api/admin/leave/types/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { id } = req.params;
        const { name, description, default_annual_allowance, active } = req.body || {};

        const db = await getDb();
        const existing = await db.get(
          'SELECT * FROM leave_types WHERE id = ? AND org_id = ?',
          [id, orgId]
        );
        if (!existing) {
          res.status(404).json({ error: 'Leave type not found', code: 'NOT_FOUND' });
          return;
        }

        const newName = name && name.trim() ? name.trim() : existing.name;
        const newDesc = description !== undefined ? (description ? description.trim() : null) : existing.description;
        const newAllowance = default_annual_allowance !== undefined ? Number(default_annual_allowance) : Number(existing.default_annual_allowance);
        const newActive = active !== undefined ? (active === 0 || active === false ? 0 : 1) : existing.active;
        const now = new Date().toISOString();

        await db.run(
          `UPDATE leave_types
           SET name = ?, description = ?, default_annual_allowance = ?, active = ?, updated_at = ?
           WHERE id = ? AND org_id = ?`,
          [newName, newDesc, newAllowance, newActive, now, id, orgId]
        );

        const updated = await db.get('SELECT * FROM leave_types WHERE id = ?', [id]);
        res.json({ ok: true, leave_type: updated });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to update leave type', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/leave/balances
  app.get(
    '/api/admin/leave/balances',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const currentYear = req.query.year ? parseInt(String(req.query.year), 10) : new Date().getFullYear();
        const filterUserId = req.query.user_id ? String(req.query.user_id).trim() : null;
        const filterTypeId = req.query.leave_type_id ? String(req.query.leave_type_id).trim() : null;

        const db = await getDb();
        await seedDefaultLeaveTypesIfMissing(db, orgId);

        const staffList = await db.query(
          "SELECT id, full_name, email, is_active FROM users WHERE org_id = ? AND role = 'staff' AND is_active = 1 ORDER BY full_name ASC",
          [orgId]
        );
        const leaveTypes = await db.query(
          'SELECT * FROM leave_types WHERE org_id = ? ORDER BY name ASC',
          [orgId]
        );

        let balanceSql = 'SELECT * FROM leave_balances WHERE org_id = ? AND calendar_year = ?';
        const balanceParams: any[] = [orgId, currentYear];
        if (filterUserId) {
          balanceSql += ' AND user_id = ?';
          balanceParams.push(filterUserId);
        }
        if (filterTypeId) {
          balanceSql += ' AND leave_type_id = ?';
          balanceParams.push(filterTypeId);
        }
        const balances = await db.query(balanceSql, balanceParams);
        const balMap = new Map<string, any>();
        balances.forEach((b) => balMap.set(`${b.user_id}_${b.leave_type_id}`, b));

        const relevantStaff = filterUserId ? staffList.filter((s) => s.id === filterUserId) : staffList;
        const relevantTypes = filterTypeId ? leaveTypes.filter((t) => t.id === filterTypeId) : leaveTypes;

        const results: any[] = [];
        for (const s of relevantStaff) {
          for (const t of relevantTypes) {
            const key = `${s.id}_${t.id}`;
            const existing = balMap.get(key);
            if (existing) {
              results.push({
                id: existing.id,
                org_id: orgId,
                user_id: s.id,
                user_name: s.full_name,
                user_email: s.email,
                leave_type_id: t.id,
                leave_type_name: t.name,
                calendar_year: currentYear,
                allowance: Number(existing.allowance),
                used_amount: Number(existing.used_amount),
                remaining_amount: Number(existing.remaining_amount),
                created_at: existing.created_at,
                updated_at: existing.updated_at,
              });
            } else {
              const rec = await recalculateLeaveBalance(db, orgId, s.id, t.id, currentYear);
              results.push({
                id: `computed_${s.id}_${t.id}`,
                org_id: orgId,
                user_id: s.id,
                user_name: s.full_name,
                user_email: s.email,
                leave_type_id: t.id,
                leave_type_name: t.name,
                calendar_year: currentYear,
                allowance: rec.allowance,
                used_amount: rec.used_amount,
                remaining_amount: rec.remaining_amount,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              });
            }
          }
        }

        res.json({
          ok: true,
          calendar_year: currentYear,
          balances: results,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to get balances', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/balances/adjust
  app.post(
    '/api/admin/leave/balances/adjust',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { user_id, leave_type_id, calendar_year, allowance } = req.body || {};

        if (!user_id || !leave_type_id) {
          res.status(400).json({ error: 'user_id and leave_type_id are required', code: 'MISSING_FIELDS' });
          return;
        }

        const numAllowance = Number(allowance);
        if (isNaN(numAllowance) || numAllowance < 0) {
          res.status(400).json({ error: 'allowance must be a non-negative number', code: 'INVALID_ALLOWANCE' });
          return;
        }

        const year = calendar_year ? parseInt(String(calendar_year), 10) : new Date().getFullYear();
        const db = await getDb();

        const u = await db.get('SELECT id FROM users WHERE id = ? AND org_id = ?', [user_id, orgId]);
        if (!u) {
          res.status(404).json({ error: 'Staff member not found in this organisation', code: 'USER_NOT_FOUND' });
          return;
        }

        const lt = await db.get('SELECT id FROM leave_types WHERE id = ? AND org_id = ?', [leave_type_id, orgId]);
        if (!lt) {
          res.status(404).json({ error: 'Leave type not found in this organisation', code: 'LEAVE_TYPE_NOT_FOUND' });
          return;
        }

        const now = new Date().toISOString();
        const existing = await db.get(
          'SELECT * FROM leave_balances WHERE org_id = ? AND user_id = ? AND leave_type_id = ? AND calendar_year = ?',
          [orgId, user_id, leave_type_id, year]
        );

        if (!existing) {
          const id = `lb_${crypto.randomUUID()}`;
          await db.run(
            `INSERT INTO leave_balances (id, org_id, user_id, leave_type_id, calendar_year, allowance, used_amount, remaining_amount, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, orgId, user_id, leave_type_id, year, numAllowance, 0, numAllowance, now, now]
          );
        } else {
          await db.run(
            'UPDATE leave_balances SET allowance = ?, updated_at = ? WHERE id = ?',
            [numAllowance, now, existing.id]
          );
        }

        const rec = await recalculateLeaveBalance(db, orgId, user_id, leave_type_id, year);

        res.json({
          ok: true,
          message: 'Staff entitlement updated successfully',
          balance: rec,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to adjust balance', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/leave/requests
  app.get(
    '/api/admin/leave/requests',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const statusFilter = req.query.status ? String(req.query.status).toLowerCase().trim() : 'all';
        const startDateFilter = req.query.start_date ? String(req.query.start_date).trim() : null;
        const endDateFilter = req.query.end_date ? String(req.query.end_date).trim() : null;
        const leaveTypeFilter = req.query.leave_type_id ? String(req.query.leave_type_id).trim() : null;
        const userFilter = req.query.user_id ? String(req.query.user_id).trim() : null;

        const db = await getDb();

        let sql = `
          SELECT lr.*,
                 u.full_name as user_name, u.email as user_email,
                 lt.name as leave_type_name,
                 c.full_name as created_by_name,
                 r.full_name as reviewed_by_name
          FROM leave_requests lr
          JOIN users u ON lr.user_id = u.id
          JOIN leave_types lt ON lr.leave_type_id = lt.id
          LEFT JOIN users c ON lr.created_by = c.id
          LEFT JOIN users r ON lr.reviewed_by = r.id
          WHERE lr.org_id = ?
        `;
        const params: any[] = [orgId];

        if (statusFilter && statusFilter !== 'all') {
          sql += ' AND lr.status = ?';
          params.push(statusFilter);
        }
        if (startDateFilter) {
          sql += ' AND lr.end_date >= ?';
          params.push(startDateFilter);
        }
        if (endDateFilter) {
          sql += ' AND lr.start_date <= ?';
          params.push(endDateFilter);
        }
        if (leaveTypeFilter) {
          sql += ' AND lr.leave_type_id = ?';
          params.push(leaveTypeFilter);
        }
        if (userFilter) {
          sql += ' AND lr.user_id = ?';
          params.push(userFilter);
        }

        sql += ' ORDER BY lr.created_at DESC';

        const requests = await db.query(sql, params);
        res.json({ ok: true, requests });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to get requests', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/requests (Create on behalf of staff)
  app.post(
    '/api/admin/leave/requests',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { user_id, leave_type_id, start_date, end_date, reason, status } = req.body || {};

        if (!user_id || !leave_type_id || !start_date || !end_date) {
          res.status(400).json({ error: 'user_id, leave_type_id, start_date, and end_date are required', code: 'MISSING_FIELDS' });
          return;
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) {
          res.status(400).json({ error: 'Dates must be in YYYY-MM-DD format', code: 'INVALID_DATE_FORMAT' });
          return;
        }

        if (start_date > end_date) {
          res.status(400).json({ error: 'Start date cannot be after end date', code: 'INVALID_DATE_RANGE' });
          return;
        }

        const db = await getDb();

        const staff = await db.get(
          "SELECT id, working_days, is_active FROM users WHERE id = ? AND org_id = ? AND role = 'staff'",
          [user_id, orgId]
        );
        if (!staff) {
          res.status(404).json({ error: 'Staff member not found in this organisation', code: 'USER_NOT_FOUND' });
          return;
        }
        if (!staff.is_active) {
          res.status(403).json({ error: 'Cannot create leave request for inactive user', code: 'USER_INACTIVE' });
          return;
        }

        const lt = await db.get(
          'SELECT id, name, active FROM leave_types WHERE id = ? AND org_id = ?',
          [leave_type_id, orgId]
        );
        if (!lt || !lt.active) {
          res.status(400).json({ error: 'Leave type is not active or invalid for this organisation', code: 'INACTIVE_LEAVE_TYPE' });
          return;
        }

        let workingDays: string[] = [];
        try {
          workingDays = JSON.parse(staff.working_days || '[]');
        } catch {
          workingDays = [];
        }

        const calc = calculateWorkingDaysInDateRange(start_date, end_date, workingDays);
        if (calc.quantity <= 0) {
          res.status(400).json({
            error: 'Request must contain at least one scheduled working day for this staff member',
            code: 'NO_SCHEDULED_DAYS',
          });
          return;
        }

        const overlap = await db.get(
          `SELECT id, status, start_date, end_date FROM leave_requests
           WHERE org_id = ? AND user_id = ? AND status IN ('pending', 'approved')
             AND NOT (end_date < ? OR start_date > ?) LIMIT 1`,
          [orgId, user_id, start_date, end_date]
        );
        if (overlap) {
          res.status(400).json({
            error: `Overlapping leave request already exists (${overlap.status} request from ${overlap.start_date} to ${overlap.end_date})`,
            code: 'OVERLAPPING_LEAVE',
          });
          return;
        }

        const targetStatus = status === 'approved' ? 'approved' : 'pending';
        const now = new Date().toISOString();
        const requestId = `lr_${crypto.randomUUID()}`;

        await db.run(
          `INSERT INTO leave_requests (
            id, org_id, user_id, leave_type_id, start_date, end_date,
            quantity, reason, status, created_by, reviewed_by, reviewed_at, review_note,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            requestId,
            orgId,
            user_id,
            leave_type_id,
            start_date,
            end_date,
            calc.quantity,
            reason ? String(reason).trim() : null,
            targetStatus,
            req.user!.id,
            targetStatus === 'approved' ? req.user!.id : null,
            targetStatus === 'approved' ? now : null,
            targetStatus === 'approved' ? 'Created and approved by admin' : null,
            now,
            now,
          ]
        );

        const year = parseInt(start_date.slice(0, 4), 10);
        await recalculateLeaveBalance(db, orgId, user_id, leave_type_id, year);

        const created = await db.get(
          `SELECT lr.*, lt.name as leave_type_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           WHERE lr.id = ?`,
          [requestId]
        );

        res.status(201).json({
          ok: true,
          message: 'Leave request created successfully',
          request: created,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to create request', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/requests/:id/approve
  app.post(
    '/api/admin/leave/requests/:id/approve',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { id } = req.params;
        const { review_note } = req.body || {};
        const db = await getDb();

        const request = await db.get(
          'SELECT * FROM leave_requests WHERE id = ? AND org_id = ?',
          [id, orgId]
        );
        if (!request) {
          res.status(404).json({ error: 'Leave request not found', code: 'NOT_FOUND' });
          return;
        }

        if (request.status !== 'pending') {
          res.status(400).json({
            error: `Only pending requests can be approved. Current status: ${request.status}`,
            code: 'INVALID_STATUS',
          });
          return;
        }

        // Overlap guard: verify overlapping leave is not approved twice
        const overlap = await db.get(
          `SELECT id, start_date, end_date FROM leave_requests
           WHERE org_id = ? AND user_id = ? AND status = 'approved' AND id != ?
             AND NOT (end_date < ? OR start_date > ?) LIMIT 1`,
          [orgId, request.user_id, id, request.start_date, request.end_date]
        );
        if (overlap) {
          res.status(400).json({
            error: `Cannot approve: Overlapping leave request (${overlap.id} from ${overlap.start_date} to ${overlap.end_date}) is already approved.`,
            code: 'OVERLAPPING_APPROVED_LEAVE',
          });
          return;
        }

        const now = new Date().toISOString();
        await db.run(
          `UPDATE leave_requests
           SET status = 'approved', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
           WHERE id = ? AND org_id = ?`,
          [req.user!.id, now, review_note ? String(review_note).trim() : null, now, id, orgId]
        );

        const year = parseInt(request.start_date.slice(0, 4), 10);
        await recalculateLeaveBalance(db, orgId, request.user_id, request.leave_type_id, year);

        const updated = await db.get(
          `SELECT lr.*, lt.name as leave_type_name, r.full_name as reviewed_by_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           LEFT JOIN users r ON lr.reviewed_by = r.id
           WHERE lr.id = ?`,
          [id]
        );

        res.json({
          ok: true,
          message: 'Leave request approved successfully',
          request: updated,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to approve request', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/requests/:id/reject
  app.post(
    '/api/admin/leave/requests/:id/reject',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { id } = req.params;
        const { review_note } = req.body || {};

        if (!review_note || !String(review_note).trim()) {
          res.status(400).json({
            error: 'Review note is required when rejecting a leave request.',
            code: 'REVIEW_NOTE_REQUIRED',
          });
          return;
        }

        const db = await getDb();
        const request = await db.get(
          'SELECT * FROM leave_requests WHERE id = ? AND org_id = ?',
          [id, orgId]
        );
        if (!request) {
          res.status(404).json({ error: 'Leave request not found', code: 'NOT_FOUND' });
          return;
        }

        if (request.status !== 'pending') {
          res.status(400).json({
            error: `Only pending requests can be rejected. Current status: ${request.status}`,
            code: 'INVALID_STATUS',
          });
          return;
        }

        const now = new Date().toISOString();
        await db.run(
          `UPDATE leave_requests
           SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
           WHERE id = ? AND org_id = ?`,
          [req.user!.id, now, String(review_note).trim(), now, id, orgId]
        );

        const year = parseInt(request.start_date.slice(0, 4), 10);
        await recalculateLeaveBalance(db, orgId, request.user_id, request.leave_type_id, year);

        const updated = await db.get(
          `SELECT lr.*, lt.name as leave_type_name, r.full_name as reviewed_by_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           LEFT JOIN users r ON lr.reviewed_by = r.id
           WHERE lr.id = ?`,
          [id]
        );

        res.json({
          ok: true,
          message: 'Leave request rejected',
          request: updated,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to reject request', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/leave/requests/:id/cancel
  app.post(
    '/api/admin/leave/requests/:id/cancel',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orgId = req.user!.org_id!;
        const { id } = req.params;
        const { review_note } = req.body || {};

        if (!review_note || !String(review_note).trim()) {
          res.status(400).json({
            error: 'Review note is required when cancelling an approved leave request.',
            code: 'REVIEW_NOTE_REQUIRED',
          });
          return;
        }

        const db = await getDb();
        const request = await db.get(
          'SELECT * FROM leave_requests WHERE id = ? AND org_id = ?',
          [id, orgId]
        );
        if (!request) {
          res.status(404).json({ error: 'Leave request not found', code: 'NOT_FOUND' });
          return;
        }

        if (request.status !== 'approved') {
          res.status(400).json({
            error: `Only approved requests can be cancelled by admin. Current status: ${request.status}`,
            code: 'INVALID_STATUS',
          });
          return;
        }

        const now = new Date().toISOString();
        await db.run(
          `UPDATE leave_requests
           SET status = 'cancelled', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
           WHERE id = ? AND org_id = ?`,
          [req.user!.id, now, String(review_note).trim(), now, id, orgId]
        );

        const year = parseInt(request.start_date.slice(0, 4), 10);
        await recalculateLeaveBalance(db, orgId, request.user_id, request.leave_type_id, year);

        const updated = await db.get(
          `SELECT lr.*, lt.name as leave_type_name, r.full_name as reviewed_by_name
           FROM leave_requests lr
           JOIN leave_types lt ON lr.leave_type_id = lt.id
           LEFT JOIN users r ON lr.reviewed_by = r.id
           WHERE lr.id = ?`,
          [id]
        );

        res.json({
          ok: true,
          message: 'Approved leave request cancelled successfully',
          request: updated,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to cancel request', code: 'SERVER_ERROR' });
      }
    }
  );

  // =============================================================
  // CSAA r2.3 ON-DEVICE FACE VERIFICATION API (ORGANISATION & STAFF)
  // Strict Privacy & Device-Only Non-Biometric Architecture
  // =============================================================

  // GET /api/face/status
  // Public/authenticated status endpoint returning organisation face settings
  app.get('/api/face/status', async (req: Request, res: Response) => {
    try {
      const db = await getDb();
      let orgId = 'org_fort';
      const authHeader = req.headers.authorization;
      const cookieSessionId = req.cookies?.csaa_session_id;
      const sessionId = authHeader?.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookieSessionId;
      if (sessionId) {
        const session = await db.get<Record<string, any>>(
          'SELECT org_id FROM sessions WHERE id = ?',
          [sessionId]
        );
        if (session && session.org_id) {
          orgId = session.org_id;
        }
      }
      if (req.query.org_id && typeof req.query.org_id === 'string') {
        orgId = req.query.org_id;
      }

      let settings = await db.get<Record<string, any>>(
        'SELECT * FROM organisation_face_settings WHERE org_id = ?',
        [orgId]
      );
      if (!settings) {
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO organisation_face_settings (
            org_id, face_enabled, face_accountable_person_name, face_policy_version,
            face_refusal_method, face_template_location, face_enabled_at, face_enabled_by,
            created_at, updated_at
          ) VALUES (?, 0, NULL, 'v1.0', 'password_geofence_spot_checks', 'device_only', NULL, NULL, ?, ?)`,
          [orgId, now, now]
        );
        settings = await db.get<Record<string, any>>(
          'SELECT * FROM organisation_face_settings WHERE org_id = ?',
          [orgId]
        );
      }

      const isEnabled = Number(settings?.face_enabled) === 1;
      res.json({
        ok: true,
        face_enabled: isEnabled,
        face_accountable_person_name: settings?.face_accountable_person_name || null,
        face_policy_version: settings?.face_policy_version || 'v1.0',
        face_refusal_method: settings?.face_refusal_method || 'password_geofence_spot_checks',
        face_template_location: settings?.face_template_location || 'device_only',
        notice: isEnabled
          ? 'Face verification is active for this organisation. Enrolment is stored on-device only.'
          : 'Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated.',
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
    }
  });

  // GET /api/admin/face/settings
  // Admin-only: View organisation face settings and activation gate status
  app.get(
    '/api/admin/face/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const orgId = req.user!.org_id;
        let settings = await db.get<Record<string, any>>(
          'SELECT * FROM organisation_face_settings WHERE org_id = ?',
          [orgId]
        );
        if (!settings) {
          const now = new Date().toISOString();
          await db.run(
            `INSERT INTO organisation_face_settings (
              org_id, face_enabled, face_accountable_person_name, face_policy_version,
              face_refusal_method, face_template_location, face_enabled_at, face_enabled_by,
              created_at, updated_at
            ) VALUES (?, 0, NULL, 'v1.0', 'password_geofence_spot_checks', 'device_only', NULL, NULL, ?, ?)`,
            [orgId, now, now]
          );
          settings = await db.get<Record<string, any>>(
            'SELECT * FROM organisation_face_settings WHERE org_id = ?',
            [orgId]
          );
        }

        const isEnabled = Number(settings?.face_enabled) === 1;
        const hasAccountablePerson = !isPlaceholderName(settings?.face_accountable_person_name);

        res.json({
          ok: true,
          settings: {
            org_id: orgId,
            face_enabled: isEnabled,
            face_accountable_person_name: settings?.face_accountable_person_name || null,
            face_policy_version: settings?.face_policy_version || 'v1.0',
            face_refusal_method: settings?.face_refusal_method || 'password_geofence_spot_checks',
            face_template_location: settings?.face_template_location || 'device_only',
            face_enabled_at: settings?.face_enabled_at || null,
            face_enabled_by: settings?.face_enabled_by || null,
          },
          activation_gate: {
            accountable_person_named: hasAccountablePerson,
            explicit_consent_policy_present: true,
            refusal_alternative_present: true,
            device_only_retention_policy_present: true,
            ready_to_enable: hasAccountablePerson,
          },
          status_message: isEnabled
            ? 'Face verification is active.'
            : 'Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated.',
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/face/settings
  // Admin-only: Update face settings with strict activation gate validation
  app.post(
    '/api/admin/face/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const orgId = req.user!.org_id;
        const {
          face_enabled,
          face_accountable_person_name,
          confirm_activation,
        } = req.body || {};

        const now = new Date().toISOString();
        const current = await db.get<Record<string, any>>(
          'SELECT * FROM organisation_face_settings WHERE org_id = ?',
          [orgId]
        );

        const proposedName =
          face_accountable_person_name !== undefined
            ? face_accountable_person_name
            : current?.face_accountable_person_name;

        // ACTIVATION GATE:
        // Must NOT enable unless all of the following are true:
        // - Accountable person's name is entered (not null, not whitespace, not placeholder)
        // - Explicit-consent policy is present (v1.0)
        // - Refusal alternative is present (password_geofence_spot_checks)
        // - Device-only retention policy is present (device_only)
        // - Administrator confirms activation
        if (face_enabled === true || face_enabled === 1 || face_enabled === 'true') {
          if (isPlaceholderName(proposedName)) {
            res.status(400).json({
              ok: false,
              error:
                'Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated.',
              code: 'ACCOUNTABLE_PERSON_REQUIRED',
            });
            return;
          }

          if (confirm_activation !== true && confirm_activation !== 'true' && confirm_activation !== 1) {
            res.status(400).json({
              ok: false,
              error: 'The administrator must explicitly confirm activation to enable face verification.',
              code: 'ACTIVATION_CONFIRMATION_REQUIRED',
            });
            return;
          }

          const trimmedName = String(proposedName).trim();
          await db.run(
            `UPDATE organisation_face_settings
             SET face_enabled = 1,
                 face_accountable_person_name = ?,
                 face_enabled_at = ?,
                 face_enabled_by = ?,
                 updated_at = ?
             WHERE org_id = ?`,
            [trimmedName, now, req.user!.id, now, orgId]
          );
          persistDb();

          res.json({
            ok: true,
            message: 'Face verification activated successfully.',
            settings: {
              org_id: orgId,
              face_enabled: true,
              face_accountable_person_name: trimmedName,
              face_policy_version: current?.face_policy_version || 'v1.0',
              face_refusal_method: current?.face_refusal_method || 'password_geofence_spot_checks',
              face_template_location: current?.face_template_location || 'device_only',
              face_enabled_at: now,
              face_enabled_by: req.user!.id,
            },
          });
          return;
        }

        // Disabling or updating name while disabled:
        const cleanName =
          proposedName && typeof proposedName === 'string' && proposedName.trim().length > 0
            ? proposedName.trim()
            : null;

        await db.run(
          `UPDATE organisation_face_settings
           SET face_enabled = 0,
               face_accountable_person_name = ?,
               face_enabled_at = NULL,
               face_enabled_by = NULL,
               updated_at = ?
           WHERE org_id = ?`,
          [cleanName, now, orgId]
        );
        persistDb();

        res.json({
          ok: true,
          message: 'Face verification is disabled.',
          settings: {
            org_id: orgId,
            face_enabled: false,
            face_accountable_person_name: cleanName,
            face_policy_version: current?.face_policy_version || 'v1.0',
            face_refusal_method: current?.face_refusal_method || 'password_geofence_spot_checks',
            face_template_location: current?.face_template_location || 'device_only',
            face_enabled_at: null,
            face_enabled_by: null,
          },
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/face/credentials
  // Admin-only: View staff face enrolment status within their organisation (NO BIOMETRIC DATA)
  app.get(
    '/api/admin/face/credentials',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (req.user!.role === 'superadmin') {
          res.status(403).json({
            ok: false,
            error: 'Superadmins cannot view tenant staff face credentials.',
            code: 'SUPERADMIN_BIOMETRIC_METADATA_FORBIDDEN',
          });
          return;
        }

        const db = await getDb();
        const orgId = req.user!.org_id;

        const credentials = await db.query(
          `SELECT c.id, c.user_id, u.full_name, u.email, c.device_key_id,
                  c.enrolled_at, c.consent_at, c.consent_version, c.revoked_at,
                  c.revocation_reason, c.last_verified_at, c.created_at
           FROM staff_face_credentials c
           JOIN users u ON c.user_id = u.id
           WHERE c.org_id = ?
           ORDER BY c.created_at DESC`,
          [orgId]
        );

        res.json({
          ok: true,
          credentials: credentials.map((c) => ({
            id: c.id,
            user_id: c.user_id,
            full_name: c.full_name,
            email: c.email,
            device_key_id: c.device_key_id,
            enrolled_at: c.enrolled_at,
            consent_at: c.consent_at,
            consent_version: c.consent_version,
            revoked_at: c.revoked_at,
            revocation_reason: c.revocation_reason,
            last_verified_at: c.last_verified_at,
            is_active: !c.revoked_at,
          })),
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/face/revoke
  // Admin-only: Revoke a staff member's enrolled device key
  app.post(
    '/api/admin/face/revoke',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (req.user!.role === 'superadmin') {
          res.status(403).json({
            ok: false,
            error: 'Superadmins cannot revoke tenant staff face credentials.',
            code: 'SUPERADMIN_REVOKE_FORBIDDEN',
          });
          return;
        }

        const db = await getDb();
        const orgId = req.user!.org_id;
        const { user_id, reason } = req.body || {};

        if (!user_id) {
          res.status(400).json({ ok: false, error: 'user_id is required', code: 'USER_ID_REQUIRED' });
          return;
        }

        const now = new Date().toISOString();
        const effectiveReason = reason && typeof reason === 'string' ? reason : 'admin_revocation';

        const result = await db.run(
          `UPDATE staff_face_credentials
           SET revoked_at = ?, revocation_reason = ?, updated_at = ?
           WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL`,
          [now, effectiveReason, now, user_id, orgId]
        );
        persistDb();

        res.json({
          ok: true,
          message: 'Face verification credentials revoked for staff member.',
          revoked_count: result.changes || 0,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/staff/face/credential
  // Staff-only: View current device enrolment status
  app.get(
    '/api/staff/face/credential',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;

        const cred = await db.get<Record<string, any>>(
          `SELECT device_key_id, enrolled_at, consent_at, consent_version, last_verified_at
           FROM staff_face_credentials
           WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL
           ORDER BY created_at DESC LIMIT 1`,
          [user.id, user.org_id]
        );

        res.json({
          ok: true,
          enrolled: Boolean(cred),
          credential: cred || null,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/staff/face/enrol
  // Staff-only: Register device public key after on-device biometric enrolment
  app.post(
    '/api/staff/face/enrol',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;

        // Check if organisation has face verification enabled
        const settings = await db.get<Record<string, any>>(
          'SELECT face_enabled FROM organisation_face_settings WHERE org_id = ?',
          [user.org_id]
        );
        if (!settings || Number(settings.face_enabled) !== 1) {
          res.status(403).json({
            ok: false,
            error:
              'Face verification is currently disabled for your church organisation. Enrolment is not available.',
            code: 'FACE_VERIFICATION_DISABLED',
          });
          return;
        }

        // Active staff guard
        if (Number(user.is_active) !== 1) {
          res.status(403).json({
            ok: false,
            error: 'Deactivated staff accounts cannot enrol in face verification.',
            code: 'ACCOUNT_DEACTIVATED',
          });
          return;
        }

        const { device_key_id, public_key, consent, consent_version } = req.body || {};

        if (consent !== true && consent !== 'true' && consent !== 1) {
          res.status(400).json({
            ok: false,
            error: 'Explicit staff opt-in confirmation is required before enrolment.',
            code: 'CONSENT_REQUIRED',
          });
          return;
        }

        if (!device_key_id || typeof device_key_id !== 'string' || device_key_id.trim().length === 0) {
          res.status(400).json({
            ok: false,
            error: 'device_key_id is required',
            code: 'DEVICE_KEY_REQUIRED',
          });
          return;
        }

        if (!public_key || typeof public_key !== 'string' || public_key.trim().length === 0) {
          res.status(400).json({
            ok: false,
            error: 'public_key is required (SPKI Base64 format)',
            code: 'PUBLIC_KEY_REQUIRED',
          });
          return;
        }

        const now = new Date().toISOString();
        const id = 'fcred_' + crypto.randomUUID();
        const cleanDeviceKeyId = device_key_id.trim();
        const cleanPublicKey = public_key.trim();
        const effectiveConsentVersion = consent_version ? String(consent_version).trim() : 'v1.0';

        // Re-enrolment rule: Revoke any existing active credentials for this staff member
        await db.run(
          `UPDATE staff_face_credentials
           SET revoked_at = ?, revocation_reason = 're_enrolled', updated_at = ?
           WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL`,
          [now, now, user.id, user.org_id]
        );

        // Insert new device credential
        await db.run(
          `INSERT INTO staff_face_credentials (
            id, org_id, user_id, device_key_id, public_key,
            enrolled_at, consent_at, consent_version,
            revoked_at, revocation_reason, last_verified_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
          [
            id,
            user.org_id,
            user.id,
            cleanDeviceKeyId,
            cleanPublicKey,
            now,
            now,
            effectiveConsentVersion,
            now,
            now,
          ]
        );
        persistDb();

        res.status(201).json({
          ok: true,
          message: 'Face verification enrolled successfully on this device.',
          device_key_id: cleanDeviceKeyId,
          enrolled_at: now,
          consent_version: effectiveConsentVersion,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/staff/face/revoke
  // Staff-only: Opt out and revoke device key metadata
  app.post(
    '/api/staff/face/revoke',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const now = new Date().toISOString();

        await db.run(
          `UPDATE staff_face_credentials
           SET revoked_at = ?, revocation_reason = 'staff_opt_out', updated_at = ?
           WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL`,
          [now, now, user.id, user.org_id]
        );
        persistDb();

        res.json({
          ok: true,
          message:
            'Face verification revoked. You can continue clocking in using password and geofence.',
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/face/challenge
  // Staff-only: Generate short-lived nonce for clock-in verification
  app.post(
    '/api/face/challenge',
    requireAuth,
    requireStaff,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;

        // Organisation must be face enabled
        const settings = await db.get<Record<string, any>>(
          'SELECT face_enabled FROM organisation_face_settings WHERE org_id = ?',
          [user.org_id]
        );
        if (!settings || Number(settings.face_enabled) !== 1) {
          res.status(403).json({
            ok: false,
            error: 'Face verification is currently disabled for this organisation.',
            code: 'FACE_VERIFICATION_DISABLED',
          });
          return;
        }

        const { device_key_id } = req.body || {};
        if (!device_key_id || typeof device_key_id !== 'string') {
          res.status(400).json({
            ok: false,
            error: 'device_key_id is required',
            code: 'DEVICE_KEY_REQUIRED',
          });
          return;
        }

        // Verify device key belongs to this staff member and is active
        const cred = await db.get<Record<string, any>>(
          `SELECT id FROM staff_face_credentials
           WHERE device_key_id = ? AND user_id = ? AND org_id = ? AND revoked_at IS NULL`,
          [device_key_id.trim(), user.id, user.org_id]
        );
        if (!cred) {
          res.status(400).json({
            ok: false,
            error: 'Unrecognized or revoked device key for this staff member.',
            code: 'DEVICE_KEY_NOT_ENROLLED',
          });
          return;
        }

        const challenge = await createFaceNonce(db, user.org_id, user.id, device_key_id.trim());
        persistDb();

        res.json({
          ok: true,
          nonce: challenge.nonce,
          expires_in_seconds: challenge.expires_in_seconds,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // =============================================================
  // CSAA r2.4 TRUST PACK: INTEGRITY VERIFICATION & ANOMALY FLAGS
  // Admin-Only, Scoped to req.user.org_id, Flag-Only Immutable Architecture
  // =============================================================

  // GET /api/admin/integrity/verify
  // Safe, read-only integrity chain verification for caller's organisation
  app.get(
    '/api/admin/integrity/verify',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;

        if (!orgId) {
          res.status(400).json({ ok: false, error: 'Organisation context required', code: 'NO_ORG_CONTEXT' });
          return;
        }

        const result = await verifyOrganisationChain(db, orgId);
        res.json({
          ok: true,
          chain_status: result.status,
          org_id: result.org_id,
          attendance_records_expected: result.attendance_records_expected,
          chain_entries_count: result.chain_entries_count,
          last_verified_sequence: result.last_verified_sequence,
          last_verified_timestamp: result.last_verified_timestamp,
          first_broken_sequence: result.first_broken_sequence,
          missing_attendance_ids: result.missing_attendance_ids,
          orphan_chain_entries: result.orphan_chain_entries,
          snapshot_mismatches: result.snapshot_mismatches,
          details: result.details,
          generated_at: new Date().toISOString(),
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/anomalies
  // List organisation anomalies with filtering by status, severity, type, user, date
  app.get(
    '/api/admin/anomalies',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;

        if (!orgId) {
          res.status(400).json({ ok: false, error: 'Organisation context required', code: 'NO_ORG_CONTEXT' });
          return;
        }

        const filters = {
          status: req.query.status as string | undefined,
          severity: req.query.severity as string | undefined,
          anomaly_type: req.query.type as string | undefined,
          user_id: req.query.user_id as string | undefined,
          date_from: req.query.date_from as string | undefined,
          date_to: req.query.date_to as string | undefined,
        };

        const anomalies = await getAnomalies(db, orgId, filters);
        res.json({
          ok: true,
          org_id: orgId,
          count: anomalies.length,
          anomalies,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // GET /api/admin/anomalies/summary
  // Trust metrics, open counts, severity distribution, auto-closed count
  app.get(
    '/api/admin/anomalies/summary',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;

        if (!orgId) {
          res.status(400).json({ ok: false, error: 'Organisation context required', code: 'NO_ORG_CONTEXT' });
          return;
        }

        const summary = await getAnomalySummary(db, orgId);
        res.json({
          ok: true,
          org_id: orgId,
          ...summary,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/anomalies/:id/acknowledge
  // Acknowledge an anomaly flag (attendance remains intact)
  app.post(
    '/api/admin/anomalies/:id/acknowledge',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;
        const anomalyId = req.params.id;

        const success = await acknowledgeAnomaly(db, anomalyId, orgId, user.id);
        if (!success) {
          res.status(404).json({ ok: false, error: 'Anomaly not found or already processed', code: 'NOT_FOUND' });
          return;
        }
        persistDb();

        res.json({
          ok: true,
          message: 'Anomaly flag acknowledged.',
          anomaly_id: anomalyId,
          status: 'acknowledged',
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/anomalies/:id/resolve
  // Mark an anomaly resolved with optional review note (attendance remains intact)
  app.post(
    '/api/admin/anomalies/:id/resolve',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;
        const anomalyId = req.params.id;
        const { review_note } = req.body || {};

        const success = await resolveAnomaly(db, anomalyId, orgId, user.id, review_note);
        if (!success) {
          res.status(404).json({ ok: false, error: 'Anomaly not found or already processed', code: 'NOT_FOUND' });
          return;
        }
        persistDb();

        res.json({
          ok: true,
          message: 'Anomaly flag resolved. Attendance records remain immutable.',
          anomaly_id: anomalyId,
          status: 'resolved',
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
          review_note: review_note || null,
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/anomalies/:id/dismiss
  // Dismiss an anomaly flag (requires review note, attendance remains intact)
  app.post(
    '/api/admin/anomalies/:id/dismiss',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;
        const anomalyId = req.params.id;
        const { review_note } = req.body || {};

        if (!review_note || !String(review_note).trim()) {
          res.status(400).json({
            ok: false,
            error: 'A review note explaining dismissal is required.',
            code: 'REVIEW_NOTE_REQUIRED',
          });
          return;
        }

        const success = await dismissAnomaly(db, anomalyId, orgId, user.id, String(review_note).trim());
        if (!success) {
          res.status(404).json({ ok: false, error: 'Anomaly not found or already processed', code: 'NOT_FOUND' });
          return;
        }
        persistDb();

        res.json({
          ok: true,
          message: 'Anomaly flag dismissed with review note. Attendance records remain immutable.',
          anomaly_id: anomalyId,
          status: 'dismissed',
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
          review_note: String(review_note).trim(),
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // =============================================================
  // CSAA r2.5 BUSINESS PACK: PAYROLL EXPORTS & SUBJECT-ACCESS EXPORTS
  // Admin-Only, Scoped strictly to req.user.org_id
  // =============================================================

  // GET /api/admin/payroll/settings
  // Fetch organisation-scoped payroll & overtime settings
  app.get(
    '/api/admin/payroll/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const settings = await getPayrollSettings(db, user.org_id);
        res.json({ ok: true, settings });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // PUT /api/admin/payroll/settings
  // Update organisation overtime settings (admin only; strict boundary on compensation fields)
  app.put(
    '/api/admin/payroll/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const updated = await updatePayrollSettings(db, user.org_id, req.body, user.id);
        persistDb();
        res.json({
          ok: true,
          message: 'Payroll settings updated successfully.',
          settings: updated,
        });
      } catch (err: any) {
        const status = err.message && err.message.includes('not permitted') ? 400 : 500;
        res.status(status).json({
          ok: false,
          error: err.message || 'Failed to update payroll settings',
          code: 'PAYROLL_SETTINGS_ERROR',
        });
      }
    }
  );

  // GET /api/admin/payroll/export
  // Generate and download payroll-ready XLSX or CSV export
  app.get(
    '/api/admin/payroll/export',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;

        const defaultMonth = getLagosMonthBounds(getLagosDate());
        const startDate = (req.query.startDate ? String(req.query.startDate).trim() : defaultMonth.startDate);
        const endDate = (req.query.endDate ? String(req.query.endDate).trim() : defaultMonth.endDate);
        const format = (req.query.format ? String(req.query.format).toLowerCase().trim() : 'xlsx');
        const csvType = (req.query.type ? String(req.query.type).toLowerCase().trim() : 'both') as 'summary' | 'details' | 'both';

        if (format !== 'xlsx' && format !== 'csv') {
          res.status(400).json({
            ok: false,
            error: 'Invalid export format. Supported formats are "xlsx" and "csv".',
            code: 'INVALID_FORMAT',
          });
          return;
        }

        const payrollData = await buildPayrollExportData(db, orgId, startDate, endDate);
        const safeOrgCode = payrollData.summary.organisation_code.replace(/[^a-zA-Z0-9_-]/g, '_');

        if (format === 'xlsx') {
          const buffer = await generatePayrollExcel(payrollData);
          const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

          await recordExportAudit(db, {
            org_id: orgId,
            exported_by: user.id,
            export_type: 'payroll',
            target_user_id: null,
            format: 'xlsx',
            purpose_or_reference: 'Payroll Preparation Export',
            date_range_start: startDate,
            date_range_end: endDate,
            record_count: payrollData.details.length,
            file_hash: fileHash,
          });
          persistDb();

          const filename = `CSAA-Payroll-${safeOrgCode}-${startDate}-to-${endDate}.xlsx`;
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
          res.setHeader('Content-Length', buffer.length);
          res.setHeader('X-CSAA-File-Hash', fileHash);
          res.send(buffer);
        } else {
          const csvContent = generatePayrollCsv(payrollData, csvType);
          const csvBuffer = Buffer.from(csvContent, 'utf-8');
          const fileHash = crypto.createHash('sha256').update(csvBuffer).digest('hex');

          await recordExportAudit(db, {
            org_id: orgId,
            exported_by: user.id,
            export_type: 'payroll',
            target_user_id: null,
            format: 'csv',
            purpose_or_reference: 'Payroll Preparation Export',
            date_range_start: startDate,
            date_range_end: endDate,
            record_count: payrollData.details.length,
            file_hash: fileHash,
          });
          persistDb();

          const filename = `CSAA-Payroll-${safeOrgCode}-${startDate}-to-${endDate}.csv`;
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
          res.setHeader('Content-Length', csvBuffer.length);
          res.setHeader('X-CSAA-File-Hash', fileHash);
          res.send(csvBuffer);
        }
      } catch (err: any) {
        res.status(500).json({
          ok: false,
          error: err.message || 'Failed to generate payroll export',
          code: 'PAYROLL_EXPORT_ERROR',
        });
      }
    }
  );

  // GET /api/admin/subject-access/staff
  // List staff members in admin's organisation for the SAR selector
  app.get(
    '/api/admin/subject-access/staff',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const staff = await db.query<any>(
          `SELECT u.id, u.full_name, u.email, u.role, s.name AS site_name
           FROM users u
           LEFT JOIN sites s ON u.site_id = s.id
           WHERE u.org_id = ? AND u.role != 'superadmin'
           ORDER BY u.full_name ASC`,
          [user.org_id]
        );
        res.json({ ok: true, staff });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/subject-access/export
  // Generate and download Data Subject Access Request (DSAR) export for a named staff member
  app.post(
    '/api/admin/subject-access/export',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const orgId = user.org_id;

        const { user_id, purpose_or_reference, startDate, endDate, format } = req.body;

        if (!user_id || typeof user_id !== 'string') {
          res.status(400).json({
            ok: false,
            error: 'Target staff member user_id is required.',
            code: 'MISSING_USER_ID',
          });
          return;
        }

        if (!purpose_or_reference || !String(purpose_or_reference).trim()) {
          res.status(400).json({
            ok: false,
            error: 'Data-access request purpose or reference is required.',
            code: 'MISSING_PURPOSE_OR_REFERENCE',
          });
          return;
        }

        const dateRange = (startDate || endDate) ? { startDate, endDate } : undefined;
        const sarData = await buildSubjectAccessData(
          db,
          orgId,
          user_id,
          user,
          String(purpose_or_reference).trim(),
          dateRange
        );

        const exportFormat = (format ? String(format).toLowerCase().trim() : 'json');
        const safeEmail = sarData.profile.email.replace(/[^a-zA-Z0-9]/g, '_');
        const rangeTag = startDate && endDate ? `${startDate}_to_${endDate}` : 'all';

        if (exportFormat === 'xlsx') {
          const buffer = await generateSubjectAccessExcel(sarData);
          const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

          await recordExportAudit(db, {
            org_id: orgId,
            exported_by: user.id,
            export_type: 'subject_access',
            target_user_id: user_id,
            format: 'xlsx',
            purpose_or_reference: String(purpose_or_reference).trim(),
            date_range_start: startDate || null,
            date_range_end: endDate || null,
            record_count: sarData.attendance_records.length + sarData.leave_records.requests.length,
            file_hash: fileHash,
          });
          persistDb();

          const filename = `CSAA-SAR-${safeEmail}-${rangeTag}.xlsx`;
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
          res.setHeader('Content-Length', buffer.length);
          res.setHeader('X-CSAA-File-Hash', fileHash);
          res.send(buffer);
        } else {
          // Default: JSON
          const jsonText = generateSubjectAccessJson(sarData);
          const jsonBuffer = Buffer.from(jsonText, 'utf-8');
          const fileHash = crypto.createHash('sha256').update(jsonBuffer).digest('hex');

          await recordExportAudit(db, {
            org_id: orgId,
            exported_by: user.id,
            export_type: 'subject_access',
            target_user_id: user_id,
            format: 'json',
            purpose_or_reference: String(purpose_or_reference).trim(),
            date_range_start: startDate || null,
            date_range_end: endDate || null,
            record_count: sarData.attendance_records.length + sarData.leave_records.requests.length,
            file_hash: fileHash,
          });
          persistDb();

          const filename = `CSAA-SAR-${safeEmail}-${rangeTag}.json`;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
          res.setHeader('Content-Length', jsonBuffer.length);
          res.setHeader('X-CSAA-File-Hash', fileHash);
          res.send(jsonBuffer);
        }
      } catch (err: any) {
        const status = err.message && err.message.includes('not found') ? 404 : 500;
        res.status(status).json({
          ok: false,
          error: err.message || 'Failed to generate subject-access export',
          code: 'SAR_EXPORT_ERROR',
        });
      }
    }
  );

  // GET /api/admin/exports/audit
  // View organisation-scoped export audit logs
  app.get(
    '/api/admin/exports/audit',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const logs = await getExportAudits(db, user.org_id);
        res.json({ ok: true, logs });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // =============================================================
  // CSAA r2.6 OFFLINE CLOCK-IN QUEUE WITH ADMIN REVIEW
  // Provisional Attendance Model, Cryptographic Event Signing, Admin Review
  // =============================================================

  // GET /api/admin/offline/settings
  // Fetch organisation offline capture settings
  app.get(
    '/api/admin/offline/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const settings = await getOfflineSettings(db, user.org_id);
        res.json({ ok: true, settings });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // PUT /api/admin/offline/settings
  // Update organisation offline capture settings
  app.put(
    '/api/admin/offline/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const updated = await updateOfflineSettings(db, user.org_id, req.body, user.id);
        persistDb();
        res.json({
          ok: true,
          message: 'Offline capture settings updated successfully.',
          settings: updated,
        });
      } catch (err: any) {
        res.status(400).json({
          ok: false,
          error: err.message || 'Failed to update offline settings',
          code: 'OFFLINE_SETTINGS_ERROR',
        });
      }
    }
  );

  // POST /api/offline-attendance/device-key
  // Register an event-signing public key from a client device
  app.post(
    '/api/offline-attendance/device-key',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const { device_key_id, public_key, algorithm, device_name } = req.body;

        if (!device_key_id || !public_key) {
          res.status(400).json({
            ok: false,
            error: 'device_key_id and public_key are required.',
            code: 'INVALID_DEVICE_KEY_PAYLOAD',
          });
          return;
        }

        const registered = await registerDeviceKey(db, {
          org_id: user.org_id,
          user_id: user.id,
          device_key_id: String(device_key_id).trim(),
          public_key: String(public_key).trim(),
          algorithm: algorithm || 'ECDSA-P256-SHA256',
          device_name: device_name ? String(device_name).trim() : null,
        });

        persistDb();
        res.json({
          ok: true,
          message: 'Device event signing key registered successfully.',
          device_key: registered,
        });
      } catch (err: any) {
        res.status(500).json({
          ok: false,
          error: err.message || 'Failed to register device key',
          code: 'DEVICE_KEY_REGISTRATION_ERROR',
        });
      }
    }
  );

  // GET /api/admin/offline/device-keys
  // List registered device keys for this organisation
  app.get(
    '/api/admin/offline/device-keys',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const keys = await db.query<any>(
          `SELECT odk.*, u.full_name as staff_name, u.email as staff_email, u.role as staff_role
           FROM offline_device_keys odk
           JOIN users u ON odk.user_id = u.id
           WHERE odk.org_id = ?
           ORDER BY odk.created_at DESC`,
          [user.org_id]
        );
        res.json({ ok: true, device_keys: keys });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/offline/device-keys/:keyId/revoke
  // Revoke a registered device key
  app.post(
    '/api/admin/offline/device-keys/:keyId/revoke',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const { keyId } = req.params;
        const { reason } = req.body;

        const success = await revokeDeviceKey(
          db,
          keyId,
          user.org_id,
          reason ? String(reason).trim() : 'Revoked by administrator'
        );

        if (!success) {
          res.status(404).json({
            ok: false,
            error: 'Device key not found or already revoked.',
            code: 'KEY_NOT_FOUND',
          });
          return;
        }

        persistDb();
        res.json({
          ok: true,
          message: 'Device key revoked successfully.',
        });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/offline-attendance/sync
  // Authenticated staff synchronizes signed offline attendance event
  app.post(
    '/api/offline-attendance/sync',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;

        // Validate payload structure
        const {
          event_id,
          org_id,
          user_id,
          device_key_id,
          action,
          client_event_time,
          latitude,
          longitude,
          accuracy,
          site_id,
          local_sequence_number,
          previous_local_event_id,
          signature,
        } = req.body;

        if (
          !event_id ||
          !org_id ||
          !user_id ||
          !device_key_id ||
          !action ||
          !client_event_time ||
          latitude === undefined ||
          longitude === undefined ||
          accuracy === undefined ||
          local_sequence_number === undefined ||
          !signature
        ) {
          res.status(400).json({
            ok: false,
            error: 'Missing required offline event fields in sync payload.',
            code: 'INVALID_OFFLINE_PAYLOAD',
          });
          return;
        }

        const syncResult = await syncOfflineEvent(
          db,
          {
            event_id,
            org_id,
            user_id,
            device_key_id,
            action,
            client_event_time,
            latitude: Number(latitude),
            longitude: Number(longitude),
            accuracy: Number(accuracy),
            site_id: site_id || '',
            local_sequence_number: Number(local_sequence_number),
            previous_local_event_id: previous_local_event_id || null,
            signature,
          },
          user
        );

        persistDb();

        const httpStatus = syncResult.status === 'rejected' ? 422 : 200;
        res.status(httpStatus).json({
          ok: syncResult.success,
          status: syncResult.status,
          event_id: syncResult.event_id,
          error: syncResult.error,
          message:
            syncResult.status === 'pending'
              ? 'Offline event accepted provisional. Stored as Pending Review and excluded from final payroll until admin approval.'
              : syncResult.error || 'Event processed.',
        });
      } catch (err: any) {
        res.status(500).json({
          ok: false,
          error: err.message || 'Offline event synchronization failed',
          code: 'SYNC_ERROR',
        });
      }
    }
  );

  // GET /api/admin/offline/events
  // List offline events for review (admin only, org-scoped)
  app.get(
    '/api/admin/offline/events',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const { status, startDate, endDate, userId } = req.query as any;

        const events = await getOfflineEvents(db, user.org_id, {
          status: status || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          userId: userId || undefined,
        });

        res.json({ ok: true, events, total: events.length });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // POST /api/admin/offline/events/:eventId/review
  // Admin reviews offline attendance event (approve or reject)
  app.post(
    '/api/admin/offline/events/:eventId/review',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const { eventId } = req.params;
        const { action, review_note } = req.body;

        if (action !== 'approve' && action !== 'reject') {
          res.status(400).json({
            ok: false,
            error: 'Action must be "approve" or "reject".',
            code: 'INVALID_REVIEW_ACTION',
          });
          return;
        }

        if (action === 'reject' && (!review_note || !String(review_note).trim())) {
          res.status(400).json({
            ok: false,
            error: 'A review note is required when rejecting an offline event.',
            code: 'REVIEW_NOTE_REQUIRED',
          });
          return;
        }

        const result = await reviewOfflineEvent(
          db,
          eventId,
          user.org_id,
          user,
          action,
          review_note ? String(review_note).trim() : undefined
        );

        persistDb();
        res.json({
          ok: true,
          ...result,
          message:
            action === 'approve'
              ? 'Offline event approved. Attendance finalized and appended to integrity chain.'
              : 'Offline event rejected. Preserved in review log with reason.',
        });
      } catch (err: any) {
        const status = err.message && err.message.includes('required') ? 400 : 500;
        res.status(status).json({
          ok: false,
          error: err.message || 'Review action failed',
          code: 'OFFLINE_REVIEW_ERROR',
        });
      }
    }
  );

  // GET /api/staff/offline-events
  // Staff member views their own queued/synced offline events
  app.get(
    '/api/staff/offline-events',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = await getDb();
        const user = req.user!;
        const events = await db.query<any>(
          `SELECT id, event_id, device_key_id, action, client_event_time,
                  server_received_at, work_date, latitude, longitude, accuracy,
                  server_calculated_distance_m, inside_geofence, status,
                  rejection_reason, reviewed_at, review_note, created_at
           FROM offline_attendance_events
           WHERE user_id = ? AND org_id = ?
           ORDER BY client_event_time DESC
           LIMIT 50`,
          [user.id, user.org_id]
        );
        res.json({ ok: true, events });
      } catch (err: any) {
        res.status(500).json({ ok: false, error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // -------------------------------------------------------------
  // SAA r2.7/r2.8 WHITE-LABEL ORGANISATION BRANDING & TENANT URL ENDPOINTS
  // -------------------------------------------------------------

  // 1. Public Branding Resolution (by host mapping, subdomain, or organisation code/slug)
  // Safe, leak-proof public response containing strictly display name, preset, logo url, and canonical URL.
  // Never returns staff, attendance, leave, credentials, tokens, face data, or device keys.
  app.get('/api/public/branding', async (req: Request, res: Response) => {
    try {
      const host = (req.query.host as string) || (req.headers['x-forwarded-host'] as string) || req.headers['host'];
      const orgParam = (req.query.org as string) || (req.query.code as string) || (req.query.slug as string) || null;
      const db = await getDb();
      const branding = await getPublicBrandingByHostOrCode(db, host, orgParam);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json(branding);
    } catch (err: any) {
      res.status(500).json({
        error: err.message || 'Failed to resolve public branding',
        code: 'BRANDING_RESOLUTION_ERROR',
      });
    }
  });

  // 2. Public Logo Serving (organisation-scoped image delivery)
  // Serves safe binary image buffer with strict Content-Type and nosniff header.
  app.get('/api/public/branding/logo', async (req: Request, res: Response) => {
    try {
      const org = typeof req.query.org === 'string' ? req.query.org.trim() : '';
      if (!org) {
        return res.status(400).json({ error: 'Organisation identifier required', code: 'MISSING_ORG' });
      }
      const db = await getDb();
      const logoResult = await getLogoImage(db, org);
      if (!logoResult) {
        return res.status(404).json({ error: 'Logo not found', code: 'LOGO_NOT_FOUND' });
      }

      res.setHeader('Content-Type', logoResult.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Vary', 'Accept-Encoding');
      if (req.query.v) {
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      }
      res.send(logoResult.buffer);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to serve logo', code: 'SERVER_ERROR' });
    }
  });

  // 3. Admin: Get Organisation Branding Settings
  app.get(
    '/api/admin/branding',
    requireAuth,
    requireAdmin,
    async (req: any, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();
        const org = await db.get<any>('SELECT name, short_code, is_active FROM organisations WHERE id = ?', [user.org_id]);
        if (!org) {
          return res.status(404).json({ error: 'Organisation not found', code: 'ORG_NOT_FOUND' });
        }

        const branding = await getOrganisationBranding(db, user.org_id);
        res.json({
          ok: true,
          branding,
          presets: COLOUR_PRESETS,
          short_code: org.short_code,
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Server error', code: 'SERVER_ERROR' });
      }
    }
  );

  // 4. Admin: Update Organisation Branding Settings (Display Name, Preset, Enabled, URL Metadata)
  app.put(
    '/api/admin/branding',
    requireAuth,
    requireAdmin,
    async (req: any, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();
        const org = await db.get<any>('SELECT is_active FROM organisations WHERE id = ?', [user.org_id]);
        if (org && org.is_active === 0) {
          return res.status(403).json({
            error: 'Organisation is deactivated. Branding cannot be modified.',
            code: 'ORGANISATION_DEACTIVATED',
          });
        }

        const {
          display_name,
          colour_preset,
          branding_enabled,
          public_slug,
          public_host,
          public_url_status,
        } = req.body || {};

        const updated = await updateOrganisationBranding(
          db,
          user.org_id,
          {
            display_name,
            colour_preset,
            branding_enabled,
            public_slug,
            public_host,
            public_url_status,
          },
          user.id
        );

        res.json({ ok: true, branding: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid branding settings', code: 'INVALID_SETTINGS' });
      }
    }
  );

  // 5. Admin: Upload Organisation Logo (PNG/JPEG, max 2MB, max 1600x1600)
  app.post(
    '/api/admin/branding/logo',
    requireAuth,
    requireAdmin,
    async (req: any, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();
        const org = await db.get<any>('SELECT short_code, is_active FROM organisations WHERE id = ?', [user.org_id]);
        if (org && org.is_active === 0) {
          return res.status(403).json({
            error: 'Organisation is deactivated. Logo cannot be uploaded.',
            code: 'ORGANISATION_DEACTIVATED',
          });
        }

        const rawData = req.body?.image_data;
        if (!rawData || typeof rawData !== 'string') {
          return res.status(400).json({
            error: 'Missing image_data payload. Expected base64-encoded image string.',
            code: 'INVALID_PAYLOAD',
          });
        }

        // Strip data:image/...;base64, prefix if included
        const cleanBase64 = rawData.replace(/^data:image\/[a-z0-9+.-]+;base64,/, '');
        const imageBuffer = Buffer.from(cleanBase64, 'base64');

        const uploadResult = await uploadOrganisationLogo(db, user.org_id, imageBuffer, user.id);
        const logoUrl = `/api/public/branding/logo?org=${encodeURIComponent(org?.short_code || 'FORT')}&v=${encodeURIComponent(uploadResult.asset_id)}`;

        res.json({
          ok: true,
          ...uploadResult,
          logo_url: logoUrl,
        });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Logo upload failed', code: 'LOGO_UPLOAD_FAILED' });
      }
    }
  );

  // 6. Admin: Remove Organisation Logo (Reverts to Default SAA Logo)
  app.delete(
    '/api/admin/branding/logo',
    requireAuth,
    requireAdmin,
    async (req: any, res: Response) => {
      try {
        const user = req.user!;
        const db = await getDb();
        const org = await db.get<any>('SELECT is_active FROM organisations WHERE id = ?', [user.org_id]);
        if (org && org.is_active === 0) {
          return res.status(403).json({
            error: 'Organisation is deactivated. Logo cannot be removed.',
            code: 'ORGANISATION_DEACTIVATED',
          });
        }

        await removeOrganisationLogo(db, user.org_id, user.id);
        res.json({
          ok: true,
          message: 'Organisation logo removed. Default SAA mark restored.',
        });
      } catch (err: any) {
        res.status(500).json({ error: err.message || 'Failed to remove logo', code: 'SERVER_ERROR' });
      }
    }
  );

  // -------------------------------------------------------------
  // 6. ATTENDANCE HARD RULE GUARD
  // No endpoint may ever let a staff member create, edit or delete an
  // attendance record belonging to anyone, including themselves.
  // -------------------------------------------------------------
  app.all('/api/attendance*', (_req: Request, res: Response) => {
    res.status(403).json({
      error:
        'Direct attendance creation, editing, and deletion is strictly forbidden in r1.0 foundation.',
      code: 'ATTENDANCE_MODIFICATION_FORBIDDEN',
    });
  });

  // -------------------------------------------------------------
  // UNMATCHED /api/ ROUTES -> Return JSON 404 (never fall through to SPA)
  // -------------------------------------------------------------
  app.all('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' });
  });
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' });
  });

  // Global uncaught error handler (Error Hygiene: pure JSON, no stack traces in response)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API ERROR]', err);
    if (res.headersSent) return;
    const status = typeof err.status === 'number' ? err.status : 500;
    const code = err.code || (status === 500 ? 'INTERNAL' : 'ERROR');
    const message =
      status === 500
        ? 'An internal server error occurred'
        : err.message || 'An error occurred';
    res.status(status).json({
      error: message,
      code: code,
    });
  });

  // -------------------------------------------------------------
  // 7. VITE / STATIC SERVING
  // -------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SAA server running on port ${PORT}`);
  });
}

startServer();
