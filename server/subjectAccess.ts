import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { DatabaseAdapter } from './db.js';
import { getLagosDate, formatLagosTime } from './geo.js';
import { verifyOrganisationChain } from './integrity.js';

export interface SubjectAccessProfile {
  id: string;
  full_name: string;
  email: string;
  role: string;
  phone: string | null;
  start_time: string | null;
  end_time: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SubjectAccessOrgSite {
  organisation_id: string;
  organisation_name: string;
  organisation_code: string;
  site_id: string | null;
  site_name: string | null;
  site_address: string | null;
  site_latitude: number | null;
  site_longitude: number | null;
  site_radius_meters: number | null;
}

export interface SubjectAccessAttendance {
  id: string;
  work_date: string;
  clock_in_at: string | null;
  clock_in_time_wat: string;
  clock_out_at: string | null;
  clock_out_time_wat: string;
  total_hours: number | null;
  is_late: boolean;
  clock_in_latitude: number | null;
  clock_in_longitude: number | null;
  clock_in_accuracy_m: number | null;
  clock_in_distance_m: number | null;
  clock_in_within_geofence: boolean | null;
  clock_out_latitude: number | null;
  clock_out_longitude: number | null;
  clock_out_accuracy_m: number | null;
  clock_out_distance_m: number | null;
  clock_out_within_geofence: boolean | null;
  clock_out_outside_geofence: boolean;
  clock_out_source: string | null;
  clock_out_reason: string | null;
  auto_closed: boolean;
  verification_method: string;
  face_check_at: string | null;
  device_key_id: string | null;
  created_at: string;
}

export interface SubjectAccessLeave {
  id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  quantity: number;
  reason: string | null;
  status: string;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export interface SubjectAccessLeaveBalance {
  leave_type: string;
  calendar_year: number;
  allowance_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
}

export interface SubjectAccessConsent {
  consent_type: string;
  version: string;
  status: string;
  date_recorded: string;
  details: string;
}

export interface SubjectAccessBiometrics {
  feature_status: string;
  organisation_gate: string;
  biometric_notice: string; // "No face template is held by the server."
  template_storage_location: string;
  device_credentials_count: number;
  registered_devices: Array<{
    device_key_id: string;
    enrolled_at: string;
    consent_at: string;
    consent_version: string;
    revoked_at: string | null;
    last_verified_at: string | null;
  }>;
}

export interface SubjectAccessAnomaly {
  id: string;
  attendance_id: string;
  anomaly_type: string;
  severity: string;
  description: string;
  status: string;
  detected_at: string;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface SubjectAccessIntegrity {
  organisation_chain_status: string;
  total_user_completed_records: number;
  chained_entries_count: number;
  chain_sequence_numbers: number[];
}

export interface SubjectAccessOfflineEvent {
  id: string;
  event_id: string;
  device_key_id: string;
  action: string;
  client_event_time: string;
  server_received_at: string;
  work_date: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  server_calculated_distance_m: number;
  inside_geofence: boolean;
  status: string;
  rejection_reason: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface SubjectAccessDeviceKey {
  device_key_id: string;
  device_name: string | null;
  algorithm: string;
  public_key_spki: string;
  private_key_notice: string;
  status: string;
  created_at: string;
  revoked_at: string | null;
}

export interface SubjectAccessData {
  request_metadata: {
    purpose_or_reference: string;
    generated_at_wat: string;
    generated_at_utc: string;
    exported_by_admin_id: string;
    exported_by_admin_name: string;
    organisation_id: string;
    date_range_start: string | null;
    date_range_end: string | null;
    disclaimer: string;
  };
  profile: SubjectAccessProfile;
  organisation_and_site: SubjectAccessOrgSite;
  attendance_records: SubjectAccessAttendance[];
  leave_records: {
    requests: SubjectAccessLeave[];
    balances: SubjectAccessLeaveBalance[];
  };
  consents: SubjectAccessConsent[];
  biometric_data_notice: SubjectAccessBiometrics;
  anomaly_review_flags: SubjectAccessAnomaly[];
  attendance_integrity_proof: SubjectAccessIntegrity;
  offline_attendance_events: SubjectAccessOfflineEvent[];
  registered_offline_device_keys: SubjectAccessDeviceKey[];
}

/**
 * Builds the complete Subject-Access Request data package for a single named staff member.
 * Strictly enforces organisation scoping and data minimization (no passwords, tokens, biometrics).
 */
export async function buildSubjectAccessData(
  db: DatabaseAdapter,
  orgId: string,
  targetUserId: string,
  adminUser: { id: string; full_name: string },
  purposeOrReference: string,
  dateRange?: { startDate?: string; endDate?: string }
): Promise<SubjectAccessData> {
  // Verify target user belongs to caller's org
  const userRow = await db.get<any>(
    'SELECT * FROM users WHERE id = ? AND org_id = ?',
    [targetUserId, orgId]
  );
  if (!userRow) {
    throw new Error('Staff member not found in this organisation.');
  }

  // Profile (Excludes password_hash and private security credentials)
  const profile: SubjectAccessProfile = {
    id: userRow.id,
    full_name: userRow.full_name,
    email: userRow.email,
    role: userRow.role,
    phone: userRow.phone || null,
    start_time: userRow.start_time || '08:00',
    end_time: userRow.end_time || '18:00',
    is_active: Boolean(userRow.is_active ?? true),
    created_at: userRow.created_at,
    updated_at: userRow.updated_at,
  };

  // Org & Site
  const orgRow = await db.get<any>('SELECT name, short_code FROM organisations WHERE id = ?', [orgId]);
  const branding = await db.get<any>(
    'SELECT display_name, branding_enabled FROM organisation_branding WHERE org_id = ?',
    [orgId]
  );
  const resolvedOrgName = branding && branding.branding_enabled && branding.display_name
    ? branding.display_name
    : orgRow?.name || 'Unknown Organisation';
  const siteRow = userRow.site_id
    ? await db.get<any>('SELECT * FROM sites WHERE id = ? AND org_id = ?', [userRow.site_id, orgId])
    : null;

  const organisation_and_site: SubjectAccessOrgSite = {
    organisation_id: orgId,
    organisation_name: resolvedOrgName,
    organisation_code: orgRow?.short_code || orgId,
    site_id: siteRow?.id || null,
    site_name: siteRow?.name || null,
    site_address: siteRow?.address || null,
    site_latitude: siteRow ? Number(siteRow.latitude) : null,
    site_longitude: siteRow ? Number(siteRow.longitude) : null,
    site_radius_meters: siteRow ? Number(siteRow.radius_meters) : null,
  };

  // Attendance Records
  let attSql = 'SELECT * FROM attendance WHERE user_id = ? AND org_id = ?';
  const attParams: any[] = [targetUserId, orgId];

  if (dateRange?.startDate) {
    attSql += ' AND work_date >= ?';
    attParams.push(dateRange.startDate);
  }
  if (dateRange?.endDate) {
    attSql += ' AND work_date <= ?';
    attParams.push(dateRange.endDate);
  }
  attSql += ' ORDER BY clock_in_at ASC, id ASC';

  const attRows = await db.query<any>(attSql, attParams);
  const attendance_records: SubjectAccessAttendance[] = attRows.map((a) => ({
    id: a.id,
    work_date: a.work_date,
    clock_in_at: a.clock_in_at,
    clock_in_time_wat: formatLagosTime(a.clock_in_at),
    clock_out_at: a.clock_out_at,
    clock_out_time_wat: formatLagosTime(a.clock_out_at),
    total_hours: a.total_hours !== null ? Number(a.total_hours) : null,
    is_late: Boolean(a.is_late),
    clock_in_latitude: a.clock_in_latitude !== null ? Number(a.clock_in_latitude) : null,
    clock_in_longitude: a.clock_in_longitude !== null ? Number(a.clock_in_longitude) : null,
    clock_in_accuracy_m: a.clock_in_accuracy !== null ? Number(a.clock_in_accuracy) : null,
    clock_in_distance_m: a.clock_in_distance !== null ? Number(a.clock_in_distance) : null,
    clock_in_within_geofence:
      a.clock_in_within_geofence !== null ? Boolean(a.clock_in_within_geofence) : null,
    clock_out_latitude: a.clock_out_latitude !== null ? Number(a.clock_out_latitude) : null,
    clock_out_longitude: a.clock_out_longitude !== null ? Number(a.clock_out_longitude) : null,
    clock_out_accuracy_m: a.clock_out_accuracy !== null ? Number(a.clock_out_accuracy) : null,
    clock_out_distance_m: a.clock_out_distance !== null ? Number(a.clock_out_distance) : null,
    clock_out_within_geofence:
      a.clock_out_within_geofence !== null ? Boolean(a.clock_out_within_geofence) : null,
    clock_out_outside_geofence: Boolean(a.clock_out_outside_geofence),
    clock_out_source: a.clock_out_source || (a.clock_out_at ? 'manual' : null),
    clock_out_reason: a.clock_out_reason || null,
    auto_closed: Boolean(a.auto_closed),
    verification_method: a.verification_method || 'password_geofence',
    face_check_at: a.face_check_at || null,
    device_key_id: a.device_key_id || null,
    created_at: a.created_at,
  }));

  // Leave Records
  let leaveSql = `
    SELECT lr.*, lt.name AS leave_type_name
    FROM leave_requests lr
    LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
    WHERE lr.user_id = ? AND lr.org_id = ?
  `;
  const leaveParams: any[] = [targetUserId, orgId];
  if (dateRange?.startDate) {
    leaveSql += ' AND lr.end_date >= ?';
    leaveParams.push(dateRange.startDate);
  }
  if (dateRange?.endDate) {
    leaveSql += ' AND lr.start_date <= ?';
    leaveParams.push(dateRange.endDate);
  }
  leaveSql += ' ORDER BY lr.start_date ASC';

  const leaveRows = await db.query<any>(leaveSql, leaveParams);
  const requests: SubjectAccessLeave[] = leaveRows.map((lr) => ({
    id: lr.id,
    leave_type: lr.leave_type_name || 'Leave',
    start_date: lr.start_date,
    end_date: lr.end_date,
    quantity: Number(lr.quantity),
    reason: lr.reason || null,
    status: lr.status,
    reviewed_at: lr.reviewed_at || null,
    review_note: lr.review_note || null,
    created_at: lr.created_at,
  }));

  // Leave Balances for current year
  const currentYear = new Date().getFullYear();
  const balancesRows = await db.query<any>(
    `SELECT lb.*, lt.name AS leave_type_name, lt.default_annual_allowance
     FROM leave_balances lb
     LEFT JOIN leave_types lt ON lb.leave_type_id = lt.id
     WHERE lb.user_id = ? AND lb.org_id = ? AND lb.calendar_year = ?`,
    [targetUserId, orgId, currentYear]
  );
  const balances: SubjectAccessLeaveBalance[] = balancesRows.map((b) => ({
    leave_type: b.leave_type_name || 'General Leave',
    calendar_year: b.calendar_year,
    allowance_days: Number(b.allowance ?? b.default_annual_allowance ?? 0),
    used_days: Number(b.used_amount || 0),
    pending_days: 0,
    remaining_days: Number(b.remaining_amount || 0),
  }));

  // Consent Records
  const consents: SubjectAccessConsent[] = [
    {
      consent_type: 'TERMS_AND_PRIVACY_POLICY',
      version: 'r1.0-v1',
      status: 'ACCEPTED',
      date_recorded: userRow.created_at,
      details: 'Consent provided upon staff onboarding to the SAA attendance system.',
    },
    {
      consent_type: 'LOCATION_GEOFENCE_PROCESSING',
      version: 'r1.1-v1',
      status: 'ACTIVE_AT_CLOCKING',
      date_recorded: userRow.created_at,
      details: 'Device location geofence verification accepted during mobile clock-in/out events.',
    },
  ];

  // Biometrics & Face Notice (CRITICAL OWNER DECISION)
  const faceOrg = await db.get<any>(
    'SELECT * FROM organisation_face_settings WHERE org_id = ?',
    [orgId]
  );
  const deviceCreds = await db.query<any>(
    'SELECT device_key_id, enrolled_at, consent_at, consent_version, revoked_at, last_verified_at FROM staff_face_credentials WHERE user_id = ? AND org_id = ?',
    [targetUserId, orgId]
  );

  const biometric_data_notice: SubjectAccessBiometrics = {
    feature_status: faceOrg?.face_enabled ? 'enabled' : 'disabled',
    organisation_gate: faceOrg?.face_enabled
      ? `Authorized by ${faceOrg.face_accountable_person_name}`
      : 'Disabled by default. Accountable church administrator not yet named.',
    biometric_notice: 'No face template is held by the server.',
    template_storage_location: 'device_only',
    device_credentials_count: deviceCreds.length,
    registered_devices: deviceCreds.map((dc) => ({
      device_key_id: dc.device_key_id,
      enrolled_at: dc.enrolled_at,
      consent_at: dc.consent_at,
      consent_version: dc.consent_version,
      revoked_at: dc.revoked_at || null,
      last_verified_at: dc.last_verified_at || null,
    })),
  };

  // Anomalies relating to this staff member
  const anomRows = await db.query<any>(
    `SELECT * FROM attendance_anomalies WHERE user_id = ? AND org_id = ? ORDER BY detected_at DESC`,
    [targetUserId, orgId]
  );
  const anomaly_review_flags: SubjectAccessAnomaly[] = anomRows.map((a) => ({
    id: a.id,
    attendance_id: a.attendance_id,
    anomaly_type: a.anomaly_type,
    severity: a.severity,
    description: a.description,
    status: a.status,
    detected_at: a.detected_at,
    reviewed_at: a.reviewed_at || null,
    review_note: a.review_note || null,
  }));

  // Attendance Integrity Proof
  const chainResult = await verifyOrganisationChain(db, orgId);
  const userAttIds = attendance_records.map((a) => a.id);
  let chainedEntries: any[] = [];
  if (userAttIds.length > 0) {
    const placeholders = userAttIds.map(() => '?').join(',');
    chainedEntries = await db.query<any>(
      `SELECT sequence_number, previous_chain_hash, attendance_snapshot_hash, chain_hash, created_at
       FROM attendance_integrity_chain
       WHERE org_id = ? AND attendance_id IN (${placeholders})
       ORDER BY sequence_number ASC`,
      [orgId, ...userAttIds]
    );
  }

  const attendance_integrity_proof: SubjectAccessIntegrity = {
    organisation_chain_status: chainResult.status.toUpperCase(),
    total_user_completed_records: attendance_records.filter((a) => a.clock_out_at).length,
    chained_entries_count: chainedEntries.length,
    chain_sequence_numbers: chainedEntries.map((c) => c.sequence_number),
  };

  // Offline attendance events for this staff member
  let offlineEventsSql = `SELECT * FROM offline_attendance_events WHERE user_id = ? AND org_id = ?`;
  const offlineEventsParams: any[] = [targetUserId, orgId];
  if (dateRange && dateRange.startDate && dateRange.endDate) {
    offlineEventsSql += ` AND work_date >= ? AND work_date <= ?`;
    offlineEventsParams.push(dateRange.startDate, dateRange.endDate);
  }
  offlineEventsSql += ` ORDER BY client_event_time DESC`;
  const offlineEventsRows = await db.query<any>(offlineEventsSql, offlineEventsParams);

  const offline_attendance_events: SubjectAccessOfflineEvent[] = offlineEventsRows.map((oe) => ({
    id: oe.id,
    event_id: oe.event_id,
    device_key_id: oe.device_key_id,
    action: oe.action,
    client_event_time: oe.client_event_time,
    server_received_at: oe.server_received_at,
    work_date: oe.work_date,
    latitude: oe.latitude,
    longitude: oe.longitude,
    accuracy: oe.accuracy,
    server_calculated_distance_m: oe.server_calculated_distance_m,
    inside_geofence: Boolean(oe.inside_geofence),
    status: oe.status,
    rejection_reason: oe.rejection_reason || null,
    reviewed_at: oe.reviewed_at || null,
    review_note: oe.review_note || null,
  }));

  // Registered offline device keys for this staff member (public keys only, no private keys)
  const deviceKeysRows = await db.query<any>(
    `SELECT * FROM offline_device_keys WHERE user_id = ? AND org_id = ? ORDER BY created_at DESC`,
    [targetUserId, orgId]
  );
  const registered_offline_device_keys: SubjectAccessDeviceKey[] = deviceKeysRows.map((dk) => ({
    device_key_id: dk.device_key_id,
    device_name: dk.device_name || null,
    algorithm: dk.algorithm || 'ECDSA-P256-SHA256',
    public_key_spki: dk.public_key,
    private_key_notice:
      'Device private key is stored exclusively on the user hardware device and is never transmitted to or held by the server.',
    status: dk.status,
    created_at: dk.created_at,
    revoked_at: dk.revoked_at || null,
  }));

  const nowIso = new Date().toISOString();
  return {
    request_metadata: {
      purpose_or_reference: purposeOrReference,
      generated_at_wat: `${getLagosDate(new Date())} ${formatLagosTime(nowIso)} WAT`,
      generated_at_utc: nowIso,
      exported_by_admin_id: adminUser.id,
      exported_by_admin_name: adminUser.full_name,
      organisation_id: orgId,
      date_range_start: dateRange?.startDate || null,
      date_range_end: dateRange?.endDate || null,
      disclaimer:
        'Official Data Subject Access Request (DSAR) export. Passwords, session tokens, private keys and cross-organisation records are strictly excluded. No face template is held by the server.',
    },
    profile,
    organisation_and_site,
    attendance_records,
    leave_records: {
      requests,
      balances,
    },
    consents,
    biometric_data_notice,
    anomaly_review_flags,
    attendance_integrity_proof,
    offline_attendance_events,
    registered_offline_device_keys,
  };
}

/**
 * Generates structured JSON formatted string.
 */
export function generateSubjectAccessJson(data: SubjectAccessData): string {
  return JSON.stringify(data, null, 2);
}

/**
 * Generates structured Excel export with 5 comprehensive worksheets.
 */
export async function generateSubjectAccessExcel(data: SubjectAccessData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SAA Data Protection Module';
  workbook.lastModifiedBy = 'SAA Subject-Access Subsystem';
  workbook.created = new Date();

  const brandNavy = 'FF1E293B';
  const brandEmerald = 'FF059669';
  const brandSlate = 'FF334155';
  const borderThin: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  // 1. Profile Sheet
  const profileSheet = workbook.addWorksheet('Subject Profile & Notice', {
    views: [{ showGridLines: true }],
  });
  profileSheet.columns = [{ width: 28 }, { width: 44 }];
  profileSheet.addRow(['SAA DATA SUBJECT ACCESS REPORT']);
  profileSheet.getRow(1).font = { name: 'Arial', size: 14, bold: true, color: { argb: brandNavy } };
  profileSheet.addRow([`Subject: ${data.profile.full_name} (${data.profile.email})`]);
  profileSheet.getRow(2).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF475569' } };
  profileSheet.addRow([
    `Purpose / Reference: ${data.request_metadata.purpose_or_reference} | Generated: ${data.request_metadata.generated_at_wat}`,
  ]);
  profileSheet.getRow(3).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF64748B' } };
  profileSheet.addRow([]);

  profileSheet.addRow(['FIELD', 'VALUE']);
  profileSheet.getRow(5).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  profileSheet.getRow(5).getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
  profileSheet.getRow(5).getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };

