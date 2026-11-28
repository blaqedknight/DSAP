export type UserRole = 'superadmin' | 'admin' | 'staff';

export interface Organisation {
  id: string;
  name: string;
  short_code: string;
  is_active: number;
  created_at: string;
  active_users_count?: number;
}

export interface User {
  id: string;
  org_id?: string | null;
  org_short_code?: string | null;
  org_name?: string | null;
  full_name: string;
  email: string;
  role: UserRole;
  site_id: string | null;
  is_active: number;
  working_days: string[];
  start_time: string;
  end_time?: string;
  grace_minutes: number;
  consent_at?: string | null;
  consent_version?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Site {
  id: string;
  org_id?: string | null;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  created_at: string;
  updated_at: string;
}

export interface HealthResponse {
  app: string;
  round: string;
  build: string;
  timestamp: string;
  db: 'ok' | 'error';
  storage_mode?: 'persistent-mount' | 'external-db' | 'dev-sqlite' | 'none';
}

export interface AttendanceRecord {
  id: string;
  user_id: string;
  site_id: string;
  site_name?: string;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  clock_in_latitude: number;
  clock_in_longitude: number;
  clock_in_accuracy_m: number;
  clock_in_within_geofence: number;
  clock_in_distance_m?: number | null;
  clock_out_latitude?: number | null;
  clock_out_longitude?: number | null;
  clock_out_accuracy_m?: number | null;
  clock_out_within_geofence?: number | null;
  clock_out_distance_m?: number | null;
  clock_out_source?: 'manual' | 'auto_geofence' | 'auto_shift_close' | string | null;
  clock_out_reason?: 'manual_staff_action' | 'sustained_geofence_exit' | 'scheduled_shift_end' | string | null;
  auto_closed?: number | boolean | null;
  total_hours: number | null;
  created_at: string;
  staff_name?: string;
  staff_email?: string;
}

export interface LocationCheckResult {
  inside: boolean;
  distance_m: number;
  accuracy_m: number;
  message: string;
}

export interface ReportShiftDetail {
  id: string;
  user_id: string;
  staff_name: string;
  staff_email: string;
  work_date: string;
  clock_in_at: string | null;
  clock_in_time: string;
  clock_out_at: string | null;
  clock_out_time: string;
  total_hours: number | null;
  is_late: boolean;
  clock_in_within_geofence: boolean | null;
  clock_in_distance_m: number | null;
  clock_out_within_geofence: boolean | null;
  clock_out_distance_m: number | null;
  clock_out_outside_geofence: boolean;
  clock_out_source?: string | null;
  clock_out_reason?: string | null;
  auto_closed?: boolean | null;
  clock_out_accuracy_m?: number | null;
}

export interface ReportStaffSummary {
  user_id: string;
  staff_name: string;
  staff_email: string;
  days_scheduled: number;
  days_present: number;
  days_late: number;
  days_absent: number;
  days_expected: number;
  days_on_leave?: number;
  total_hours: number;
}

export interface ReportRosterRow {
  user_id: string;
  staff_name: string;
  staff_email: string;
  scheduled_start_time: string;
  start_time: string;
  grace_minutes: number;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXPECTED' | 'ON LEAVE';
  leave_type?: string | null;
  currently_checked_in: boolean;
  clock_in_at: string | null;
  clock_in_time: string;
  clock_out_at: string | null;
  clock_out_time: string;
  total_hours: number | null;
  is_late: boolean;
  clock_out_outside_geofence: boolean;
  clock_in_within_geofence: boolean | null;
  clock_in_distance_m: number | null;
  clock_out_within_geofence: boolean | null;
  clock_out_distance_m: number | null;
  clock_out_source?: string | null;
  clock_out_reason?: string | null;
  auto_closed?: boolean | null;
  clock_out_accuracy_m?: number | null;
}

export interface ReportLeaveRecord {
  id: string;
  user_id: string;
  staff_name: string;
  staff_email: string;
  leave_type_id: string;
  leave_type_name: string;
  start_date: string;
  end_date: string;
  quantity: number;
  reason?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
}

export interface ReportResponse {
  ok: boolean;
  period: 'daily' | 'weekly' | 'monthly';
  period_label: string;
  anchor: string;
  start_date: string;
  end_date: string;
  generated_at: string;
  generated_at_lagos: string;
  summary: {
    total_staff: number;
    total_shifts: number;
    total_hours: number;
    days_scheduled: number;
    days_present: number;
    days_late: number;
    days_absent: number;
    days_expected: number;
    days_on_leave?: number;
    per_staff: ReportStaffSummary[];
  };
  roster?: ReportRosterRow[];
  details: ReportShiftDetail[];
  leaves?: ReportLeaveRecord[];
}

export interface OrganisationLeaveSettings {
  org_id: string;
  leave_unit: 'full_day';
  created_at: string;
  updated_at: string;
}

export interface LeaveType {
  id: string;
  org_id: string;
  name: string;
  description?: string | null;
  active: number;
  default_annual_allowance: number;
  created_at: string;
  updated_at: string;
}

export interface LeaveBalance {
  id: string;
  org_id: string;
  user_id: string;
  user_name?: string;
  user_email?: string;
  leave_type_id: string;
  leave_type_name?: string;
  calendar_year: number;
  allowance: number;
  used_amount: number;
  remaining_amount: number;
  created_at: string;
  updated_at: string;
}

export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveRequest {
  id: string;
  org_id: string;
  user_id: string;
  user_name?: string;
  user_email?: string;
  leave_type_id: string;
  leave_type_name?: string;
  start_date: string;
  end_date: string;
  quantity: number;
  reason?: string | null;
  status: LeaveRequestStatus;
  created_by: string;
  created_by_name?: string;
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganisationFaceSettings {
  org_id: string;
  face_enabled: boolean;
  face_accountable_person_name: string | null;
  face_policy_version: string;
  face_refusal_method: string;
  face_template_location: string;
  face_enabled_at?: string | null;
  face_enabled_by?: string | null;
}

export interface StaffFaceCredential {
  id?: string;
  user_id?: string;
  full_name?: string;
  email?: string;
  device_key_id: string;
  enrolled_at: string;
  consent_at: string;
  consent_version: string;
  revoked_at?: string | null;
  revocation_reason?: string | null;
  last_verified_at?: string | null;
  is_active?: boolean;
}

export type AnomalyType =
  | 'NEGATIVE_OR_ZERO_DURATION'
  | 'IMPOSSIBLE_TRAVEL'
  | 'RAPID_DUPLICATE_ATTENDANCE'
  | 'GEOLOCATION_INCONSISTENCY'
  | 'REPEATED_AUTO_CLOSE'
  | 'INTEGRITY_MISMATCH';

export type AnomalySeverity = 'low' | 'medium' | 'high' | 'critical';
export type AnomalyStatus = 'open' | 'acknowledged' | 'resolved' | 'dismissed';

export interface AttendanceAnomaly {
  id: string;
  org_id: string;
  attendance_id: string;
  user_id: string;
  staff_name?: string;
  staff_email?: string;
  reviewer_name?: string;
  work_date?: string;
  clock_in_at?: string;
  clock_out_at?: string | null;
  total_hours?: number | null;
  clock_out_source?: string | null;
  anomaly_type: AnomalyType;
  severity: AnomalySeverity;
  description: string;
  evidence_json: string;
  status: AnomalyStatus;
  detected_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface IntegrityVerificationResult {
  chain_status: 'intact' | 'broken';
  org_id: string;
  attendance_records_expected: number;
  chain_entries_count: number;
  last_verified_sequence: number;
  last_verified_timestamp: string | null;
  first_broken_sequence: number | null;
  missing_attendance_ids: string[];
  orphan_chain_entries: string[];
  snapshot_mismatches: Array<{
    sequence_number: number;
    attendance_id: string;
    expected_snapshot_hash: string;
    actual_snapshot_hash: string;
  }>;
  details: string;
  generated_at: string;
}

export interface AnomalySummary {
  org_id: string;
  total_anomalies: number;
  open_count: number;
  acknowledged_count: number;
  resolved_count: number;
  dismissed_count: number;
  by_severity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  by_type: Record<string, number>;
  auto_closed_count: number;
  flagged_attendance_count: number;
}

export interface PayrollSettingsState {
  org_id: string;
  overtime_enabled: boolean;
  overtime_threshold_hours: number | null;
  overtime_period: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExportAuditItem {
  id: string;
  org_id: string;
  exported_by: string;
  exported_by_name?: string;
  exported_by_email?: string;
  export_type: 'payroll' | 'subject_access';
  target_user_id?: string | null;
  target_user_name?: string | null;
  target_user_email?: string | null;
  format: 'xlsx' | 'csv' | 'json';
  purpose_or_reference?: string | null;
  date_range_start?: string | null;
  date_range_end?: string | null;
  record_count: number;
  file_hash: string;
  created_at: string;
}

export interface StaffDropdownItem {
  id: string;
  full_name: string;
  email: string;
  role: string;
  site_name?: string;
}

export interface OfflineSettingsState {
  org_id: string;
  offline_capture_enabled: boolean;
  offline_max_age_hours: number;
  offline_review_required: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfflineEventItem {
  id: string;
  org_id: string;
  user_id: string;
  staff_name?: string;
  staff_email?: string;
  staff_role?: string;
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
  inside_geofence: boolean | number;
  local_sequence_number: number;
  previous_local_event_id: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewer_name?: string;
  reviewed_at: string | null;
  review_note: string | null;
  attendance_id: string | null;
  created_at: string;
}

export interface OfflineDeviceKeyItem {
  id: string;
  org_id: string;
  user_id: string;
  staff_name?: string;
  staff_email?: string;
  staff_role?: string;
  device_key_id: string;
  public_key: string;
  algorithm: string;
  device_name: string | null;
  status: 'active' | 'revoked';
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
}

// SAA r2.7/r2.8 White-Label Organisation Branding & Tenant URL Foundation
export interface ColourPreset {
  id: string;
  name: string;
  primary: string;
  primary_contrast: string;
  accent: string;
  accent_contrast: string;
  page_bg: string;
  card_bg: string;
  card_border: string;
  body_text: string;
  muted_text: string;
  success: string;
  warning: string;
  error: string;
}

export interface OrganisationBranding {
  product_name?: string;
  org_id?: string;
  display_name?: string;
  organisation_name: string;
  short_code: string;
  public_slug?: string | null;
  public_host?: string | null;
  public_url_status?: string;
  canonical_url?: string;
  colour_preset: string;
  preset: ColourPreset;
  has_custom_logo: boolean;
  logo_url: string | null;
  logo_asset_id?: string | null;
  logo_updated_at?: string | null;
  branding_enabled: boolean;
  updated_by?: string | null;
  updated_by_name?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

