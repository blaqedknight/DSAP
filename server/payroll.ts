import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { DatabaseAdapter } from './db.js';
import {
  getLagosDate,
  formatLagosTime,
  getLagosWeekBounds,
  parseTimeToMinutes,
} from './geo.js';
import { verifyOrganisationChain } from './integrity.js';

export interface PayrollSettings {
  org_id: string;
  overtime_enabled: boolean;
  overtime_threshold_hours: number | null;
  overtime_period: string; // 'weekly'
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffPayrollDetail {
  user_id: string;
  staff_name: string;
  staff_email: string;
  staff_role: string;
  site: string;
  scheduled_working_days: number;
  scheduled_hours: number;
  present_days: number;
  late_days: number;
  absent_days: number;
  on_leave_days: number;
  leave_types_and_quantities: string;
  actual_worked_hours: number;
  overtime_hours: number | null;
  overtime_display: string;
  manual_clockout_count: number;
  auto_geofence_clockout_count: number;
  auto_scheduled_end_closure_count: number;
  offline_capture_count: number;
  pending_offline_count: number;
  offline_review_status: 'NONE' | 'PENDING_REVIEW' | 'APPROVED';
  anomaly_flag_count: number;
  integrity_chain_status: 'INTACT' | 'FLAGGED' | 'BROKEN';
}

export interface PayrollSummary {
  organisation_name: string;
  organisation_code: string;
  reporting_period: string;
  generated_at_wat: string;
  staff_count: number;
  scheduled_working_days: number;
  days_present: number;
  days_late: number;
  days_absent: number;
  days_on_leave: number;
  worked_hours: number;
  scheduled_hours: number;
  overtime_hours: number | null;
  overtime_display: string;
  overtime_formula: string;
  overtime_status_note: string;
  auto_geofence_clockout_count: number;
  auto_scheduled_end_closure_count: number;
  offline_capture_approved_count: number;
  offline_capture_pending_count: number;
  offline_inclusion_statement: string;
  open_anomaly_flag_count: number;
  chain_status: 'INTACT' | 'BROKEN';
}

export interface PayrollExportData {
  summary: PayrollSummary;
  details: StaffPayrollDetail[];
  settings: PayrollSettings;
  start_date: string;
  end_date: string;
}

/**
 * Fetch organisation payroll settings. Defaults to overtime_enabled=false, threshold=null.
 */
export async function getPayrollSettings(
  db: DatabaseAdapter,
  orgId: string
): Promise<PayrollSettings> {
  const row = await db.get<any>(
    'SELECT * FROM organisation_payroll_settings WHERE org_id = ?',
    [orgId]
  );
  if (!row) {
    const now = new Date().toISOString();
    return {
      org_id: orgId,
      overtime_enabled: false,
      overtime_threshold_hours: null,
      overtime_period: 'weekly',
      updated_by: null,
      created_at: now,
      updated_at: now,
    };
  }
  return {
    org_id: row.org_id,
    overtime_enabled: Boolean(row.overtime_enabled),
    overtime_threshold_hours:
      row.overtime_threshold_hours !== null && row.overtime_threshold_hours !== undefined
        ? Number(row.overtime_threshold_hours)
        : null,
    overtime_period: row.overtime_period || 'weekly',
    updated_by: row.updated_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Update organisation payroll settings.
 * Enforces strict boundary: No salary amounts, pay rates, tax, deductions, or payments.
 */
export async function updatePayrollSettings(
  db: DatabaseAdapter,
  orgId: string,
  settings: {
    overtime_enabled: boolean;
    overtime_threshold_hours?: number | null;
    overtime_period?: string;
    [key: string]: any;
  },
  updatedBy: string
): Promise<PayrollSettings> {
  // Disallowed compensation fields check
  const forbiddenFields = [
    'salary',
    'pay_rate',
    'hourly_rate',
    'tax',
    'deductions',
    'payment',
    'bank_account',
    'wages',
    'compensation',
  ];
  for (const forbidden of forbiddenFields) {
    if (settings[forbidden] !== undefined) {
      throw new Error(
        `Field "${forbidden}" is not permitted. Salary, pay rates, deductions, tax, and compensation are strictly out of scope.`
      );
    }
  }

  const overtimeEnabled = Boolean(settings.overtime_enabled);
  let thresholdHours: number | null = null;

  if (settings.overtime_threshold_hours !== undefined && settings.overtime_threshold_hours !== null) {
    const parsed = Number(settings.overtime_threshold_hours);
    if (isNaN(parsed) || parsed < 0 || parsed > 168) {
      throw new Error(
        'Overtime threshold hours must be a valid number between 0 and 168 hours per week.'
      );
    }
    thresholdHours = Number(parsed.toFixed(2));
  }

  const period = 'weekly'; // weekly is the supported first-release period
  const now = new Date().toISOString();

  const existing = await db.get(
    'SELECT org_id FROM organisation_payroll_settings WHERE org_id = ?',
    [orgId]
  );
  if (existing) {
    await db.run(
      `UPDATE organisation_payroll_settings
       SET overtime_enabled = ?,
           overtime_threshold_hours = ?,
           overtime_period = ?,
           updated_by = ?,
           updated_at = ?
       WHERE org_id = ?`,
      [overtimeEnabled ? 1 : 0, thresholdHours, period, updatedBy, now, orgId]
    );
  } else {
    await db.run(
      `INSERT INTO organisation_payroll_settings (
         org_id, overtime_enabled, overtime_threshold_hours, overtime_period,
         updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [orgId, overtimeEnabled ? 1 : 0, thresholdHours, period, updatedBy, now, now]
    );
  }

  return getPayrollSettings(db, orgId);
}

/**
 * Builds all data required for the Payroll-Ready Export.
 * Fully honours all owner decisions:
 * 1. Actual clocked hours
 * 2. Approved leave shown separately (never counted as worked hours, never counted as absence)
 * 3. Overtime configured by org admin only
 * 4. Zero money / salary calculation
 */
export async function buildPayrollExportData(
  db: DatabaseAdapter,
  orgId: string,
  startDate: string,
  endDate: string
): Promise<PayrollExportData> {
  const org = await db.get<any>('SELECT name, short_code FROM organisations WHERE id = ?', [orgId]);
  const branding = await db.get<any>(
    'SELECT display_name, branding_enabled FROM organisation_branding WHERE org_id = ?',
    [orgId]
  );
  const orgName = branding && branding.branding_enabled && branding.display_name
    ? branding.display_name
    : org?.name || 'Organisation';
  const orgCode = org?.short_code || orgId;

  const settings = await getPayrollSettings(db, orgId);
  const chainResult = await verifyOrganisationChain(db, orgId);
  const chainStatus: 'INTACT' | 'BROKEN' = chainResult.status === 'intact' ? 'INTACT' : 'BROKEN';

  // Fetch all staff users for this org (exclude superadmin)
  const staffUsers = await db.query<any>(
    `SELECT u.id, u.full_name, u.email, u.role, u.site_id, u.start_time, u.end_time,
            s.name AS site_name
     FROM users u
     LEFT JOIN sites s ON u.site_id = s.id
     WHERE u.org_id = ? AND u.role != 'superadmin'
     ORDER BY u.full_name ASC`,
    [orgId]
  );

  // Fetch all attendance records in range for this org
  const attendanceRows = await db.query<any>(
    `SELECT * FROM attendance
     WHERE org_id = ? AND work_date >= ? AND work_date <= ?
     ORDER BY clock_in_at ASC, id ASC`,
    [orgId, startDate, endDate]
  );

  // Fetch all approved leave records overlapping [startDate, endDate]
  const leaveRows = await db.query<any>(
    `SELECT lr.*, lt.name AS leave_type_name
     FROM leave_requests lr
     LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
     WHERE lr.org_id = ? AND lr.status = 'approved'
       AND lr.start_date <= ? AND lr.end_date >= ?
     ORDER BY lr.start_date ASC`,
    [orgId, endDate, startDate]
  );

  // Fetch anomalies for this org
  const anomalyRows = await db.query<any>(
    `SELECT * FROM attendance_anomalies WHERE org_id = ?`,
    [orgId]
  );
  const openAnomalies = anomalyRows.filter((a) => a.status === 'open');

  // Fetch offline events for this org in range
  const offlineEvents = await db.query<any>(
    `SELECT * FROM offline_attendance_events
     WHERE org_id = ? AND work_date >= ? AND work_date <= ?`,
    [orgId, startDate, endDate]
  );
  const pendingOfflineEvents = offlineEvents.filter((o) => o.status === 'pending');
  const approvedOfflineEvents = offlineEvents.filter((o) => o.status === 'approved');

  const pendingOfflineByUser = new Map<string, any[]>();
  for (const off of pendingOfflineEvents) {
    const list = pendingOfflineByUser.get(off.user_id) || [];
    list.push(off);
    pendingOfflineByUser.set(off.user_id, list);
  }

  // Compute all calendar days in [startDate, endDate]
  const calendarDays: string[] = [];
  const [sY, sM, sD] = startDate.split('-').map(Number);
  const [eY, eM, eD] = endDate.split('-').map(Number);
  let curDate = new Date(Date.UTC(sY, sM - 1, sD, 12, 0, 0));
  const finishDate = new Date(Date.UTC(eY, eM - 1, eD, 12, 0, 0));

  while (curDate <= finishDate) {
    calendarDays.push(curDate.toISOString().slice(0, 10));
    curDate = new Date(curDate.getTime() + 86400000);
  }

  // Pre-index attendance by userId
  const attByUser = new Map<string, any[]>();
  for (const att of attendanceRows) {
    const list = attByUser.get(att.user_id) || [];
    list.push(att);
    attByUser.set(att.user_id, list);
  }

  // Pre-index leaves by userId
  const leaveByUser = new Map<string, any[]>();
  for (const lr of leaveRows) {
    const list = leaveByUser.get(lr.user_id) || [];
    list.push(lr);
    leaveByUser.set(lr.user_id, list);
  }

  // Pre-index anomalies by userId and attendanceId
  const anomaliesByUser = new Map<string, any[]>();
  const anomaliesByAttId = new Map<string, any[]>();
  for (const anom of anomalyRows) {
    const uList = anomaliesByUser.get(anom.user_id) || [];
    uList.push(anom);
    anomaliesByUser.set(anom.user_id, uList);

    const aList = anomaliesByAttId.get(anom.attendance_id) || [];
    aList.push(anom);
    anomaliesByAttId.set(anom.attendance_id, aList);
  }

  // Overtime parameters
  const isOvertimeActive =
    settings.overtime_enabled &&
    settings.overtime_threshold_hours !== null &&
    settings.overtime_threshold_hours > 0;
  const threshold = isOvertimeActive ? settings.overtime_threshold_hours! : null;

  const staffDetails: StaffPayrollDetail[] = [];

  let totalScheduledDays = 0;
  let totalScheduledHours = 0;
  let totalDaysPresent = 0;
  let totalDaysLate = 0;
  let totalDaysAbsent = 0;
  let totalDaysOnLeave = 0;
  let totalWorkedHours = 0;
  let totalOvertimeHours = 0;
  let totalAutoGeofenceCount = 0;
  let totalAutoCloseCount = 0;

  for (const staff of staffUsers) {
    const userAtts = attByUser.get(staff.id) || [];
    const userLeaves = leaveByUser.get(staff.id) || [];
    const userAnomalies = anomaliesByUser.get(staff.id) || [];

    // Calculate scheduled daily hours for this staff (default 08:00 to 18:00 = 10 hrs or 8 hrs standard)
    const startTimeMins = parseTimeToMinutes(staff.start_time || '08:00');
    const endTimeMins = parseTimeToMinutes(staff.end_time || '18:00');
    const dailyScheduledHours = Math.max(0, Number(((endTimeMins - startTimeMins) / 60).toFixed(2)));

    // Set of work dates with attendance
    const presentDates = new Set<string>();
    let staffManualCount = 0;
    let staffAutoGeofenceCount = 0;
    let staffAutoCloseCount = 0;
    let staffLateCount = 0;
    let staffWorkedHours = 0;

    // Completed attendance records for weekly overtime calculation
    const completedRecordsByWeek = new Map<string, number>();

    for (const att of userAtts) {
      presentDates.add(att.work_date);
      if (att.is_late) {
        staffLateCount++;
      }

      const hours = Number(att.total_hours || 0);
      staffWorkedHours += hours;

      if (att.clock_out_source === 'auto_geofence') {
        staffAutoGeofenceCount++;
      } else if (att.clock_out_source === 'auto_shift_close' || att.auto_closed) {
        staffAutoCloseCount++;
      } else if (att.clock_out_at) {
        staffManualCount++;
      }

      // Group completed records by Lagos calendar week (Monday to Sunday)
      if (att.clock_out_at && hours > 0) {
        const weekKey = getLagosWeekBounds(att.work_date).startDate;
        const currentWeekHours = completedRecordsByWeek.get(weekKey) || 0;
        completedRecordsByWeek.set(weekKey, currentWeekHours + hours);
      }
    }

    // Set of dates on approved leave
    const leaveDates = new Set<string>();
    const leaveTypeCounts = new Map<string, number>();

    for (const lr of userLeaves) {
      const typeName = lr.leave_type_name || 'Leave';
      // Find overlap with calendarDays
      for (const d of calendarDays) {
        if (d >= lr.start_date && d <= lr.end_date) {
          leaveDates.add(d);
          const currentCount = leaveTypeCounts.get(typeName) || 0;
          leaveTypeCounts.set(typeName, currentCount + 1);
        }
      }
    }

    // Working days: weekdays (Monday to Friday) by standard church staff schedule
    let staffScheduledDays = 0;
    let staffAbsentDays = 0;

    for (const d of calendarDays) {
      const dt = new Date(`${d}T12:00:00+01:00`);
      const dayOfWeek = dt.getUTCDay(); // 0 is Sunday, 6 is Saturday
      const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;

      if (isWeekday) {
        staffScheduledDays++;
        const wasPresent = presentDates.has(d);
        const wasOnLeave = leaveDates.has(d);

        // OWNER DECISION: Approved leave must NOT be counted as absence!
        if (!wasPresent && !wasOnLeave) {
          staffAbsentDays++;
        }
      }
    }

    const staffScheduledHours = Number((staffScheduledDays * (dailyScheduledHours || 8)).toFixed(2));
    const onLeaveDaysCount = leaveDates.size;
    const presentDaysCount = presentDates.size;

    // Leave types and quantities string
    let leaveSummaryStr = 'None';
    if (leaveTypeCounts.size > 0) {
      const parts: string[] = [];
      leaveTypeCounts.forEach((count, name) => {
        parts.push(`${name}: ${count} day${count !== 1 ? 's' : ''}`);
      });
      leaveSummaryStr = parts.join(', ');
    }

    // Overtime calculation
    let staffOvertime: number | null = null;
    let overtimeDisplay = 'Overtime threshold not configured.';

    if (isOvertimeActive && threshold !== null) {
      let totalStaffOt = 0;
      completedRecordsByWeek.forEach((weekHours) => {
        if (weekHours > threshold) {
          totalStaffOt += weekHours - threshold;
        }
      });
      staffOvertime = Number(totalStaffOt.toFixed(2));
      overtimeDisplay = `${staffOvertime.toFixed(2)} hrs`;
      totalOvertimeHours += staffOvertime;
    } else {
      overtimeDisplay = 'Not configured';
    }

    // Integrity status for this staff member
    let staffIntegrityStatus: 'INTACT' | 'FLAGGED' | 'BROKEN' = 'INTACT';
    if (chainStatus === 'BROKEN') {
      staffIntegrityStatus = 'BROKEN';
    } else if (userAnomalies.length > 0) {
      staffIntegrityStatus = 'FLAGGED';
    }

    // Offline captures for this staff member
    const userPendingOffline = pendingOfflineByUser.get(staff.id) || [];
    const userApprovedOfflineCount = userAtts.filter(
      (a) => a.capture_mode === 'offline' || a.offline_event_id
    ).length;
    const userPendingOfflineCount = userPendingOffline.length;
    let staffOfflineReviewStatus: 'NONE' | 'PENDING_REVIEW' | 'APPROVED' = 'NONE';
    if (userPendingOfflineCount > 0) {
      staffOfflineReviewStatus = 'PENDING_REVIEW';
    } else if (userApprovedOfflineCount > 0) {
      staffOfflineReviewStatus = 'APPROVED';
    }

    staffDetails.push({
      user_id: staff.id,
      staff_name: staff.full_name,
      staff_email: staff.email,
      staff_role: staff.role,
      site: staff.site_name || 'Main Campus',
      scheduled_working_days: staffScheduledDays,
      scheduled_hours: staffScheduledHours,
      present_days: presentDaysCount,
      late_days: staffLateCount,
      absent_days: staffAbsentDays,
      on_leave_days: onLeaveDaysCount,
      leave_types_and_quantities: leaveSummaryStr,
      actual_worked_hours: Number(staffWorkedHours.toFixed(2)),
      overtime_hours: staffOvertime,
      overtime_display: overtimeDisplay,
      manual_clockout_count: staffManualCount,
      auto_geofence_clockout_count: staffAutoGeofenceCount,
      auto_scheduled_end_closure_count: staffAutoCloseCount,
      offline_capture_count: userApprovedOfflineCount,
      pending_offline_count: userPendingOfflineCount,
      offline_review_status: staffOfflineReviewStatus,
      anomaly_flag_count: userAnomalies.length,
      integrity_chain_status: staffIntegrityStatus,
    });

    totalScheduledDays += staffScheduledDays;
    totalScheduledHours += staffScheduledHours;
    totalDaysPresent += presentDaysCount;
    totalDaysLate += staffLateCount;
    totalDaysAbsent += staffAbsentDays;
    totalDaysOnLeave += onLeaveDaysCount;
    totalWorkedHours += staffWorkedHours;
    totalAutoGeofenceCount += staffAutoGeofenceCount;
    totalAutoCloseCount += staffAutoCloseCount;
  }

  const nowIso = new Date().toISOString();
  const generatedAtWat = `${getLagosDate(new Date())} ${formatLagosTime(nowIso)} WAT`;

  const overtimeFormula = isOvertimeActive
    ? `max(0, weekly_worked_hours - ${threshold})`
    : 'Not configured';

  const overtimeStatusNote = isOvertimeActive
    ? `Configured threshold: ${threshold} hrs/week (Weekly, WAT calendar week). Overtime calculated from completed records only. Approved leave is excluded from worked hours.`
    : 'Overtime threshold not configured.';

  const summary: PayrollSummary = {
    organisation_name: orgName,
    organisation_code: orgCode,
    reporting_period: `${startDate} to ${endDate}`,
    generated_at_wat: generatedAtWat,
    staff_count: staffUsers.length,
    scheduled_working_days: totalScheduledDays,
    days_present: totalDaysPresent,
    days_late: totalDaysLate,
    days_absent: totalDaysAbsent,
    days_on_leave: totalDaysOnLeave,
    worked_hours: Number(totalWorkedHours.toFixed(2)),
    scheduled_hours: Number(totalScheduledHours.toFixed(2)),
    overtime_hours: isOvertimeActive ? Number(totalOvertimeHours.toFixed(2)) : null,
    overtime_display: isOvertimeActive
      ? `${totalOvertimeHours.toFixed(2)} hrs`
      : 'Overtime threshold not configured.',
    overtime_formula: overtimeFormula,
    overtime_status_note: overtimeStatusNote,
    auto_geofence_clockout_count: totalAutoGeofenceCount,
    auto_scheduled_end_closure_count: totalAutoCloseCount,
    offline_capture_approved_count: approvedOfflineEvents.length,
    offline_capture_pending_count: pendingOfflineEvents.length,
    offline_inclusion_statement:
      'Pending offline events are excluded from payroll until approved by an administrator.',
    open_anomaly_flag_count: openAnomalies.length,
    chain_status: chainStatus,
  };

  return {
    summary,
    details: staffDetails,
    settings,
    start_date: startDate,
    end_date: endDate,
  };
}

/**
 * Generates the multi-sheet XLSX Payroll-Ready export.
 * Sheet 1: "Payroll Summary"
 * Sheet 2: "Staff Details"
 */
export async function generatePayrollExcel(data: PayrollExportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SAA Production System';
  workbook.lastModifiedBy = 'SAA Payroll Subsystem';
  workbook.created = new Date();
  workbook.modified = new Date();

  const brandNavy = 'FF1E293B';
  const brandEmerald = 'FF059669';
  const brandSlate = 'FF334155';
  const zebraBg = 'FFF8FAFC';
  const borderThin: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  // -------------------------------------------------------------
  // SHEET 1: PAYROLL SUMMARY
  // -------------------------------------------------------------
  const summarySheet = workbook.addWorksheet('Payroll Summary', {
    views: [{ showGridLines: true }],
  });

  summarySheet.columns = [
    { width: 34 },
    { width: 38 },
    { width: 20 },
  ];

  // Title Banner
  summarySheet.addRow(['SAA PAYROLL-READY ATTENDANCE SUMMARY']);
  const titleRow = summarySheet.getRow(1);
  titleRow.font = { name: 'Arial', size: 16, bold: true, color: { argb: brandNavy } };

  summarySheet.addRow([
    `Organisation: ${data.summary.organisation_name} (${data.summary.organisation_code})`,
  ]);
  summarySheet.getRow(2).font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF475569' } };

  summarySheet.addRow([
    `Reporting Period: ${data.summary.reporting_period} | Generated: ${data.summary.generated_at_wat}`,
  ]);
  summarySheet.getRow(3).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF64748B' } };

  summarySheet.addRow([]); // Blank

  // Overtime Banner
  summarySheet.addRow(['OVERTIME POLICY & FORMULA CONFIGURATION']);
  summarySheet.getRow(5).font = { name: 'Arial', size: 11, bold: true, color: { argb: brandEmerald } };

  summarySheet.addRow(['Overtime Status', data.summary.overtime_status_note]);
  summarySheet.addRow(['Formula', data.summary.overtime_formula]);
  summarySheet.addRow(['Integrity Chain Status', data.summary.chain_status]);

  for (let r = 6; r <= 8; r++) {
    const row = summarySheet.getRow(r);
    row.font = { name: 'Arial', size: 9 };
    row.getCell(1).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    row.getCell(1).border = borderThin;
    row.getCell(2).border = borderThin;
  }

  summarySheet.addRow([]); // Blank

  // Executive Metric Table
  summarySheet.addRow(['METRIC SUMMARY', 'VALUE']);
  const metricHeaderRow = summarySheet.getRow(10);
  metricHeaderRow.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  metricHeaderRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
  metricHeaderRow.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };

  const summaryMetrics: Array<[string, any]> = [
    ['Total Staff Count', data.summary.staff_count],
    ['Total Scheduled Working Days', data.summary.scheduled_working_days],
    ['Total Days Present', data.summary.days_present],
    ['Total Days Late', data.summary.days_late],
    ['Total Days Absent (Excl. Approved Leave)', data.summary.days_absent],
    ['Total Days On Approved Leave', data.summary.days_on_leave],
    ['Total Actual Worked Hours', `${data.summary.worked_hours.toFixed(2)} hrs`],
    ['Total Scheduled Hours', `${data.summary.scheduled_hours.toFixed(2)} hrs`],
    ['Total Overtime Hours', data.summary.overtime_display],
    ['Automatic Geofence Clock-Outs', data.summary.auto_geofence_clockout_count],
    ['Automatic Shift-End Closures', data.summary.auto_scheduled_end_closure_count],
    ['Offline Captures (Approved)', data.summary.offline_capture_approved_count],
    ['Pending Offline Captures (Excluded)', data.summary.offline_capture_pending_count],
    ['Offline Exclusion Policy', data.summary.offline_inclusion_statement],
    ['Open Anomaly Review Flags', data.summary.open_anomaly_flag_count],
  ];

  summaryMetrics.forEach(([metric, val], idx) => {
    summarySheet.addRow([metric, val]);
    const r = summarySheet.getRow(11 + idx);
    r.font = { name: 'Arial', size: 9 };
    r.getCell(1).border = borderThin;
    r.getCell(2).border = borderThin;
    if (idx % 2 === 1) {
      r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      r.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
    }
  });

  // Footer Disclaimer
  const disclaimerIndex = 12 + summaryMetrics.length;
  summarySheet.addRow([]);
  summarySheet.addRow([
    'SAA Owner Decisions Compliance: Actual clocked hours only. Approved leave shown separately from worked hours. No salaries, pay rates, deductions, tax or payments calculated. Passwords, biometrics and credentials strictly excluded.',
  ]);
  const discRow = summarySheet.getRow(disclaimerIndex + 1);
  discRow.font = { name: 'Arial', size: 8, italic: true, color: { argb: 'FF94A3B8' } };

  // -------------------------------------------------------------
  // SHEET 2: PER-STAFF DETAIL
  // -------------------------------------------------------------
  const detailSheet = workbook.addWorksheet('Staff Details', {
    views: [{ showGridLines: true }],
  });

  const detailHeaders = [
    'Staff Name',
    'Staff Email',
    'Staff Role',
    'Site',
    'Scheduled Days',
    'Scheduled Hours',
    'Present Days',
    'Late Days',
    'Absent Days',
    'On-Leave Days',
    'Leave Types & Quantities',
    'Actual Worked Hours',
    'Overtime Hours',
    'Manual Clock-Outs',
    'Auto Geofence Clock-Outs',
    'Auto Shift-End Closures',
    'Offline Captures (Approved)',
    'Pending Offline (Excluded)',
    'Offline Review Status',
    'Anomaly Flags',
    'Integrity Status',
  ];

  detailSheet.columns = [
    { width: 24 }, // Staff Name
    { width: 28 }, // Staff Email
    { width: 14 }, // Staff Role
    { width: 20 }, // Site
    { width: 16 }, // Scheduled Days
    { width: 16 }, // Scheduled Hours
    { width: 14 }, // Present Days
    { width: 12 }, // Late Days
    { width: 14 }, // Absent Days
    { width: 14 }, // On-Leave Days
    { width: 30 }, // Leave Types & Quantities
    { width: 20 }, // Actual Worked Hours
    { width: 18 }, // Overtime Hours
    { width: 18 }, // Manual Clock-Outs
    { width: 24 }, // Auto Geofence
    { width: 24 }, // Auto Shift-End
    { width: 24 }, // Offline Captures (Approved)
    { width: 24 }, // Pending Offline (Excluded)
    { width: 20 }, // Offline Review Status
    { width: 16 }, // Anomaly Flags
    { width: 16 }, // Integrity Status
  ];

  detailSheet.addRow(['SAA PER-STAFF PAYROLL-READY ATTENDANCE DETAIL']);
  detailSheet.getRow(1).font = { name: 'Arial', size: 14, bold: true, color: { argb: brandNavy } };

  detailSheet.addRow([
    `Period: ${data.summary.reporting_period} | Org: ${data.summary.organisation_name} | Overtime: ${data.summary.overtime_status_note}`,
  ]);
  detailSheet.getRow(2).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF64748B' } };
  detailSheet.addRow([]); // Blank

  detailSheet.addRow(detailHeaders);
  const detHRow = detailSheet.getRow(4);
  detHRow.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  for (let c = 1; c <= detailHeaders.length; c++) {
    detHRow.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: brandSlate } };
    detHRow.getCell(c).border = borderThin;
  }

  data.details.forEach((staff, idx) => {
    detailSheet.addRow([
      staff.staff_name,
      staff.staff_email,
      staff.staff_role,
      staff.site,
      staff.scheduled_working_days,
      staff.scheduled_hours,
      staff.present_days,
      staff.late_days,
      staff.absent_days,
      staff.on_leave_days,
      staff.leave_types_and_quantities,
      staff.actual_worked_hours,
      staff.overtime_display,
      staff.manual_clockout_count,
      staff.auto_geofence_clockout_count,
      staff.auto_scheduled_end_closure_count,
      staff.offline_capture_count,
      staff.pending_offline_count,
      staff.offline_review_status,
      staff.anomaly_flag_count,
      staff.integrity_chain_status,
    ]);

    const r = detailSheet.getRow(5 + idx);
    r.font = { name: 'Arial', size: 9 };
    for (let c = 1; c <= detailHeaders.length; c++) {
      r.getCell(c).border = borderThin;
      if (idx % 2 === 1) {
        r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      }
    }

    // Color code Integrity Status (column 21)
    const statusCell = r.getCell(21);
    if (staff.integrity_chain_status === 'INTACT') {
      statusCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: brandEmerald } };
    } else if (staff.integrity_chain_status === 'FLAGGED') {
      statusCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFD97706' } };
    } else {
      statusCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFDC2626' } };
    }
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Escapes a single CSV field value per RFC 4180.
 */
function escapeCsv(val: any): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an RFC-4180 compliant CSV export.
 * Supports exporting summary, details, or both.
 */
export function generatePayrollCsv(
  data: PayrollExportData,
  type: 'summary' | 'details' | 'both' = 'both'
): string {
  const lines: string[] = [];

  if (type === 'summary' || type === 'both') {
    lines.push('=== SAA PAYROLL-READY ATTENDANCE SUMMARY ===');
    lines.push(`Organisation,${escapeCsv(data.summary.organisation_name)} (${escapeCsv(data.summary.organisation_code)})`);
    lines.push(`Reporting Period,${escapeCsv(data.summary.reporting_period)}`);
    lines.push(`Generated (WAT),${escapeCsv(data.summary.generated_at_wat)}`);
    lines.push(`Overtime Configuration,${escapeCsv(data.summary.overtime_status_note)}`);
    lines.push(`Overtime Formula,${escapeCsv(data.summary.overtime_formula)}`);
    lines.push(`Integrity Chain Status,${escapeCsv(data.summary.chain_status)}`);
    lines.push('');
    lines.push('Metric,Value');
    lines.push(`Staff Count,${data.summary.staff_count}`);
    lines.push(`Scheduled Working Days,${data.summary.scheduled_working_days}`);
    lines.push(`Days Present,${data.summary.days_present}`);
    lines.push(`Days Late,${data.summary.days_late}`);
    lines.push(`Days Absent (Excl. Approved Leave),${data.summary.days_absent}`);
    lines.push(`Days On Approved Leave,${data.summary.days_on_leave}`);
    lines.push(`Total Actual Worked Hours,${data.summary.worked_hours.toFixed(2)} hrs`);
    lines.push(`Total Scheduled Hours,${data.summary.scheduled_hours.toFixed(2)} hrs`);
    lines.push(`Total Overtime Hours,${escapeCsv(data.summary.overtime_display)}`);
    lines.push(`Automatic Geofence Clock-Outs,${data.summary.auto_geofence_clockout_count}`);
    lines.push(`Automatic Shift-End Closures,${data.summary.auto_scheduled_end_closure_count}`);
    lines.push(`Offline Captures (Approved),${data.summary.offline_capture_approved_count}`);
    lines.push(`Pending Offline Captures (Excluded),${data.summary.offline_capture_pending_count}`);
    lines.push(`Offline Exclusion Policy,${escapeCsv(data.summary.offline_inclusion_statement)}`);
    lines.push(`Open Anomaly Review Flags,${data.summary.open_anomaly_flag_count}`);
    lines.push('');
  }

  if (type === 'details' || type === 'both') {
    if (type === 'both') {
      lines.push('=== SAA PER-STAFF PAYROLL-READY ATTENDANCE DETAIL ===');
    }
    const headers = [
      'Staff Name',
      'Staff Email',
      'Staff Role',
      'Site',
      'Scheduled Working Days',
      'Scheduled Hours',
      'Present Days',
      'Late Days',
      'Absent Days',
      'On-Leave Days',
      'Leave Types and Quantities',
      'Actual Worked Hours',
      'Overtime Hours',
      'Manual Clock-Out Count',
      'Automatic Geofence Clock-Out Count',
      'Automatic Scheduled-End Closure Count',
      'Offline Captures (Approved)',
      'Pending Offline (Excluded)',
      'Offline Review Status',
      'Anomaly Flag Count',
      'Integrity-Chain Status',
    ];
    lines.push(headers.map(escapeCsv).join(','));

    for (const staff of data.details) {
      const row = [
        staff.staff_name,
        staff.staff_email,
        staff.staff_role,
        staff.site,
        staff.scheduled_working_days,
        staff.scheduled_hours,
        staff.present_days,
        staff.late_days,
        staff.absent_days,
        staff.on_leave_days,
        staff.leave_types_and_quantities,
        staff.actual_worked_hours,
        staff.overtime_display,
        staff.manual_clockout_count,
        staff.auto_geofence_clockout_count,
        staff.auto_scheduled_end_closure_count,
        staff.offline_capture_count,
        staff.pending_offline_count,
        staff.offline_review_status,
        staff.anomaly_flag_count,
        staff.integrity_chain_status,
      ];
      lines.push(row.map(escapeCsv).join(','));
    }
  }

  return lines.join('\r\n');
}

/**
 * Record an export event in the export_audit_log table.
 */
export async function recordExportAudit(
  db: DatabaseAdapter,
  audit: {
    org_id: string;
    exported_by: string;
    export_type: 'payroll' | 'subject_access';
    target_user_id?: string | null;
    format: string;
    purpose_or_reference?: string | null;
    date_range_start?: string | null;
    date_range_end?: string | null;
    record_count: number;
    file_hash: string;
  }
): Promise<string> {
  const id = `exp_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO export_audit_log (
       id, org_id, exported_by, export_type, target_user_id,
       format, purpose_or_reference, date_range_start, date_range_end,
       record_count, file_hash, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      audit.org_id,
      audit.exported_by,
      audit.export_type,
      audit.target_user_id || null,
      audit.format,
      audit.purpose_or_reference || null,
      audit.date_range_start || null,
      audit.date_range_end || null,
      audit.record_count,
      audit.file_hash,
      now,
    ]
  );

  return id;
}

/**
 * Get export audit logs for an organisation.
 */
export async function getExportAudits(
  db: DatabaseAdapter,
  orgId: string
): Promise<any[]> {
  const rows = await db.query<any>(
    `SELECT e.*,
            u.full_name AS exported_by_name,
            u.email AS exported_by_email,
            t.full_name AS target_user_name,
            t.email AS target_user_email
     FROM export_audit_log e
     LEFT JOIN users u ON e.exported_by = u.id
     LEFT JOIN users t ON e.target_user_id = t.id
     WHERE e.org_id = ?
     ORDER BY e.created_at DESC
     LIMIT 200`,
    [orgId]
  );
  return rows;
}