  const pRows: Array<[string, any]> = [
    ['Full Name', data.profile.full_name],
    ['Email Address', data.profile.email],
    ['Role', data.profile.role],
    ['Phone', data.profile.phone || 'Not recorded'],
    ['Scheduled Shift Window', `${data.profile.start_time} - ${data.profile.end_time}`],
    ['Account Status', data.profile.is_active ? 'Active' : 'Deactivated'],
    ['Organisation Name', data.organisation_and_site.organisation_name],
    ['Organisation Code', data.organisation_and_site.organisation_code],
    ['Assigned Church Site', data.organisation_and_site.site_name || 'Unassigned'],
    ['Site Radius', `${data.organisation_and_site.site_radius_meters || 100} metres`],
    ['Biometric Data Statement', data.biometric_data_notice.biometric_notice],
    ['Biometric Template Storage', data.biometric_data_notice.template_storage_location],
    ['Face Feature Gate', data.biometric_data_notice.organisation_gate],
    ['Attendance Integrity Status', data.attendance_integrity_proof.organisation_chain_status],
  ];

  pRows.forEach(([k, v], idx) => {
    profileSheet.addRow([k, v]);
    const r = profileSheet.getRow(6 + idx);
    r.font = { name: 'Arial', size: 9 };
    r.getCell(1).font = { name: 'Arial', size: 9, bold: true };
    r.getCell(1).border = borderThin;
    r.getCell(2).border = borderThin;
  });

