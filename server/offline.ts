import crypto from 'crypto';
import { DatabaseAdapter } from './db.js';
import {
  calculateHaversineDistanceMeters,
  getLagosDate,
  formatLagosTime,
} from './geo.js';
import { appendAttendanceToChain } from './integrity.js';

export interface OfflineSettings {
  org_id: string;
  offline_capture_enabled: boolean;
  offline_max_age_hours: number;
  offline_review_required: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfflineDeviceKey {
  id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  public_key: string;
  algorithm: string;
  device_name: string | null;
  status: 'active' | 'revoked';
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
}

export interface OfflineAttendanceEvent {
  id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  event_id: string;
  action: 'clock_in' | 'clock_out';
  client_event_time: string;
  server_received_at: string;
  work_date: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  site_id: string | null;
  server_calculated_distance_m: number;
  inside_geofence: boolean;
  local_sequence_number: number;
  previous_local_event_id: string | null;
  signature: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  attendance_id: string | null;
  created_at: string;
  staff_name?: string;
  staff_email?: string;
  reviewer_name?: string;
}

export interface SignedOfflineEventPayload {
  event_id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  action: 'clock_in' | 'clock_out';
  client_event_time: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  site_id: string;
  local_sequence_number: number;
  previous_local_event_id?: string | null;
  signature: string;
}

/**
 * Fetch organisation offline capture settings.
 * Defaults to offline_capture_enabled = false, max_age_hours = 24.
 */
export async function getOfflineSettings(
  db: DatabaseAdapter,
  orgId: string
): Promise<OfflineSettings> {
  const row = await db.get<any>(
    'SELECT * FROM organisation_offline_settings WHERE org_id = ?',
    [orgId]
  );
  if (!row) {
    const now = new Date().toISOString();
    return {
      org_id: orgId,
      offline_capture_enabled: false,
      offline_max_age_hours: 24,
      offline_review_required: true,
      updated_by: null,
      created_at: now,
      updated_at: now,
    };
  }
  return {
    org_id: row.org_id,
    offline_capture_enabled: Boolean(row.offline_capture_enabled),
    offline_max_age_hours: Number(row.offline_max_age_hours || 24),
    offline_review_required: Boolean(row.offline_review_required ?? 1),
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Update organisation offline capture settings (Admin only).
 */
export async function updateOfflineSettings(
  db: DatabaseAdapter,
  orgId: string,
  settings: {
    offline_capture_enabled?: boolean;
    offline_max_age_hours?: number;
    offline_review_required?: boolean;
  },
  updatedBy: string
): Promise<OfflineSettings> {
  const existing = await db.get<any>(
    'SELECT * FROM organisation_offline_settings WHERE org_id = ?',
    [orgId]
  );

  let enabled = existing ? Boolean(existing.offline_capture_enabled) : false;
  if (settings.offline_capture_enabled !== undefined) {
    enabled = Boolean(settings.offline_capture_enabled);
  }

  let maxAge = existing ? Number(existing.offline_max_age_hours) || 24 : 24;
  if (settings.offline_max_age_hours !== undefined) {
    const parsed = Number(settings.offline_max_age_hours);
    if (isNaN(parsed) || parsed <= 0 || parsed > 168) {
      throw new Error('offline_max_age_hours must be a positive number between 1 and 168 hours.');
    }
    maxAge = parsed;
  }

  const reviewRequired = settings.offline_review_required !== undefined ? (settings.offline_review_required ? 1 : 0) : 1;
  const now = new Date().toISOString();

  if (existing) {
    await db.run(
      `UPDATE organisation_offline_settings
       SET offline_capture_enabled = ?,
           offline_max_age_hours = ?,
           offline_review_required = ?,
           updated_by = ?,
           updated_at = ?
       WHERE org_id = ?`,
      [enabled ? 1 : 0, maxAge, reviewRequired, updatedBy, now, orgId]
    );
  } else {
    await db.run(
      `INSERT INTO organisation_offline_settings (
         org_id, offline_capture_enabled, offline_max_age_hours, offline_review_required,
         updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [orgId, enabled ? 1 : 0, maxAge, reviewRequired, updatedBy, now, now]
    );
  }

  return getOfflineSettings(db, orgId);
}

/**
 * Register a provisioned device event signing key.
 * Private key remains strictly on the client device.
 */
export async function registerDeviceKey(
  db: DatabaseAdapter,
  data: {
    org_id: string;
    user_id: string;
    device_key_id: string;
    public_key: string;
    algorithm?: string;
    device_name?: string;
  }
): Promise<OfflineDeviceKey> {
  const id = `dkey_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const algorithm = data.algorithm || 'ECDSA_P256';

  // Check if this device_key_id already exists
  const existing = await db.get<any>(
    'SELECT * FROM offline_device_keys WHERE device_key_id = ?',
    [data.device_key_id]
  );
  if (existing) {
    await db.run(
      `UPDATE offline_device_keys
       SET public_key = ?, algorithm = ?, device_name = ?, status = 'active', revoked_at = NULL, revocation_reason = NULL
       WHERE device_key_id = ?`,
      [data.public_key, algorithm, data.device_name || null, data.device_key_id]
    );
    return (await db.get<any>('SELECT * FROM offline_device_keys WHERE device_key_id = ?', [data.device_key_id]))!;
  }

  await db.run(
    `INSERT INTO offline_device_keys (
       id, org_id, user_id, device_key_id, public_key, algorithm,
       device_name, status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    [
      id,
      data.org_id,
      data.user_id,
      data.device_key_id,
      data.public_key,
      algorithm,
      data.device_name || null,
      now,
    ]
  );

  return {
    id,
    org_id: data.org_id,
    user_id: data.user_id,
    device_key_id: data.device_key_id,
    public_key: data.public_key,
    algorithm,
    device_name: data.device_name || null,
    status: 'active',
    revoked_at: null,
    revocation_reason: null,
    created_at: now,
  };
}

/**
 * Revoke a device key (Admin only).
 */
export async function revokeDeviceKey(
  db: DatabaseAdapter,
  deviceKeyIdOrId: string,
  orgId: string,
  reason?: string
): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await db.run(
    `UPDATE offline_device_keys
     SET status = 'revoked', revoked_at = ?, revocation_reason = ?
     WHERE org_id = ? AND (device_key_id = ? OR id = ?)`,
    [now, reason || 'Administrative revocation', orgId, deviceKeyIdOrId, deviceKeyIdOrId]
  );
  return Boolean(res.changes && res.changes > 0);
}

/**
 * Constructs the canonical event payload string for cryptographic verification.
 * Deterministic format:
 * event_id|org_id|user_id|device_key_id|action|client_event_time|lat|lng|acc|site_id|seq|prev_id
 */
export function buildCanonicalOfflinePayload(event: {
  event_id: string;
  org_id: string;
  user_id: string;
  device_key_id: string;
  action: string;
  client_event_time: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  site_id: string | null;
  local_sequence_number: number;
  previous_local_event_id?: string | null;
}): string {
  const lat = Number(event.latitude).toFixed(6);
  const lng = Number(event.longitude).toFixed(6);
  const acc = Number(event.accuracy).toFixed(2);
  const siteId = event.site_id || '';
  const prevId = event.previous_local_event_id || '';
  return `${event.event_id}|${event.org_id}|${event.user_id}|${event.device_key_id}|${event.action}|${event.client_event_time}|${lat}|${lng}|${acc}|${siteId}|${event.local_sequence_number}|${prevId}`;
}

/**
 * Verifies the cryptographic signature of an offline event using the device's public key.
 * Supports standard ECDSA P-256 (both DER and IEEE P1363 raw signature representations).
 */
export function verifyOfflineSignature(
  canonicalPayload: string,
  signatureBase64: string,
  publicKeyPemOrDer: string
): boolean {
  try {
    const payloadBuf = Buffer.from(canonicalPayload, 'utf-8');
    const sigBuf = Buffer.from(signatureBase64, 'base64');

    // Format public key if base64 SPKI
    let keyToUse = publicKeyPemOrDer;
    if (!keyToUse.includes('-----BEGIN')) {
      keyToUse = `-----BEGIN PUBLIC KEY-----\n${keyToUse.match(/.{1,64}/g)?.join('\n')}\n-----END PUBLIC KEY-----`;
    }

    // Attempt 1: Standard DER format
    try {
      const ok = crypto.verify('sha256', payloadBuf, keyToUse, sigBuf);
      if (ok) return true;
    } catch {}

    // Attempt 2: IEEE P1363 format (raw 64-byte r||s from WebCrypto subtle.sign)
    try {
      const ok = crypto.verify(
        'sha256',
        payloadBuf,
        { key: keyToUse, dsaEncoding: 'ieee-p1363' },
        sigBuf
      );
      if (ok) return true;
    } catch {}

    return false;
  } catch (err) {
    return false;
  }
}

/**
 * Process and synchronize a signed offline attendance event.
 * Follows the Provisional Attendance Model:
 * Stored in offline_attendance_events with status 'pending' (or 'rejected' / 'expired').
 * NEVER automatically inserts ordinary confirmed attendance rows.
 */
export async function syncOfflineEvent(
  db: DatabaseAdapter,
  event: SignedOfflineEventPayload,
  authenticatedUser: { id: string; org_id: string; role: string }
): Promise<{
  success: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  event_id: string;
  error?: string;
}> {
  const serverReceivedAt = new Date().toISOString();
  const workDate = getLagosDate(new Date(event.client_event_time));

  // 1. Authenticated staff scope check
  if (event.user_id !== authenticatedUser.id) {
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Event user does not match authenticated session. Cross-user sync prohibited.',
    };
  }
  if (event.org_id !== authenticatedUser.org_id) {
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Event organisation does not match authenticated session.',
    };
  }

  // 2. Check active user status in DB
  const userRow = await db.get<any>(
    'SELECT * FROM users WHERE id = ? AND org_id = ?',
    [event.user_id, event.org_id]
  );
  if (!userRow || userRow.is_active === 0) {
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'User account is inactive or not found.',
    };
  }

  // 3. Idempotency & Replay Protection: Check if event_id already received
  const existingEvent = await db.get<any>(
    'SELECT * FROM offline_attendance_events WHERE event_id = ?',
    [event.event_id]
  );
  if (existingEvent) {
    return {
      success: false,
      status: 'rejected',
      event_id: existingEvent.event_id,
      error: 'Duplicate or replayed event ID detected. Event has already been received.',
    };
  }

  // 4. Check organisation offline settings
  const settings = await getOfflineSettings(db, event.org_id);
  if (!settings.offline_capture_enabled) {
    // Quarantine with rejection note
    await recordOfflineEventRow(db, {
      ...event,
      server_received_at: serverReceivedAt,
      work_date: workDate,
      server_calculated_distance_m: 0,
      inside_geofence: false,
      status: 'rejected',
      rejection_reason: 'Offline capture is disabled for this organisation.',
    });
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Offline capture is disabled for this organisation.',
    };
  }

  // 5. Device Key validation
  const deviceKey = await db.get<any>(
    'SELECT * FROM offline_device_keys WHERE device_key_id = ? AND user_id = ? AND org_id = ?',
    [event.device_key_id, event.user_id, event.org_id]
  );
  if (!deviceKey) {
    await recordOfflineEventRow(db, {
      ...event,
      server_received_at: serverReceivedAt,
      work_date: workDate,
      server_calculated_distance_m: 0,
      inside_geofence: false,
      status: 'rejected',
      rejection_reason: 'Unregistered device event key.',
    });
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Unregistered device event key.',
    };
  }
  if (deviceKey.status === 'revoked') {
    await recordOfflineEventRow(db, {
      ...event,
      server_received_at: serverReceivedAt,
      work_date: workDate,
      server_calculated_distance_m: 0,
      inside_geofence: false,
      status: 'rejected',
      rejection_reason: `Device key has been revoked: ${deviceKey.revocation_reason || 'Administrative revocation'}`,
    });
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Device key has been revoked.',
    };
  }

  // 6. Cryptographic Signature Validation
  const canonicalPayload = buildCanonicalOfflinePayload(event);
  const isValidSig = verifyOfflineSignature(canonicalPayload, event.signature, deviceKey.public_key);
  if (!isValidSig) {
    await recordOfflineEventRow(db, {
      ...event,
      server_received_at: serverReceivedAt,
      work_date: workDate,
      server_calculated_distance_m: 0,
      inside_geofence: false,
      status: 'rejected',
      rejection_reason: 'Cryptographic signature verification failed.',
    });
    return {
      success: false,
      status: 'rejected',
      event_id: event.event_id,
      error: 'Invalid event signature.',
    };
  }

  // 7. Event Age Validation (Max offline age check)
  const clientTime = new Date(event.client_event_time).getTime();
  const serverTime = new Date(serverReceivedAt).getTime();
  const ageHours = (serverTime - clientTime) / 3600000;
  if (ageHours > settings.offline_max_age_hours || ageHours < -1) {
    const expiredReason =
      ageHours > settings.offline_max_age_hours
        ? `Event age (${ageHours.toFixed(1)} hrs) exceeds organisation maximum allowed age (${settings.offline_max_age_hours} hrs).`
        : `Impossible future timestamp: client time is ${(-ageHours).toFixed(1)} hrs ahead of server time.`;

    await recordOfflineEventRow(db, {
      ...event,
      server_received_at: serverReceivedAt,
      work_date: workDate,
      server_calculated_distance_m: 0,
      inside_geofence: false,
      status: 'expired',
      rejection_reason: expiredReason,
    });
    return {
      success: false,
      status: 'expired',
      event_id: event.event_id,
      error: expiredReason,
    };
  }

  // 8. Geofence Distance Calculation
  let site = null;
  if (event.site_id) {
    site = await db.get<any>('SELECT * FROM sites WHERE id = ? AND org_id = ?', [
      event.site_id,
      event.org_id,
    ]);
  }
  if (!site && userRow.site_id) {
    site = await db.get<any>('SELECT * FROM sites WHERE id = ? AND org_id = ?', [
      userRow.site_id,
      event.org_id,
    ]);
  }

  let distanceM = 0;
  let insideGeofence = false;

  if (site && site.latitude && site.longitude) {
    distanceM = calculateHaversineDistanceMeters(
      Number(event.latitude),
      Number(event.longitude),
      Number(site.latitude),
      Number(site.longitude)
    );
    const radius = Number(site.radius_meters || 100);
    insideGeofence = distanceM <= radius;
  }

  // 9. Leave Rule Guard: Approved leave blocks clock-in
  if (event.action === 'clock_in') {
    const activeLeave = await db.get<any>(
      `SELECT * FROM leave_requests
       WHERE user_id = ? AND org_id = ? AND status = 'approved'
         AND start_date <= ? AND end_date >= ?`,
      [event.user_id, event.org_id, workDate, workDate]
    );
    if (activeLeave) {
      await recordOfflineEventRow(db, {
        ...event,
        server_received_at: serverReceivedAt,
        work_date: workDate,
        server_calculated_distance_m: distanceM,
        inside_geofence: insideGeofence,
        status: 'rejected',
        rejection_reason: `Staff member has approved leave on ${workDate}. Offline clock-in prohibited.`,
      });
      return {
        success: false,
        status: 'rejected',
        event_id: event.event_id,
        error: `Staff is on approved leave on ${workDate}.`,
      };
    }
  }

  // 10. Valid event: Insert into provisional offline events table as PENDING
  await recordOfflineEventRow(db, {
    ...event,
    server_received_at: serverReceivedAt,
    work_date: workDate,
    server_calculated_distance_m: distanceM,
    inside_geofence: insideGeofence,
    status: 'pending',
    rejection_reason: null,
  });

  return {
    success: true,
    status: 'pending',
    event_id: event.event_id,
  };
}

/**
 * Internal helper to record an offline event row.
 */
async function recordOfflineEventRow(
  db: DatabaseAdapter,
  data: {
    event_id: string;
    org_id: string;
    user_id: string;
    device_key_id: string;
    action: string;
    client_event_time: string;
    server_received_at: string;
    work_date: string;
    latitude: number;
    longitude: number;
    accuracy: number;
    site_id?: string | null;
    server_calculated_distance_m: number;
    inside_geofence: boolean;
    local_sequence_number: number;
    previous_local_event_id?: string | null;
    signature: string;
    status: 'pending' | 'approved' | 'rejected' | 'expired';
    rejection_reason?: string | null;
  }
): Promise<string> {
  const id = `off_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO offline_attendance_events (
       id, org_id, user_id, device_key_id, event_id, action,
       client_event_time, server_received_at, work_date,
       latitude, longitude, accuracy, site_id,
       server_calculated_distance_m, inside_geofence,
       local_sequence_number, previous_local_event_id,
       signature, status, rejection_reason, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.org_id,
      data.user_id,
      data.device_key_id,
      data.event_id,
      data.action,
      data.client_event_time,
      data.server_received_at,
      data.work_date,
      Number(data.latitude),
      Number(data.longitude),
      Number(data.accuracy),
      data.site_id || null,
      Number(data.server_calculated_distance_m),
      data.inside_geofence ? 1 : 0,
      data.local_sequence_number,
      data.previous_local_event_id || null,
      data.signature,
      data.status,
      data.rejection_reason || null,
      now,
    ]
  );

  return id;
}

/**
 * Get offline events for an organisation with filtering.
 */
export async function getOfflineEvents(
  db: DatabaseAdapter,
  orgId: string,
  filters?: {
    status?: string;
    userId?: string;
    startDate?: string;
    endDate?: string;
  }
): Promise<OfflineAttendanceEvent[]> {
  let sql = `
    SELECT o.*,
           u.full_name AS staff_name,
           u.email AS staff_email,
           r.full_name AS reviewer_name
    FROM offline_attendance_events o
    LEFT JOIN users u ON o.user_id = u.id
    LEFT JOIN users r ON o.reviewed_by = r.id
    WHERE o.org_id = ?
  `;
  const params: any[] = [orgId];

  if (filters?.status && filters.status !== 'all') {
    sql += ' AND o.status = ?';
    params.push(filters.status);
  }
  if (filters?.userId) {
    sql += ' AND o.user_id = ?';
    params.push(filters.userId);
  }
  if (filters?.startDate) {
    sql += ' AND o.work_date >= ?';
    params.push(filters.startDate);
  }
  if (filters?.endDate) {
    sql += ' AND o.work_date <= ?';
    params.push(filters.endDate);
  }

  sql += ' ORDER BY o.client_event_time DESC LIMIT 200';

  const rows = await db.query<any>(sql, params);
  return rows.map((r) => ({
    ...r,
    inside_geofence: Boolean(r.inside_geofence),
  }));
}

/**
 * Admin review: Approve or Reject an offline event.
 * Rejection strictly requires a review note.
 * Approval creates or finalizes the corresponding attendance record and appends to the integrity chain.
 */
export async function reviewOfflineEvent(
  db: DatabaseAdapter,
  eventId: string,
  orgId: string,
  adminUser: { id: string; full_name: string },
  action: 'approve' | 'reject',
  reviewNote?: string
): Promise<{
  success: boolean;
  status: 'approved' | 'rejected';
  event_id: string;
  attendance_id?: string | null;
}> {
  const event = await db.get<any>(
    'SELECT * FROM offline_attendance_events WHERE id = ? AND org_id = ?',
    [eventId, orgId]
  );
  if (!event) {
    throw new Error('Offline attendance event not found.');
  }

  const now = new Date().toISOString();

  if (action === 'reject') {
    if (!reviewNote || !reviewNote.trim()) {
      throw new Error('A review note is required when rejecting an offline event.');
    }

    await db.run(
      `UPDATE offline_attendance_events
       SET status = 'rejected',
           rejection_reason = ?,
           reviewed_by = ?,
           reviewed_at = ?,
           review_note = ?
       WHERE id = ?`,
      [reviewNote.trim(), adminUser.id, now, reviewNote.trim(), event.id]
    );

    return {
      success: true,
      status: 'rejected',
      event_id: event.event_id,
    };
  }

  // Action is APPROVE
  let linkedAttendanceId: string | null = event.attendance_id || null;

  if (event.action === 'clock_in') {
    // Create attendance record
    const attId = `att_${crypto.randomUUID()}`;
    await db.run(
      `INSERT INTO attendance (
         id, org_id, user_id, site_id, work_date,
         clock_in_at, clock_in_latitude, clock_in_longitude,
         clock_in_accuracy_m, clock_in_distance_m, clock_in_within_geofence,
         total_hours, capture_mode, server_received_at, offline_event_id,
         offline_review_status, verification_method, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'offline', ?, ?, 'approved', 'offline_capture', ?)`,
      [
        attId,
        event.org_id,
        event.user_id,
        event.site_id,
        event.work_date,
        event.client_event_time,
        event.latitude,
        event.longitude,
        event.accuracy,
        event.server_calculated_distance_m,
        event.inside_geofence ? 1 : 0,
        event.server_received_at,
        event.event_id,
        now,
      ]
    );
    linkedAttendanceId = attId;
  } else if (event.action === 'clock_out') {
    // Find matching open attendance for this user and work date
    let matchingAtt = await db.get<any>(
      `SELECT * FROM attendance
       WHERE user_id = ? AND org_id = ? AND work_date = ? AND clock_out_at IS NULL
       ORDER BY clock_in_at DESC LIMIT 1`,
      [event.user_id, event.org_id, event.work_date]
    );

    if (matchingAtt) {
      const clockInMs = new Date(matchingAtt.clock_in_at).getTime();
      const clockOutMs = new Date(event.client_event_time).getTime();
      const totalHours = Math.max(0, Number(((clockOutMs - clockInMs) / 3600000).toFixed(2)));

      await db.run(
        `UPDATE attendance
         SET clock_out_at = ?,
             clock_out_latitude = ?,
             clock_out_longitude = ?,
             clock_out_accuracy_m = ?,
             clock_out_distance_m = ?,
             clock_out_within_geofence = ?,
             clock_out_source = 'offline_capture',
             total_hours = ?,
             capture_mode = 'offline',
             offline_review_status = 'approved'
         WHERE id = ?`,
        [
          event.client_event_time,
          event.latitude,
          event.longitude,
          event.accuracy,
          event.server_calculated_distance_m,
          event.inside_geofence ? 1 : 0,
          totalHours,
          matchingAtt.id,
        ]
      );
      linkedAttendanceId = matchingAtt.id;

      // Append completed attendance record to r2.4 integrity chain!
      await appendAttendanceToChain(db, matchingAtt.id, orgId);
    } else {
      // Incomplete offline capture (clock-out without matching open clock-in)
      const orphanAttId = `att_${crypto.randomUUID()}`;
      await db.run(
        `INSERT INTO attendance (
           id, org_id, user_id, site_id, work_date,
           clock_in_at, clock_out_at, clock_out_latitude, clock_out_longitude,
           clock_out_accuracy_m, clock_out_distance_m, clock_out_within_geofence,
           clock_out_source, total_hours, capture_mode, server_received_at,
           offline_event_id, offline_review_status, verification_method, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline_capture', 0, 'offline', ?, ?, 'approved', 'offline_capture', ?)`,
        [
          orphanAttId,
          event.org_id,
          event.user_id,
          event.site_id,
          event.work_date,
          event.client_event_time,
          event.client_event_time,
          event.latitude,
          event.longitude,
          event.accuracy,
          event.server_calculated_distance_m,
          event.inside_geofence ? 1 : 0,
          event.server_received_at,
          event.event_id,
          now,
        ]
      );
      linkedAttendanceId = orphanAttId;
      await appendAttendanceToChain(db, orphanAttId, orgId);
    }
  }

  // Update review record
  await db.run(
    `UPDATE offline_attendance_events
     SET status = 'approved',
         reviewed_by = ?,
         reviewed_at = ?,
         review_note = ?,
         attendance_id = ?
     WHERE id = ?`,
    [adminUser.id, now, reviewNote ? reviewNote.trim() : null, linkedAttendanceId, event.id]
  );

  return {
    success: true,
    status: 'approved',
    event_id: event.event_id,
    attendance_id: linkedAttendanceId,
  };
}
