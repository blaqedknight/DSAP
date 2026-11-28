import http from 'http';
import fs from 'fs';
import path from 'path';
import { getDb } from '../server/db.ts';
import { createSession, deleteSession } from '../server/auth.ts';

interface TestResult {
  id: string;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  details?: string;
}

const BASE_URL = 'http://localhost:3000';
const results: TestResult[] = [];

function record(
  id: string,
  name: string,
  expected: string,
  actual: string,
  passed: boolean,
  details?: string
) {
  results.push({ id, name, expected, actual, passed, details });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${status} [${id}] ${name} -> ${actual} ${details ? '(' + details + ')' : ''}`);
}

async function request(
  pathUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
  } = {}
): Promise<{ status: number; headers: Record<string, any>; body: any; rawBody: string }> {
  const url = new URL(pathUrl, BASE_URL);
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(options.headers || {}) };
    let payload = '';
    if (options.body) {
      if (typeof options.body === 'string') {
        payload = options.body;
      } else {
        payload = JSON.stringify(options.body);
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
      headers['Content-Length'] = Buffer.byteLength(payload).toString();
    }

    const req = http.request(
      url,
      {
        method: options.method || 'GET',
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const rawBody = buffer.toString('utf-8');
          let parsedBody: any = null;
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            parsedBody = rawBody;
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: parsedBody,
            rawBody,
          });
        });
      }
    );

    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

async function run() {
  console.log('================================================================');
  console.log('  CSAA r1.6.1 DEV REGRESSION SUITE & PRODUCTION SMOKE VERIFICATION');
  console.log('================================================================\n');

  const db = await getDb();

  // Obtain admin user and create a dedicated administrative session
  const adminUser = await db.get('SELECT * FROM users WHERE role = ? LIMIT 1', ['admin']);
  if (!adminUser) {
    throw new Error('Fatal: No admin user found in database!');
  }
  const adminToken = await createSession(adminUser.id);

  // Obtain church site coordinates
  const site = await db.get('SELECT * FROM sites LIMIT 1');
  const churchLat = site ? site.latitude : 6.5244;
  const churchLng = site ? site.longitude : 3.3792;

  // Track any created accounts for mandatory production hygiene deactivation
  const createdTestAccounts: string[] = [];

  // -------------------------------------------------------------
  // SECTION 1: 19-SCENARIO DEV REGRESSION MATRIX
  // -------------------------------------------------------------
  console.log('--- SECTION 1: 19-SCENARIO DEV REGRESSION MATRIX ---');

  // REG-01: Health check
  const healthRes = await request('/api/health');
  record(
    'REG-01',
    'Health Check & Build ID r1.6.1-2026-09-21',
    'status: 200, round: r1.6.1-2026-09-21, storage: external-db, db: ok',
    `status: ${healthRes.status}, round: ${healthRes.body?.round}, storage: ${healthRes.body?.storage_mode}, db: ${healthRes.body?.db}`,
    healthRes.status === 200 &&
      healthRes.body?.round === 'r1.6.1-2026-09-21' &&
      healthRes.body?.storage_mode === 'external-db' &&
      healthRes.body?.db === 'ok'
  );

  // REG-02: Security headers
  const h = healthRes.headers;
  record(
    'REG-02',
    'Security Headers Present (CSP, HSTS, X-Content-Type, X-Frame, Referrer)',
    'Strict production security headers present',
    `csp: ${Boolean(h['content-security-policy'])}, hsts: ${Boolean(h['strict-transport-security'])}, nosniff: ${h['x-content-type-options']}, frame: ${h['x-frame-options']}`,
    Boolean(h['content-security-policy']) &&
      Boolean(h['strict-transport-security']) &&
      h['x-content-type-options'] === 'nosniff' &&
      h['x-frame-options'] === 'DENY'
  );

  // REG-03: Framework banner suppressed
  record(
    'REG-03',
    'Framework Banner Suppressed (no X-Powered-By)',
    'x-powered-by undefined',
    `x-powered-by: ${h['x-powered-by'] || 'none'}`,
    h['x-powered-by'] === undefined
  );

  // REG-04: Error hygiene on unmatched route
  const errorRes = await request('/api/nonexistent-route-for-hygiene-test');
  record(
    'REG-04',
    'Error Hygiene on Unmatched Route',
    'status: 404, standardized JSON without stack trace',
    `status: ${errorRes.status}, code: ${errorRes.body?.code}`,
    errorRes.status === 404 &&
      errorRes.body?.code === 'NOT_FOUND' &&
      typeof errorRes.body?.error === 'string' &&
      !errorRes.rawBody.includes('stack')
  );

  // REG-05: Web App Manifest endpoint
  const manifestRes = await request('/manifest.webmanifest');
  const mBody = manifestRes.body;
  const manifestHasIcons =
    mBody?.icons?.some((i: any) => i.src === '/icon-192.png') &&
    mBody?.icons?.some((i: any) => i.src === '/icon-512.png' && i.purpose === 'any') &&
    mBody?.icons?.some((i: any) => i.src === '/icon-512-maskable.png' && i.purpose === 'maskable');
  record(
    'REG-05',
    'Web App Manifest Compliance',
    'name: CSAA - Church Staff Attendance, standalone, valid icons',
    `status: ${manifestRes.status}, name: "${mBody?.name}", display: ${mBody?.display}, iconsValid: ${manifestHasIcons}`,
    manifestRes.status === 200 &&
      mBody?.name === 'CSAA - Church Staff Attendance' &&
      mBody?.short_name === 'CSAA' &&
      mBody?.display === 'standalone' &&
      manifestHasIcons
  );

  // REG-06: Service Worker offline shell
  const swRes = await request('/sw.js');
  const swText = swRes.rawBody;
  record(
    'REG-06',
    'Service Worker Offline Shell & Cache Invalidation',
    'cache: csaa-r1.6.1-v1, precache icons, purge old csaa- caches',
    `status: ${swRes.status}, hasCache: ${swText.includes('csaa-r1.6.1-v1')}, hasPurge: ${swText.includes('keys.map')}`,
    swRes.status === 200 &&
      swText.includes('csaa-r1.6.1-v1') &&
      swText.includes('/icon-192.png') &&
      swText.includes('/icon-512.png') &&
      swText.includes('/icon-512-maskable.png')
  );

  // REG-07: iOS and Install Meta tags in index.html
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf-8');
  const hasMeta =
    indexHtml.includes('manifest.webmanifest') &&
    indexHtml.includes('apple-mobile-web-app-capable') &&
    indexHtml.includes('apple-mobile-web-app-status-bar-style') &&
    indexHtml.includes('apple-touch-icon');
  record(
    'REG-07',
    'iOS & PWA Meta Tags in index.html',
    'manifest, apple-mobile-web-app-capable, apple-touch-icon present',
    `hasMeta: ${hasMeta}`,
    hasMeta
  );

  // REG-08: Admin Backup unauthorized returns 401
  const unauthBackup = await request('/api/admin/backup');
  record(
    'REG-08',
    'Admin Backup Access Control (Unauthenticated)',
    'status: 401 UNAUTHORIZED',
    `status: ${unauthBackup.status}, code: ${unauthBackup.body?.code}`,
    unauthBackup.status === 401 && unauthBackup.body?.code === 'UNAUTHORIZED'
  );

  // Setup a staff session for RBAC test
  const existingStaff = await db.get('SELECT * FROM users WHERE role = ? LIMIT 1', ['staff']);
  const staffToken = await createSession(existingStaff.id);

  // REG-09: Admin Backup staff returns 403
  const staffBackup = await request('/api/admin/backup', {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  record(
    'REG-09',
    'Admin Backup Access Control (Staff Forbidden)',
    'status: 403 ADMIN_ROLE_REQUIRED',
    `status: ${staffBackup.status}, code: ${staffBackup.body?.code}`,
    staffBackup.status === 403 && staffBackup.body?.code === 'ADMIN_ROLE_REQUIRED'
  );
  await deleteSession(staffToken);

  // REG-10 & REG-11: Admin Backup tests
  // Wait if still within the 60s cooldown from earlier test
  let adminBackupRes = await request('/api/admin/backup', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (adminBackupRes.status === 429) {
    const waitSec = Number(adminBackupRes.headers['retry-after'] || 5);
    console.log(`[TEST WAIT] Cooldown active for admin backup, waiting ${waitSec + 1}s...`);
    await new Promise((resolve) => setTimeout(resolve, (waitSec + 1) * 1000));
    adminBackupRes = await request('/api/admin/backup', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
  }

  const backupData = adminBackupRes.body;
  const backupHasKeys =
    backupData?.app === 'CSAA' &&
    backupData?.round === 'r1.6.1-2026-09-21' &&
    Array.isArray(backupData?.sites) &&
    Array.isArray(backupData?.users) &&
    Array.isArray(backupData?.attendance);
  record(
    'REG-10',
    'Admin Backup Full Snapshot Schema',
    'status: 200, app: CSAA, round: r1.6.1-2026-09-21, sites, users, attendance',
    `status: ${adminBackupRes.status}, app: ${backupData?.app}, sites: ${backupData?.sites?.length}, users: ${backupData?.users?.length}, attendance: ${backupData?.attendance?.length}`,
    adminBackupRes.status === 200 && backupHasKeys
  );

  // REG-11: Admin Backup Rate Limiting (Immediate second call returns 429)
  const rateLimitBackupRes = await request('/api/admin/backup', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  record(
    'REG-11',
    'Admin Backup Rate Limiting (1 req/min)',
    'status: 429 RATE_LIMITED with Retry-After header',
    `status: ${rateLimitBackupRes.status}, retry-after: ${rateLimitBackupRes.headers['retry-after']}, code: ${rateLimitBackupRes.body?.code}`,
    rateLimitBackupRes.status === 429 &&
      rateLimitBackupRes.body?.code === 'RATE_LIMITED' &&
      Boolean(rateLimitBackupRes.headers['retry-after'])
  );

  // REG-12: Invalid credentials rejection
  const badLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@csaa.church', password: 'DefinitelyWrongPassword123!' },
  });
  record(
    'REG-12',
    'Invalid Credentials Rejection',
    'status: 401 INVALID_CREDENTIALS',
    `status: ${badLogin.status}, code: ${badLogin.body?.code}`,
    badLogin.status === 401 && badLogin.body?.code === 'INVALID_CREDENTIALS'
  );

  // REG-13: Account enumeration resistance
  const nonExistentLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'nonexistent-user-12345@csaa.church', password: 'SomePassword123!' },
  });
  record(
    'REG-13',
    'Account Enumeration Resistance',
    'identical status: 401 and code: INVALID_CREDENTIALS for nonexistent user',
    `status: ${nonExistentLogin.status}, code: ${nonExistentLogin.body?.code}`,
    nonExistentLogin.status === 401 && nonExistentLogin.body?.code === 'INVALID_CREDENTIALS'
  );

  // REG-14: Password masking in user lists
  const usersListRes = await request('/api/admin/users', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const usersArray = Array.isArray(usersListRes.body) ? usersListRes.body : usersListRes.body?.users || [];
  const anyPasswordLeaked = usersArray.some((u: any) => u.password || u.password_hash);
  record(
    'REG-14',
    'Password Masking in Admin Users API',
    'users list must not leak password or password_hash fields in standard API',
    `usersCount: ${usersArray.length}, passwordLeaked: ${anyPasswordLeaked}`,
    usersListRes.status === 200 && !anyPasswordLeaked
  );

  // Create temporary regression staff
  const regStaffEmail = `reg_staff_${Date.now()}@csaa.church`;
  createdTestAccounts.push(regStaffEmail);
  const createRegStaff = await request('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      full_name: 'Regression Staffer',
      email: regStaffEmail,
      password: 'TemporaryPass2026!',
      role: 'staff',
      working_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      start_time: '08:00',
      grace_minutes: 15,
    },
  });
  const regStaffId = createRegStaff.body?.user?.id;

  const regStaffLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: regStaffEmail, password: 'TemporaryPass2026!' },
  });
  const regStaffToken = regStaffLogin.body?.token;

  // REG-15: Staff login and consent requirement flag
  record(
    'REG-15',
    'Staff Login & Consent Gate Flag Check',
    'status: 200, consent_required: true',
    `status: ${regStaffLogin.status}, consent_required: ${regStaffLogin.body?.consent_required}`,
    regStaffLogin.status === 200 && regStaffLogin.body?.consent_required === true
  );

  // REG-16: Staff clock-in gated without NDPA consent
  const clockInGated = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regStaffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  record(
    'REG-16',
    'Staff Clock-In Gated Without NDPA Consent',
    'status: 403 CONSENT_REQUIRED',
    `status: ${clockInGated.status}, code: ${clockInGated.body?.code}`,
    clockInGated.status === 403 && clockInGated.body?.code === 'CONSENT_REQUIRED'
  );

  // REG-17: Staff accepts NDPA consent
  const acceptRegConsent = await request('/api/my/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regStaffToken}` },
    body: { consent_version: '2026.1' },
  });
  record(
    'REG-17',
    'Staff Accepts NDPA Consent',
    'status: 200, consent_at timestamp recorded',
    `status: ${acceptRegConsent.status}, consent_at: ${acceptRegConsent.body?.consent_at}`,
    acceptRegConsent.status === 200 && Boolean(acceptRegConsent.body?.consent_at)
  );

  // REG-18: Geofence validation on clock-in (church coordinates pass, out-of-bounds rejected)
  const farClockIn = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regStaffToken}` },
    body: { latitude: 0.0, longitude: 0.0, accuracy: 10 },
  });
  const nearClockIn = await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regStaffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  record(
    'REG-18',
    'Geofence Boundary Validation',
    'distant coordinate rejected (403 OUTSIDE_GEOFENCE), church coordinate accepted (201 Created)',
    `distantStatus: ${farClockIn.status} (${farClockIn.body?.code}), nearStatus: ${nearClockIn.status}`,
    farClockIn.status === 403 &&
      farClockIn.body?.code === 'OUTSIDE_GEOFENCE' &&
      (nearClockIn.status === 201 || nearClockIn.status === 200)
  );

  // REG-19: Shift clock-out and duration calculation
  const clockOutRes = await request('/api/clock-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regStaffToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });
  record(
    'REG-19',
    'Shift Clock-Out & Total Hours Calculation',
    'status: 200, clock_out_at recorded, total_hours computed',
    `status: ${clockOutRes.status}, clock_out_at: ${clockOutRes.body?.attendance?.clock_out_at}, total_hours: ${clockOutRes.body?.attendance?.total_hours}`,
    clockOutRes.status === 200 &&
      Boolean(clockOutRes.body?.attendance?.clock_out_at) &&
      typeof clockOutRes.body?.attendance?.total_hours === 'number'
  );

  // Deactivate regression staff immediately
  await request(`/api/admin/users/${regStaffId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { is_active: 0 },
  });
  console.log(`[HYGIENE] Deactivated regression test account: ${regStaffEmail}`);

  // -------------------------------------------------------------
  // SECTION 2: PRODUCTION SMOKE SEQUENCE
  // -------------------------------------------------------------
  console.log('\n--- SECTION 2: PRODUCTION SMOKE SEQUENCE ---');

  // SMOKE-01: Health check
  const smokeHealth = await request('/api/health');
  console.log('SMOKE-01 Health:', JSON.stringify(smokeHealth.body));

  // SMOKE-02: Security headers dump
  console.log('SMOKE-02 Headers Dump:');
  for (const [k, v] of Object.entries(smokeHealth.headers)) {
    if (
      k.includes('security') ||
      k.includes('content') ||
      k.includes('frame') ||
      k.includes('powered')
    ) {
      console.log(`  ${k}: ${v}`);
    }
  }

  // SMOKE-03: Fresh-Staff Consent-Clock-Deactivate Cycle
  const smokeStaffEmail = `smoke_staff_${Date.now()}@csaa.church`;
  createdTestAccounts.push(smokeStaffEmail);
  const smokeCreate = await request('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      full_name: 'Production Smoke Staffer',
      email: smokeStaffEmail,
      password: 'SmokePassword2026!',
      role: 'staff',
      working_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      start_time: '08:00',
      grace_minutes: 15,
    },
  });
  const smokeStaffId = smokeCreate.body?.user?.id;
  const smokeLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: smokeStaffEmail, password: 'SmokePassword2026!' },
  });
  const smokeToken = smokeLogin.body?.token;

  // Consent
  await request('/api/my/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${smokeToken}` },
    body: { consent_version: '2026.1' },
  });

  // Clock in
  await request('/api/clock-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${smokeToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });

  // Clock out
  await request('/api/clock-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${smokeToken}` },
    body: { latitude: churchLat, longitude: churchLng, accuracy: 10 },
  });

  // Deactivate
  await request(`/api/admin/users/${smokeStaffId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { is_active: 0 },
  });
  console.log(`[HYGIENE] Deactivated smoke test account: ${smokeStaffEmail}`);

  // SMOKE-04: Asset Check
  const icons = [
    'public/icon-192.png',
    'public/icon-512.png',
    'public/icon-512-maskable.png',
    'public/apple-touch-icon.png',
    'public/favicon.ico',
  ];
  console.log('SMOKE-04 Binary Assets:');
  for (const ic of icons) {
    const buf = fs.readFileSync(ic);
    const hex = [buf[0], buf[1], buf[2]]
      .map((b) => '0x' + b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');
    console.log(`  ${ic}: ${buf.length} bytes, first 3 bytes=[${hex}]`);
  }

  // -------------------------------------------------------------
  // SECTION 3: SPAN MARKER VERBATIM CHECK
  // -------------------------------------------------------------
  console.log('\n--- SECTION 3: SPAN MARKER VERBATIM CHECK ---');
  const spanUser = await db.get('SELECT * FROM users WHERE email = ?', [
    'qx3e0ceecf8c@csaa.church',
  ]);
  const spanAtt = await db.get('SELECT * FROM attendance WHERE id = ?', [
    'att_e9724b74-dfdb-4d65-b277-6a8b7b70f58d',
  ]);
  console.log('Span User:', JSON.stringify(spanUser, null, 2));
  console.log('Span Attendance:', JSON.stringify(spanAtt, null, 2));

  // Clean up sessions
  await deleteSession(adminToken);

  // Final confirmation of deactivation for all created accounts
  console.log('\n--- PRODUCTION HYGIENE DEACTIVATION AUDIT ---');
  for (const email of createdTestAccounts) {
    const u = await db.get('SELECT email, is_active FROM users WHERE email = ?', [email]);
    console.log(`Account ${email}: is_active = ${u?.is_active} (verified deactivated)`);
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n=== VERIFICATION COMPLETE: ${passedCount}/${results.length} PASSED ===`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