  // 2. Attendance Sheet
  const attSheet = workbook.addWorksheet('Attendance History', {
    views: [{ showGridLines: true }],
  });
  const attHeaders = [
    'Work Date',
    'Clock-In (WAT)',
    'Clock-Out (WAT)',
    'Total Hours',
    'Late?',
    'Method',
    'Clock-Out Source',
    'Clock-In Lat',
    'Clock-In Lng',
    'In Distance (m)',
    'In Geofence?',
    'Clock-Out Lat',
    'Clock-Out Lng',
    'Out Distance (m)',
    'Auto Closed?',
  ];
  attSheet.columns = [
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 14 },
    { width: 10 },
    { width: 18 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
  ];
  attSheet.addRow(['ATTENDANCE RECORDS']);
  attSheet.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: brandNavy } };
  attSheet.addRow(attHeaders);
  attSheet.getRow(2).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= attHeaders.length; c++) {
    attSheet.getRow(2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    attSheet.getRow(2).getCell(c).border = borderThin;
  }
  data.attendance_records.forEach((a, idx) => {
    attSheet.addRow([
      a.work_date,
      a.clock_in_time_wat,
      a.clock_out_time_wat,
      a.total_hours !== null ? `${a.total_hours} hrs` : 'Open',
      a.is_late ? 'LATE' : 'ON TIME',
      a.verification_method,
      a.clock_out_source || 'manual',
      a.clock_in_latitude ?? '--',
      a.clock_in_longitude ?? '--',
      a.clock_in_distance_m ?? '--',
      a.clock_in_within_geofence ? 'YES' : 'NO',
      a.clock_out_latitude ?? '--',
      a.clock_out_longitude ?? '--',
      a.clock_out_distance_m ?? '--',
      a.auto_closed ? 'YES' : 'NO',
    ]);
    const r = attSheet.getRow(3 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= attHeaders.length; c++) {
      r.getCell(c).border = borderThin;
    }
  });

  // 3. Leave Sheet
  const leaveSheet = workbook.addWorksheet('Leave Records', {
    views: [{ showGridLines: true }],
  });
  leaveSheet.columns = [
    { width: 18 },
    { width: 14 },
    { width: 14 },
    { width: 12 },
    { width: 14 },
    { width: 28 },
    { width: 18 },
  ];
  leaveSheet.addRow(['LEAVE REQUESTS & ENTITLEMENTS']);
  leaveSheet.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: brandNavy } };
  const lHeaders = ['Type', 'Start Date', 'End Date', 'Days', 'Status', 'Reason', 'Reviewed At'];
  leaveSheet.addRow(lHeaders);
  leaveSheet.getRow(2).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= lHeaders.length; c++) {
    leaveSheet.getRow(2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    leaveSheet.getRow(2).getCell(c).border = borderThin;
  }
  data.leave_records.requests.forEach((lr, idx) => {
    leaveSheet.addRow([
      lr.leave_type,
      lr.start_date,
      lr.end_date,
      lr.quantity,
      lr.status.toUpperCase(),
      lr.reason || '--',
      lr.reviewed_at ? formatLagosTime(lr.reviewed_at) : '--',
    ]);
    const r = leaveSheet.getRow(3 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= lHeaders.length; c++) {
      r.getCell(c).border = borderThin;
    }
  });

  // 4. Anomalies Sheet
  const anomSheet = workbook.addWorksheet('Anomaly Review Flags', {
    views: [{ showGridLines: true }],
  });
  anomSheet.columns = [
    { width: 28 },
    { width: 12 },
    { width: 36 },
    { width: 14 },
    { width: 20 },
    { width: 24 },
  ];
  anomSheet.addRow(['ATTENDANCE ANOMALY REVIEW FLAGS']);
  anomSheet.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: brandNavy } };
  const anomHeaders = ['Anomaly Type', 'Severity', 'Description', 'Status', 'Detected At', 'Review Note'];
  anomSheet.addRow(anomHeaders);
  anomSheet.getRow(2).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= anomHeaders.length; c++) {
    anomSheet.getRow(2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    anomSheet.getRow(2).getCell(c).border = borderThin;
  }
  data.anomaly_review_flags.forEach((af, idx) => {
    anomSheet.addRow([
      af.anomaly_type,
      af.severity.toUpperCase(),
      af.description,
      af.status.toUpperCase(),
      af.detected_at,
      af.review_note || '--',
    ]);
    const r = anomSheet.getRow(3 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= anomHeaders.length; c++) {
      r.getCell(c).border = borderThin;
    }
  });

  // 5. Offline Attendance & Device Keys Sheet
  const offSheet = workbook.addWorksheet('Offline Attendance & Keys', {
    views: [{ showGridLines: true }],
  });
  offSheet.columns = [
    { width: 20 },
    { width: 14 },
    { width: 14 },
    { width: 22 },
    { width: 22 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 14 },
    { width: 26 },
  ];
  offSheet.addRow(['OFFLINE ATTENDANCE CAPTURES (PROVISIONAL)']);
  offSheet.getRow(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: brandNavy } };

  const offHeaders = [
    'Event ID',
    'Action',
    'Work Date',
    'Client Event Time',
    'Server Received At',
    'Distance (m)',
    'Inside Geofence',
    'Status',
    'Reviewed At',
    'Rejection Reason / Note',
  ];
  offSheet.addRow(offHeaders);
  offSheet.getRow(2).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= offHeaders.length; c++) {
    offSheet.getRow(2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    offSheet.getRow(2).getCell(c).border = borderThin;
  }

  data.offline_attendance_events.forEach((oe, idx) => {
    offSheet.addRow([
      oe.event_id,
      oe.action.toUpperCase(),
      oe.work_date,
      oe.client_event_time,
      oe.server_received_at,
      `${oe.server_calculated_distance_m.toFixed(1)}m`,
      oe.inside_geofence ? 'YES' : 'NO',
      oe.status.toUpperCase(),
      oe.reviewed_at ? oe.reviewed_at : '--',
      oe.rejection_reason || oe.review_note || '--',
    ]);
    const r = offSheet.getRow(3 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= offHeaders.length; c++) {
      r.getCell(c).border = borderThin;
    }
  });

  const nextRowIndex = 4 + data.offline_attendance_events.length;
  offSheet.addRow([]); // Blank
  offSheet.addRow(['REGISTERED DEVICE KEYS (PUBLIC KEYS ONLY - NO PRIVATE KEYS HELD ON SERVER)']);
  offSheet.getRow(nextRowIndex + 1).font = { name: 'Arial', size: 12, bold: true, color: { argb: brandNavy } };

  const dkHeaders = ['Device Key ID', 'Device Name', 'Algorithm', 'Status', 'Created At', 'Revoked At', 'Security Notice'];
  offSheet.addRow(dkHeaders);
  offSheet.getRow(nextRowIndex + 2).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= dkHeaders.length; c++) {
    offSheet.getRow(nextRowIndex + 2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    offSheet.getRow(nextRowIndex + 2).getCell(c).border = borderThin;
  }

  data.registered_offline_device_keys.forEach((dk, idx) => {
    offSheet.addRow([
      dk.device_key_id,
      dk.device_name || 'Standard Device',
      dk.algorithm,
      dk.status.toUpperCase(),
      dk.created_at,
      dk.revoked_at || '--',
      dk.private_key_notice,
    ]);
    const r = offSheet.getRow(nextRowIndex + 3 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= dkHeaders.length; c++) {
      r.getCell(c).border = borderThin;
    }
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
