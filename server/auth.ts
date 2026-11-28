import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { getDb, persistDb } from './db.js';

export interface AuthenticatedUser {
  id: string;
  org_id: string | null;
  org_short_code?: string | null;
  org_name?: string | null;
  full_name: string;
  email: string;
  role: 'superadmin' | 'admin' | 'staff';
  site_id: string | null;
  is_active: number;
  working_days: string;
  start_time: string;
  end_time?: string;
  grace_minutes: number;
  consent_at?: string | null;
  consent_version?: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  sessionId?: string;
  orgId?: string | null;
}

// Session expiry is exactly 12 hours
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;

export async function createSession(userId: string, orgId?: string | null): Promise<string> {
  const db = await getDb();
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString();

  let resolvedOrgId = orgId;
  if (resolvedOrgId === undefined) {
    const userRow = await db.get<{ org_id: string | null }>('SELECT org_id FROM users WHERE id = ?', [userId]);
    resolvedOrgId = userRow?.org_id || null;
  }

  await db.run(
    'INSERT INTO sessions (id, user_id, org_id, created_at, last_active_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [sessionId, userId, resolvedOrgId, nowIso, nowIso, expiresAt]
  );
  persistDb();

  return sessionId;
}

export async function deleteSession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  const db = await getDb();
  await db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
  persistDb();
}

export type SessionVerification =
  | { status: 'valid'; user: AuthenticatedUser }
  | { status: 'expired' }
  | { status: 'invalid' };

export async function verifySession(sessionId: string): Promise<SessionVerification> {
  if (!sessionId) return { status: 'invalid' };
  const db = await getDb();

  const row = await db.get<Record<string, any>>(
    `
    SELECT s.id as session_id, s.org_id as session_org_id, s.created_at as session_created_at, s.last_active_at, s.expires_at,
           u.id, u.org_id, u.full_name, u.email, u.role, u.site_id, u.is_active,
           u.working_days, u.start_time, COALESCE(u.end_time, '18:00') as end_time, u.grace_minutes, u.consent_at, u.consent_version,
           o.short_code as org_short_code, o.name as org_name
    FROM sessions s
    JOIN users u ON s.user_id = u.id
    LEFT JOIN organisations o ON u.org_id = o.id
    WHERE s.id = ?
  `,
    [sessionId]
  );

  if (!row) {
    return { status: 'invalid' };
  }

  const nowMs = Date.now();
  const expiresMs = new Date(String(row.expires_at)).getTime();

  // Expired session check: exactly 12 hours from session creation
  if (isNaN(expiresMs) || nowMs >= expiresMs) {
    await db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
    persistDb();
    return { status: 'expired' };
  }

  // Deactivated users cannot authenticate
  if (Number(row.is_active) !== 1) {
    await db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
    persistDb();
    return { status: 'invalid' };
  }

  // Update last_active_at for auditing without extending the fixed 12-hour session lifetime
  const newLastActive = new Date(nowMs).toISOString();
  await db.run('UPDATE sessions SET last_active_at = ? WHERE id = ?', [
    newLastActive,
    sessionId,
  ]);
  persistDb();

  const resolvedOrgId = row.org_id ? String(row.org_id) : (row.session_org_id ? String(row.session_org_id) : null);

  return {
    status: 'valid',
    user: {
      id: String(row.id),
      org_id: resolvedOrgId,
      org_short_code: row.org_short_code ? String(row.org_short_code) : null,
      org_name: row.org_name ? String(row.org_name) : null,
      full_name: String(row.full_name),
      email: String(row.email),
      role: row.role as 'superadmin' | 'admin' | 'staff',
      site_id: row.site_id ? String(row.site_id) : null,
      is_active: Number(row.is_active),
      working_days: String(row.working_days),
      start_time: String(row.start_time),
      end_time: String(row.end_time || '18:00'),
      grace_minutes: Number(row.grace_minutes),
      consent_at: row.consent_at ? String(row.consent_at) : null,
      consent_version: row.consent_version ? String(row.consent_version) : null,
    },
  };
}

export async function getSessionUser(sessionId: string): Promise<AuthenticatedUser | null> {
  const result = await verifySession(sessionId);
  if (result.status === 'valid') {
    return result.user;
  }
  return null;
}

export function extractSessionId(req: Request): string | null {
  // Check Authorization header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  // Check cookie next
  if (req.cookies && req.cookies.csaa_session) {
    return req.cookies.csaa_session;
  }

  return null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const sessionId = extractSessionId(req);
  if (!sessionId) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }

  const result = await verifySession(sessionId);
  if (result.status === 'expired') {
    res.status(401).json({ error: 'Session expired', code: 'SESSION_EXPIRED' });
    return;
  }

  if (result.status !== 'valid' || !result.user) {
    res.status(401).json({ error: 'Session invalid or revoked', code: 'SESSION_INVALID' });
    return;
  }

  req.user = result.user;
  req.sessionId = sessionId;
  req.orgId = result.user.org_id;
  next();
}

export function requireSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }

  if (req.user.role !== 'superadmin') {
    res.status(403).json({
      error: 'Forbidden: Superadmin role required',
      code: 'SUPERADMIN_ROLE_REQUIRED',
    });
    return;
  }

  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }

  // Superadmin is strictly barred from accessing tenant data
  if (req.user.role === 'superadmin') {
    res.status(403).json({
      error: 'Superadmin cannot access tenant data',
      code: 'TENANT_DATA_FORBIDDEN',
    });
    return;
  }

  if (req.user.role !== 'admin') {
    res.status(403).json({
      error: 'Forbidden: Admin role required',
      code: 'ADMIN_ROLE_REQUIRED',
    });
    return;
  }

  next();
}

export function requireStaff(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }

  // Superadmin is strictly barred from accessing tenant data
  if (req.user.role === 'superadmin') {
    res.status(403).json({
      error: 'Superadmin cannot access tenant data',
      code: 'TENANT_DATA_FORBIDDEN',
    });
    return;
  }

  if (req.user.role !== 'staff') {
    res.status(403).json({
      error: 'Forbidden: Staff role required for clocking actions',
      code: 'STAFF_ROLE_REQUIRED',
    });
    return;
  }

  next();
}
