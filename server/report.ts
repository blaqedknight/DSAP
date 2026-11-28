import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Database } from 'sql.js';
import { getDb, autoCloseScheduledShifts } from './db.js';
import {
  getLagosDate,
  formatLagosTime,
  getLagosWeekday,
  getCurrentLagosMinutes,
  getLagosMinutesFromIso,
  parseTimeToMinutes,
  getLagosWeekBounds,
  getLagosMonthBounds,
} from './geo.js';

export interface ShiftDetailRow {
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
  clock_out_source: string | null;
  clock_out_reason: string | null;
  auto_closed: boolean;
  clock_out_accuracy_m: number | null;
  verification_method: string;
  face_check_at: string | null;
  device_key_id: string | null;
  // CSAA r2.4 Trust Pack fields
  integrity_status?: string;
  anomaly_type?: string | null;
  anomaly_severity?: string | null;
  review_status?: string | null;
  review_note?: string | null;
}

export interface StaffSummaryRow {
  user_id: string;
  staff_name: string;
  staff_email: string;
  days_scheduled: number;
  days_present: number;
  days_late: number;
  days_absent: number;
  days_expected: number;
  days_on_leave: number;
  total_hours: number;
}

export interface DailyRosterRow {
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
  clock_out_source: string | null;
  clock_out_reason: string | null;
  auto_closed: boolean;
  clock_out_accuracy_m: number | null;
  verification_method: string;
  face_check_at: string | null;
}

export interface ReportLeaveRow {
  id: string;
  user_id: string;
  staff_name: string;
  staff_email: string;
  leave_type_name: string;
  start_date: string;
  end_date: string;
  quantity: number;
  reason: string | null;
  status: string;
  created_at: string;
}

export interface ReportData {
  organisation_name?: string;
  organisation_code?: string;
  colour_preset?: string;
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
    days_on_leave: number;
    per_staff: StaffSummaryRow[];
    trust_summary?: {
      integrity_status: string;
      open_anomaly_count: number;
      auto_closed_count: number;
      flagged_attendance_count: number;
    };
  };
  roster?: DailyRosterRow[];
  details: ShiftDetailRow[];
  leaves?: ReportLeaveRow[];
}

/**
 * Builds the complete report data structure for daily, weekly, or monthly periods.
 */
export async function buildReportData(options: {
  period: string;
  date?: string;
  month?: string;
  orgId?: string | null;
}): Promise<ReportData> {
  const db = await getDb();
  const orgId = options.orgId;
  await autoCloseScheduledShifts(db, orgId);

  let organisationName = 'The Fort Church';
  let organisationCode = 'FORT';
  let colourPreset = 'fort_green_gold';
  if (orgId) {
    const org = await db.get<any>('SELECT name, short_code FROM organisations WHERE id = ?', [orgId]);
    if (org) {
      organisationName = org.name;
      organisationCode = org.short_code;
    }
    const branding = await db.get<any>(
      'SELECT display_name, colour_preset, branding_enabled FROM organisation_branding WHERE org_id = ?',
      [orgId]
    );
    if (branding && branding.branding_enabled) {
      if (branding.display_name) organisationName = branding.display_name;
      if (branding.colour_preset) colourPreset = branding.colour_preset;
    }
  }

  const period = options.period.toLowerCase();
  const todayLagos = getLagosDate();
  const currentLagosMinutes = getCurrentLagosMinutes();
  const nowUtc = new Date().toISOString();
  const generatedAtLagos = `${todayLagos} ${formatLagosTime(nowUtc)} (WAT)`;

  // Determine period parameters
  let startDate = '';
  let endDate = '';
  let periodLabel = '';
  let anchor = '';
  let targetDates: string[] = [];

  if (period === 'daily') {
    anchor = (options.date || todayLagos).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
      throw new Error('Invalid date format. Expected YYYY-MM-DD for daily report.');
    }
    startDate = anchor;
    endDate = anchor;
    targetDates = [anchor];
    periodLabel = `Daily Report: ${anchor} (${getLagosWeekday(anchor)})`;
  } else if (period === 'weekly') {
    anchor = (options.date || todayLagos).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) {
      throw new Error('Invalid date format. Expected YYYY-MM-DD for weekly report.');
    }
    const weekBounds = getLagosWeekBounds(anchor);
    startDate = weekBounds.startDate;
    endDate = weekBounds.endDate;
    targetDates = weekBounds.dates;
    periodLabel = `Weekly Report: ${startDate} to ${endDate}`;
  } else if (period === 'monthly') {
    const rawMonth = options.month || options.date || todayLagos.slice(0, 7);
    const monthMatch = rawMonth.trim().match(/^(\d{4}-\d{2})/);
    if (!monthMatch) {
      throw new Error('Invalid month format. Expected YYYY-MM-DD or YYYY-MM for monthly report.');
    }
    anchor = monthMatch[1];
    const monthBounds = getLagosMonthBounds(anchor);
    startDate = monthBounds.startDate;
    endDate = monthBounds.endDate;
    targetDates = monthBounds.dates;
    periodLabel = `Monthly Report: ${anchor}`;
  } else {
    throw new Error(`Invalid period "${options.period}". Expected daily, weekly, or monthly.`);
  }

  // Fetch all active staff users plus any staff who logged attendance in the period (scoped to orgId if provided)
  const staffQuery = orgId
    ? `
    SELECT DISTINCT u.id, u.full_name, u.email, u.role, u.site_id, u.is_active, u.working_days, u.start_time, u.grace_minutes
    FROM users u
    LEFT JOIN attendance a ON u.id = a.user_id AND a.work_date >= ? AND a.work_date <= ? AND a.org_id = ?
    WHERE u.role = 'staff' AND u.org_id = ? AND (u.is_active = 1 OR a.id IS NOT NULL)
    ORDER BY u.full_name ASC
  `
    : `
    SELECT DISTINCT u.id, u.full_name, u.email, u.role, u.site_id, u.is_active, u.working_days, u.start_time, u.grace_minutes
    FROM users u
    LEFT JOIN attendance a ON u.id = a.user_id AND a.work_date >= ? AND a.work_date <= ?
    WHERE u.role = 'staff' AND (u.is_active = 1 OR a.id IS NOT NULL)
    ORDER BY u.full_name ASC
  `;

  const staffParams = orgId
    ? [startDate, endDate, orgId, orgId]
    : [startDate, endDate];

  const relevantStaff = await db.query(staffQuery, staffParams);

  // Query all attendance records within [startDate, endDate] (scoped to orgId if provided)
  const attQuery = orgId
    ? `
    SELECT a.*, u.full_name as staff_name, u.email as staff_email, u.start_time, u.grace_minutes
    FROM attendance a
    JOIN users u ON a.user_id = u.id
    WHERE a.org_id = ? AND a.work_date >= ? AND a.work_date <= ?
    ORDER BY a.work_date DESC, a.clock_in_at DESC
  `
    : `
    SELECT a.*, u.full_name as staff_name, u.email as staff_email, u.start_time, u.grace_minutes
    FROM attendance a
    JOIN users u ON a.user_id = u.id
    WHERE a.work_date >= ? AND a.work_date <= ?
    ORDER BY a.work_date DESC, a.clock_in_at DESC
  `;

  const attParams = orgId
    ? [orgId, startDate, endDate]
    : [startDate, endDate];

  const allAttRows = await db.query(attQuery, attParams);

  // Query all approved leave records overlapping [startDate, endDate] (scoped to orgId if provided)
  const leaveQuery = orgId
    ? `
    SELECT lr.*, lt.name as leave_type_name, u.full_name as staff_name, u.email as staff_email
    FROM leave_requests lr
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    JOIN users u ON lr.user_id = u.id
    WHERE lr.org_id = ? AND lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?
    ORDER BY lr.start_date ASC
  `
    : `
    SELECT lr.*, lt.name as leave_type_name, u.full_name as staff_name, u.email as staff_email
    FROM leave_requests lr
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    JOIN users u ON lr.user_id = u.id
    WHERE lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?
    ORDER BY lr.start_date ASC
  `;
  const leaveParams = orgId ? [orgId, endDate, startDate] : [endDate, startDate];
  const allLeaveRows = await db.query(leaveQuery, leaveParams);

  // Query anomalies for trust information
  const anomQuery = orgId
    ? 'SELECT * FROM attendance_anomalies WHERE org_id = ?'
    : 'SELECT * FROM attendance_anomalies';
  const anomParams = orgId ? [orgId] : [];
  let allAnomalies: any[] = [];
  try {
    allAnomalies = await db.query(anomQuery, anomParams);
  } catch {}
  const anomMap = new Map<string, any>();
  for (const an of allAnomalies) {
    if (!anomMap.has(an.attendance_id) || an.severity === 'critical' || an.severity === 'high') {
      anomMap.set(an.attendance_id, an);
    }
  }

  // Map of userId -> array of approved leave records
  const userLeavesMap = new Map<string, any[]>();
  allLeaveRows.forEach((row) => {
    const uid = String(row.user_id);
    if (!userLeavesMap.has(uid)) {
      userLeavesMap.set(uid, []);
    }
    userLeavesMap.get(uid)!.push(row);
  });

  // Index attendance by userId -> date -> array of rows
  const userDateAttMap = new Map<string, Map<string, any[]>>();
  allAttRows.forEach((row) => {
    const uid = String(row.user_id);
    const wdate = String(row.work_date);
    if (!userDateAttMap.has(uid)) {
      userDateAttMap.set(uid, new Map());
    }
    const dateMap = userDateAttMap.get(uid)!;
    if (!dateMap.has(wdate)) {
      dateMap.set(wdate, []);
    }
    dateMap.get(wdate)!.push(row);
  });

  // Construct detail shift rows
  const detailRows: ShiftDetailRow[] = allAttRows.map((row) => {
    const clockInIso = row.clock_in_at ? String(row.clock_in_at) : null;
    const clockOutIso = row.clock_out_at ? String(row.clock_out_at) : null;
    const startTime = row.start_time || '08:00';
    const graceMin = Number(row.grace_minutes) >= 0 ? Number(row.grace_minutes) : 15;
    const cutoffMinutes = parseTimeToMinutes(startTime) + graceMin;

    let isLate = false;
    if (clockInIso) {
      const clockInMinutes = getLagosMinutesFromIso(clockInIso);
      isLate = clockInMinutes > cutoffMinutes;
    }

    const clockOutOutside = Boolean(clockOutIso && Number(row.clock_out_within_geofence) === 0);

    return {
      id: String(row.id),
      user_id: String(row.user_id),
      staff_name: String(row.staff_name || 'Unknown Staff'),
      staff_email: String(row.staff_email || ''),
      work_date: String(row.work_date),
      clock_in_at: clockInIso,
      clock_in_time: clockInIso ? formatLagosTime(clockInIso) : '--:--',
      clock_out_at: clockOutIso,
      clock_out_time: clockOutIso
        ? formatLagosTime(clockOutIso)
        : clockInIso
        ? 'Active'
        : '--:--',
      total_hours: row.total_hours != null ? Number(Number(row.total_hours).toFixed(2)) : null,
      is_late: isLate,
      clock_in_within_geofence:
        row.clock_in_within_geofence != null ? Number(row.clock_in_within_geofence) === 1 : null,
      clock_in_distance_m:
        row.clock_in_distance_m != null ? Math.round(Number(row.clock_in_distance_m)) : null,
      clock_out_within_geofence:
        clockOutIso && row.clock_out_within_geofence != null
          ? Number(row.clock_out_within_geofence) === 1
          : null,
      clock_out_distance_m:
        clockOutIso && row.clock_out_distance_m != null
          ? Math.round(Number(row.clock_out_distance_m))
          : null,
      clock_out_outside_geofence: clockOutOutside,
      clock_out_source: row.clock_out_source ? String(row.clock_out_source) : null,
      clock_out_reason: row.clock_out_reason ? String(row.clock_out_reason) : null,
      auto_closed: Boolean(Number(row.auto_closed) === 1),
      clock_out_accuracy_m:
        clockOutIso && row.clock_out_accuracy_m != null
          ? Math.round(Number(row.clock_out_accuracy_m))
          : null,
      verification_method: row.verification_method ? String(row.verification_method) : 'password_geofence',
      face_check_at: row.face_check_at ? String(row.face_check_at) : null,
      device_key_id: row.device_key_id ? String(row.device_key_id) : null,
    };
  });

  // Calculate per-staff summary
  const perStaffSummary: StaffSummaryRow[] = [];
  let totalScheduledAll = 0;
  let totalPresentAll = 0;
  let totalLateAll = 0;
  let totalAbsentAll = 0;
  let totalExpectedAll = 0;
  let totalOnLeaveAll = 0;
  let totalHoursAll = 0;

  relevantStaff.forEach((staff) => {
    const isActive = Number(staff.is_active) === 1;
    let daysScheduled = 0;
    let daysPresent = 0;
    let daysLate = 0;
    let daysAbsent = 0;
    let daysExpected = 0;
    let daysOnLeave = 0;
    let staffTotalHours = 0;

    let workingDays: string[] = [];
    try {
      workingDays = JSON.parse(staff.working_days || '[]');
    } catch {
      workingDays = [];
    }

    const startTime = staff.start_time || '08:00';
    const graceMin = Number(staff.grace_minutes) >= 0 ? Number(staff.grace_minutes) : 15;
    const cutoffMinutes = parseTimeToMinutes(startTime) + graceMin;
    const dateMap = userDateAttMap.get(String(staff.id));
    const userLeaves = userLeavesMap.get(String(staff.id)) || [];

    targetDates.forEach((dateStr) => {
      const weekday = getLagosWeekday(dateStr);
      const isScheduled = isActive && Array.isArray(workingDays) && workingDays.includes(weekday);
      const dayAttList = dateMap ? dateMap.get(dateStr) : undefined;
      const hasClockIn = Boolean(dayAttList && dayAttList.length > 0 && dayAttList[0].clock_in_at);
      const approvedLeaveForDay = userLeaves.find(
        (l) => dateStr >= l.start_date && dateStr <= l.end_date
      );
      const isOnLeave = Boolean(approvedLeaveForDay && !hasClockIn);

      if (isScheduled) {
        daysScheduled++;
      }

      if (hasClockIn) {
        // Staff clocked in on this date
        daysPresent++;
        const firstShift = dayAttList![0];
        const clockInMinutes = getLagosMinutesFromIso(String(firstShift.clock_in_at));
        if (clockInMinutes > cutoffMinutes) {
          daysLate++;
        }
      } else if (isOnLeave) {
        // Staff was on approved leave on this scheduled date
        daysOnLeave++;
      } else if (isScheduled) {
        // Scheduled but no clock-in and no approved leave
        if (dateStr < todayLagos) {
          daysAbsent++;
        } else if (dateStr === todayLagos) {
          if (currentLagosMinutes > cutoffMinutes) {
            daysAbsent++;
          } else {
            daysExpected++;
          }
        } else {
          // Future date
          daysExpected++;
        }
      }

      // Accumulate hours for completed shifts on this date
      if (dayAttList) {
        dayAttList.forEach((att) => {
          if (att.total_hours != null) {
            staffTotalHours += Number(att.total_hours);
          }
        });
      }
    });

    const roundedStaffHours = Number(staffTotalHours.toFixed(2));

    perStaffSummary.push({
      user_id: String(staff.id),
      staff_name: String(staff.full_name),
      staff_email: String(staff.email),
      days_scheduled: daysScheduled,
      days_present: daysPresent,
      days_late: daysLate,
      days_absent: daysAbsent,
      days_expected: daysExpected,
      days_on_leave: daysOnLeave,
      total_hours: roundedStaffHours,
    });

    totalScheduledAll += daysScheduled;
    totalPresentAll += daysPresent;
    totalLateAll += daysLate;
    totalAbsentAll += daysAbsent;
    totalExpectedAll += daysExpected;
    totalOnLeaveAll += daysOnLeave;
    totalHoursAll += roundedStaffHours;
  });

  // Daily roster (for daily period)
  let dailyRoster: DailyRosterRow[] | undefined = undefined;
  if (period === 'daily') {
    const weekday = getLagosWeekday(startDate);
    const dateAttList = allAttRows;
    const dayMap = new Map<string, any>();
    dateAttList.forEach((r) => {
      if (!dayMap.has(String(r.user_id))) {
        dayMap.set(String(r.user_id), r);
      }
    });

    const scheduledStaffDaily = relevantStaff
      .filter((s) => Number(s.is_active) === 1)
      .filter((staff) => {
        try {
          const days: string[] = JSON.parse(staff.working_days || '[]');
          return Array.isArray(days) && days.includes(weekday);
        } catch {
          return false;
        }
      });

    dailyRoster = scheduledStaffDaily.map((staff) => {
      const att = dayMap.get(String(staff.id));
      const hasClockIn = Boolean(att && att.clock_in_at);
      const hasClockOut = Boolean(att && att.clock_out_at);
      const currentlyCheckedIn = Boolean(hasClockIn && !hasClockOut);

      const userLeaves = userLeavesMap.get(String(staff.id)) || [];
      const approvedLeaveForDay = userLeaves.find(
        (l) => startDate >= l.start_date && startDate <= l.end_date
      );
      const isOnLeave = Boolean(approvedLeaveForDay && !hasClockIn);

      const startTime = staff.start_time || '08:00';
      const graceMinutes = Number(staff.grace_minutes) >= 0 ? Number(staff.grace_minutes) : 15;
      const cutoffMinutes = parseTimeToMinutes(startTime) + graceMinutes;

      let status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXPECTED' | 'ON LEAVE';
      let isLate = false;

      if (hasClockIn) {
        const clockInMinutes = getLagosMinutesFromIso(String(att.clock_in_at));
        if (clockInMinutes <= cutoffMinutes) {
          status = 'PRESENT';
        } else {
          status = 'LATE';
          isLate = true;
        }
      } else if (isOnLeave) {
        status = 'ON LEAVE';
      } else {
        if (startDate < todayLagos) {
          status = 'ABSENT';
        } else if (startDate === todayLagos) {
          if (currentLagosMinutes > cutoffMinutes) {
            status = 'ABSENT';
          } else {
            status = 'EXPECTED';
          }
        } else {
          status = 'EXPECTED';
        }
      }

      const clockOutOutside = Boolean(
        att && att.clock_out_at && Number(att.clock_out_within_geofence) === 0
      );

      return {
        user_id: String(staff.id),
        staff_name: String(staff.full_name),
        staff_email: String(staff.email),
        scheduled_start_time: startTime,
        start_time: startTime,
        grace_minutes: graceMinutes,
        status,
        leave_type: approvedLeaveForDay ? approvedLeaveForDay.leave_type_name : null,
        currently_checked_in: currentlyCheckedIn,
        clock_in_at: att?.clock_in_at ? String(att.clock_in_at) : null,
        clock_in_time: att?.clock_in_at ? formatLagosTime(String(att.clock_in_at)) : '--:--',
        clock_out_at: att?.clock_out_at ? String(att.clock_out_at) : null,
        clock_out_time: att?.clock_out_at
          ? formatLagosTime(String(att.clock_out_at))
          : currentlyCheckedIn
          ? 'Active'
          : '--:--',
        total_hours: att?.total_hours != null ? Number(Number(att.total_hours).toFixed(2)) : null,
        is_late: isLate,
        clock_out_outside_geofence: clockOutOutside,
        clock_in_within_geofence:
          att && att.clock_in_within_geofence != null
            ? Number(att.clock_in_within_geofence) === 1
            : null,
        clock_in_distance_m:
          att && att.clock_in_distance_m != null
            ? Math.round(Number(att.clock_in_distance_m))
            : null,
        clock_out_within_geofence:
          att && att.clock_out_at && att.clock_out_within_geofence != null
            ? Number(att.clock_out_within_geofence) === 1
            : null,
        clock_out_distance_m:
          att && att.clock_out_at && att.clock_out_distance_m != null
            ? Math.round(Number(att.clock_out_distance_m))
            : null,
        clock_out_source: att?.clock_out_source ? String(att.clock_out_source) : null,
        clock_out_reason: att?.clock_out_reason ? String(att.clock_out_reason) : null,
        auto_closed: Boolean(Number(att?.auto_closed) === 1),
        clock_out_accuracy_m:
          att && att.clock_out_at && att.clock_out_accuracy_m != null
            ? Math.round(Number(att.clock_out_accuracy_m))
            : null,
        verification_method: att?.verification_method ? String(att.verification_method) : 'password_geofence',
        face_check_at: att?.face_check_at ? String(att.face_check_at) : null,
        integrity_status: att && att.id && anomMap.has(att.id) ? 'flagged' : att?.clock_out_at ? 'intact' : 'open',
        anomaly_type: att && att.id && anomMap.has(att.id) ? anomMap.get(att.id).anomaly_type : null,
        anomaly_severity: att && att.id && anomMap.has(att.id) ? anomMap.get(att.id).severity : null,
        review_status: att && att.id && anomMap.has(att.id) ? anomMap.get(att.id).status : null,
        review_note: att && att.id && anomMap.has(att.id) ? anomMap.get(att.id).review_note : null,
      };
    });
  }

  const reportLeaves: ReportLeaveRow[] = allLeaveRows.map((r) => ({
    id: String(r.id),
    user_id: String(r.user_id),
    staff_name: String(r.staff_name || 'Staff'),
    staff_email: String(r.staff_email || ''),
    leave_type_name: String(r.leave_type_name || 'Leave'),
    start_date: String(r.start_date),
    end_date: String(r.end_date),
    quantity: Number(r.quantity),
    reason: r.reason ? String(r.reason) : null,
    status: String(r.status),
    created_at: String(r.created_at),
  }));

  const openAnomCount = allAnomalies.filter((a: any) => a.status === 'open').length;
  const flaggedAttCount = new Set(allAnomalies.map((a: any) => a.attendance_id)).size;

  return {
    organisation_name: organisationName,
    organisation_code: organisationCode,
    colour_preset: colourPreset,
    period: period as 'daily' | 'weekly' | 'monthly',
    period_label: periodLabel,
    anchor,
    start_date: startDate,
    end_date: endDate,
    generated_at: nowUtc,
    generated_at_lagos: generatedAtLagos,
    summary: {
      total_staff: relevantStaff.length,
      total_shifts: detailRows.length,
      total_hours: Number(totalHoursAll.toFixed(2)),
      days_scheduled: totalScheduledAll,
      days_present: totalPresentAll,
      days_late: totalLateAll,
      days_absent: totalAbsentAll,
      days_expected: totalExpectedAll,
      days_on_leave: totalOnLeaveAll,
      per_staff: perStaffSummary,
      trust_summary: {
        integrity_status: 'intact',
        open_anomaly_count: openAnomCount,
        auto_closed_count: detailRows.filter((r) => r.auto_closed).length,
        flagged_attendance_count: flaggedAttCount,
      },
    },
    roster: dailyRoster,
    details: detailRows,
    leaves: reportLeaves,
  };
}

/**
 * Generates genuine XLSX file buffer conforming to OpenXML standards.
 */
export async function generateExcelReport(report: ReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SAA — Staff Attendance App';
  workbook.lastModifiedBy = 'SAA';
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet('Attendance Report', {
    properties: { defaultRowHeight: 20 },
    pageSetup: { orientation: 'landscape', fitToPage: true },
  });

  // Color palette
  const darkNavy = 'FF0F172A';
  const slateHeader = 'FF1E293B';
  const lightBg = 'FFF8FAFC';
  const borderGrey = 'FFE2E8F0';

  // 1. Report Title Header
  const orgTitle = report.organisation_name
    ? `${report.organisation_name.toUpperCase()} — ATTENDANCE REPORT`
    : 'SAA — Staff Attendance App';
  sheet.addRow([orgTitle]);
  const titleRow = sheet.getRow(1);
  titleRow.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: darkNavy },
  };
  titleRow.height = 30;

  sheet.addRow([`SAA • ${report.period_label}`]);
  const subTitleRow = sheet.getRow(2);
  subTitleRow.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF334155' } };

  sheet.addRow([
    `Generated on: ${report.generated_at_lagos} (Nigeria Time, Africa/Lagos UTC+1) | Period: ${report.start_date} to ${report.end_date}`,
  ]);
  const metaRow = sheet.getRow(3);
  metaRow.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF64748B' } };

  sheet.addRow([]); // Blank row

  // 2. Summary Section
  sheet.addRow(['PER-STAFF SUMMARY']);
  const summaryTitleRow = sheet.getRow(5);
  summaryTitleRow.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const summaryHeaders = [
    'Staff Name',
    'Email',
    'Days Scheduled',
    'Days Present',
    'Days Late',
    'Days Absent',
    'Days On Leave',
    'Days Expected',
    'Total Hours (hrs)',
  ];
  sheet.addRow(summaryHeaders);
  const sumHeaderRow = sheet.getRow(6);
  sumHeaderRow.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  sumHeaderRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: slateHeader },
  };

  report.summary.per_staff.forEach((staff) => {
    sheet.addRow([
      staff.staff_name,
      staff.staff_email,
      staff.days_scheduled,
      staff.days_present,
      staff.days_late,
      staff.days_absent,
      staff.days_on_leave || 0,
      staff.days_expected,
      staff.total_hours,
    ]);
  });

  // Overall totals row
  sheet.addRow([
    'Total / Summary',
    `${report.summary.total_staff} Staff Members`,
    report.summary.days_scheduled,
    report.summary.days_present,
    report.summary.days_late,
    report.summary.days_absent,
    report.summary.days_on_leave || 0,
    report.summary.days_expected,
    report.summary.total_hours,
  ]);
  const sumTotalRow = sheet.getRow(sheet.rowCount);
  sumTotalRow.font = { name: 'Arial', size: 10, bold: true };
  sumTotalRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };

  sheet.addRow([]); // Blank row
  sheet.addRow([]); // Blank row

  // 3. Detail Shifts Section
  sheet.addRow(['SHIFT ATTENDANCE DETAILS']);
  const detailTitleRow = sheet.getRow(sheet.rowCount);
  detailTitleRow.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF0F172A' } };

  const detailHeaders = [
    'Staff Name',
    'Work Date',
    'Clock-In Time (WAT)',
    'Clock-Out Time (WAT)',
    'Total Hours',
    'Late?',
    'Clock-In Geofence',
    'Clock-Out Geofence',
    'Verification Method',
    'Clock-Out Source',
    'Integrity Status',
    'Anomaly Flag',
    'Review Status',
  ];
  sheet.addRow(detailHeaders);
  const detHeaderRow = sheet.getRow(sheet.rowCount);
  detHeaderRow.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  detHeaderRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: slateHeader },
  };

  if (report.details.length === 0) {
    sheet.addRow(['No attendance shifts recorded for this period.']);
    const emptyRow = sheet.getRow(sheet.rowCount);
    emptyRow.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
  } else {
    report.details.forEach((shift) => {
      const inGeo =
        shift.clock_in_within_geofence === true
          ? `Verified (${shift.clock_in_distance_m ?? 0}m)`
          : shift.clock_in_within_geofence === false
          ? `Outside Geofence (${shift.clock_in_distance_m ?? 0}m)`
          : '—';

      let outGeo = '—';
      if (shift.auto_closed) {
        if (shift.clock_out_source === 'auto_geofence') {
          outGeo = `Auto Geofence Exit (${shift.clock_out_distance_m ?? 0}m, ±${shift.clock_out_accuracy_m ?? 0}m)`;
        } else if (shift.clock_out_source === 'auto_shift_close') {
          outGeo = 'Auto Scheduled Shift End';
        } else {
          outGeo = 'Auto Closed';
        }
      } else if (shift.clock_out_outside_geofence) {
        outGeo = `Outside Geofence (${shift.clock_out_distance_m ?? 0}m)`;
      } else if (shift.clock_out_within_geofence === true) {
        outGeo = `Verified (${shift.clock_out_distance_m ?? 0}m)`;
      } else if (shift.clock_out_at) {
        outGeo = 'Within Grounds';
      }

      const methodLabel =
        shift.verification_method === 'face_on_device'
          ? 'Face (On-Device)'
          : 'Password & Geofence';

      sheet.addRow([
        shift.staff_name,
        shift.work_date,
        shift.clock_in_time,
        shift.clock_out_time,
        shift.total_hours != null ? `${shift.total_hours} hrs` : 'Active / Incomplete',
        shift.is_late ? 'LATE' : 'On Time',
        inGeo,
        outGeo,
        methodLabel,
        shift.clock_out_source || 'manual',
        (shift.integrity_status || 'intact').toUpperCase(),
        shift.anomaly_type ? `${shift.anomaly_type} [${shift.anomaly_severity || 'medium'}]` : 'Clean',
        shift.review_status ? shift.review_status.toUpperCase() : (shift.anomaly_type ? 'OPEN' : '—'),
      ]);
    });
  }

  // Adjust column widths nicely
  sheet.columns = [
    { width: 28 }, // Staff Name
    { width: 14 }, // Work Date
    { width: 18 }, // Clock-In
    { width: 18 }, // Clock-Out
    { width: 14 }, // Total Hours
    { width: 12 }, // Late?
    { width: 22 }, // Clock-In Geo
    { width: 26 }, // Clock-Out Geo
    { width: 20 }, // Verification Method
    { width: 18 }, // Clock-Out Source
    { width: 16 }, // Integrity Status
    { width: 28 }, // Anomaly Flag
    { width: 16 }, // Review Status
  ];

  // 4. Approved Leaves Worksheet
  const leaveSheet = workbook.addWorksheet('Approved Leaves', {
    properties: { defaultRowHeight: 20 },
    pageSetup: { orientation: 'landscape', fitToPage: true },
  });

  leaveSheet.addRow(['SAA — Staff Approved Leaves']);
  const lTitleRow = leaveSheet.getRow(1);
  lTitleRow.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  lTitleRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: darkNavy } };
  lTitleRow.height = 28;

  leaveSheet.addRow([`Period: ${report.start_date} to ${report.end_date} | Generated: ${report.generated_at_lagos}`]);
  leaveSheet.addRow([]);

  const leaveHeaders = [
    'Staff Name',
    'Staff Email',
    'Leave Type',
    'Start Date',
    'End Date',
    'Scheduled Days',
    'Status',
    'Reason',
  ];
  leaveSheet.addRow(leaveHeaders);
  const lHeaderRow = leaveSheet.getRow(4);
  lHeaderRow.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  lHeaderRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: slateHeader } };

  if (report.leaves && report.leaves.length > 0) {
    report.leaves.forEach((l) => {
      leaveSheet.addRow([
        l.staff_name,
        l.staff_email,
        l.leave_type_name,
        l.start_date,
        l.end_date,
        l.quantity,
        l.status.toUpperCase(),
        l.reason || '—',
      ]);
    });
  } else {
    leaveSheet.addRow(['No approved leave records found in this period.']);
  }
  leaveSheet.columns = [
    { width: 24 },
    { width: 28 },
    { width: 20 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
    { width: 30 },
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/**
 * Generates genuine PDF file buffer conforming to PDF specifications.
 */
export async function generatePdfReport(report: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      margin: 36,
      size: 'A4',
      info: {
        Title: `SAA Attendance Report - ${report.period_label}`,
        Author: 'SAA — Staff Attendance App',
        Creator: 'SAA Report Engine',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const primaryColor = '#0f172a';
    const secondaryColor = '#334155';
    const lightText = '#64748b';
    const tableHeaderBg = '#1e293b';

    // Header Title
    doc.fillColor(primaryColor).fontSize(16).font('Helvetica-Bold');
    doc.text(
      report.organisation_name
        ? `${report.organisation_name} — Attendance Report`
        : 'Staff Attendance App (SAA)',
      { align: 'left' }
    );

    doc.fillColor(secondaryColor).fontSize(12).font('Helvetica-Bold');
    doc.text(`SAA • ${report.period_label}`, { align: 'left' });

    doc.fillColor(lightText).fontSize(8).font('Helvetica');
    doc.text(
      `Generated: ${report.generated_at_lagos} (Nigeria Time, Africa/Lagos UTC+1) | Period: ${report.start_date} to ${report.end_date}`,
      { align: 'left' }
    );
    doc.moveDown(0.8);

    // Divider
    doc.strokeColor('#cbd5e1').lineWidth(1);
    doc.moveTo(36, doc.y).lineTo(559, doc.y).stroke();
    doc.moveDown(0.6);

    // Trust & Integrity Summary Banner
    const trust = report.summary.trust_summary;
    if (trust) {
      doc.fillColor('#065f46').fontSize(8.5).font('Helvetica-Bold');
      doc.text(
        `SAA Trust Pack: Chain Status: ${trust.integrity_status.toUpperCase()} | Open Anomalies: ${trust.open_anomaly_count} | Flagged Records: ${trust.flagged_attendance_count} | Auto-Closed Shifts: ${trust.auto_closed_count}`,
        { align: 'left' }
      );
      doc.moveDown(0.5);
    }

    // 1. Summary Section
    doc.fillColor(primaryColor).fontSize(11).font('Helvetica-Bold');
    doc.text('PER-STAFF SUMMARY');
    doc.moveDown(0.4);

    // Table Header
    const startY = doc.y;
    doc.rect(36, startY, 523, 18).fill(tableHeaderBg);

    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
    doc.text('Staff Name', 42, startY + 5, { width: 120 });
    doc.text('Sched', 165, startY + 5, { width: 38, align: 'center' });
    doc.text('Present', 205, startY + 5, { width: 38, align: 'center' });
    doc.text('Late', 245, startY + 5, { width: 32, align: 'center' });
    doc.text('Absent', 280, startY + 5, { width: 38, align: 'center' });
    doc.text('Leave', 320, startY + 5, { width: 38, align: 'center' });
    doc.text('Expected', 360, startY + 5, { width: 44, align: 'center' });
    doc.text('Hours', 408, startY + 5, { width: 55, align: 'right' });

    doc.y = startY + 22;

    // Table Rows
    report.summary.per_staff.forEach((staff, idx) => {
      // Check page boundary
      if (doc.y > 740) {
        doc.addPage();
      }

      const rowY = doc.y;
      if (idx % 2 === 1) {
        doc.rect(36, rowY - 2, 523, 16).fill('#f8fafc');
      }

      doc.fillColor(secondaryColor).fontSize(7.5).font('Helvetica');
      doc.text(staff.staff_name, 42, rowY + 2, { width: 120, lineBreak: false });
      doc.text(String(staff.days_scheduled), 165, rowY + 2, { width: 38, align: 'center' });
      doc.text(String(staff.days_present), 205, rowY + 2, { width: 38, align: 'center' });
      doc.text(String(staff.days_late), 245, rowY + 2, { width: 32, align: 'center' });
      doc.text(String(staff.days_absent), 280, rowY + 2, { width: 38, align: 'center' });
      doc.text(String(staff.days_on_leave || 0), 320, rowY + 2, { width: 38, align: 'center' });
      doc.text(String(staff.days_expected), 360, rowY + 2, { width: 44, align: 'center' });
      doc.text(`${staff.total_hours.toFixed(2)} hrs`, 408, rowY + 2, { width: 55, align: 'right' });

      doc.y = rowY + 16;
    });

    // Summary Totals
    const totY = doc.y;
    doc.rect(36, totY - 2, 523, 18).fill('#e2e8f0');
    doc.fillColor(primaryColor).fontSize(7.5).font('Helvetica-Bold');
    doc.text('Total', 42, totY + 3, { width: 120 });
    doc.text(String(report.summary.days_scheduled), 165, totY + 3, { width: 38, align: 'center' });
    doc.text(String(report.summary.days_present), 205, totY + 3, { width: 38, align: 'center' });
    doc.text(String(report.summary.days_late), 245, totY + 3, { width: 32, align: 'center' });
    doc.text(String(report.summary.days_absent), 280, totY + 3, { width: 38, align: 'center' });
    doc.text(String(report.summary.days_on_leave || 0), 320, totY + 3, { width: 38, align: 'center' });
    doc.text(String(report.summary.days_expected), 360, totY + 3, { width: 44, align: 'center' });
    doc.text(`${report.summary.total_hours.toFixed(2)} hrs`, 408, totY + 3, { width: 55, align: 'right' });

    doc.y = totY + 24;

    // 2. Approved Leaves Section (if any leaves exist)
    if (report.leaves && report.leaves.length > 0) {
      if (doc.y > 660) {
        doc.addPage();
      }
      doc.fillColor(primaryColor).fontSize(11).font('Helvetica-Bold');
      doc.text('APPROVED STAFF LEAVES');
      doc.moveDown(0.4);

      const lStartY = doc.y;
      doc.rect(36, lStartY, 523, 18).fill(tableHeaderBg);

      doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
      doc.text('Staff Name', 42, lStartY + 5, { width: 130 });
      doc.text('Leave Type', 175, lStartY + 5, { width: 110 });
      doc.text('Dates', 290, lStartY + 5, { width: 130 });
      doc.text('Days', 425, lStartY + 5, { width: 40, align: 'center' });
      doc.text('Status', 470, lStartY + 5, { width: 50, align: 'center' });

      doc.y = lStartY + 22;

      report.leaves.forEach((l, idx) => {
        if (doc.y > 750) {
          doc.addPage();
        }
        const rowY = doc.y;
        if (idx % 2 === 1) {
          doc.rect(36, rowY - 2, 523, 16).fill('#f8fafc');
        }
        doc.fillColor(secondaryColor).fontSize(7.5).font('Helvetica');
        doc.text(l.staff_name, 42, rowY + 2, { width: 130, lineBreak: false });
        doc.text(l.leave_type_name, 175, rowY + 2, { width: 110 });
        doc.text(`${l.start_date} to ${l.end_date}`, 290, rowY + 2, { width: 130 });
        doc.text(String(l.quantity), 425, rowY + 2, { width: 40, align: 'center' });
        doc.text(l.status.toUpperCase(), 470, rowY + 2, { width: 50, align: 'center' });

        doc.y = rowY + 16;
      });

      doc.moveDown(0.8);
    }

    // 2. Shift Details Section
    if (doc.y > 680) {
      doc.addPage();
    }

    doc.fillColor(primaryColor).fontSize(11).font('Helvetica-Bold');
    doc.text('SHIFT ATTENDANCE DETAILS');
    doc.moveDown(0.4);

    if (report.details.length === 0) {
      doc.fillColor(lightText).fontSize(9).font('Helvetica-Oblique');
      doc.text('No attendance records found for this period.', { align: 'left' });
    } else {
      const dStartY = doc.y;
      doc.rect(36, dStartY, 523, 18).fill(tableHeaderBg);

      doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
      doc.text('Staff Name', 42, dStartY + 5, { width: 120 });
      doc.text('Date', 165, dStartY + 5, { width: 60 });
      doc.text('In (WAT)', 230, dStartY + 5, { width: 50 });
      doc.text('Out (WAT)', 285, dStartY + 5, { width: 50 });
      doc.text('Hours', 340, dStartY + 5, { width: 45, align: 'right' });
      doc.text('Status', 395, dStartY + 5, { width: 45, align: 'center' });
      doc.text('Geofence Exit', 445, dStartY + 5, { width: 110 });

      doc.y = dStartY + 22;

      report.details.forEach((shift, idx) => {
        if (doc.y > 750) {
          doc.addPage();
        }

        const rowY = doc.y;
        if (idx % 2 === 1) {
          doc.rect(36, rowY - 2, 523, 16).fill('#f8fafc');
        }

        doc.fillColor(secondaryColor).fontSize(8).font('Helvetica');
        doc.text(shift.staff_name, 42, rowY + 2, { width: 120, lineBreak: false });
        doc.text(shift.work_date, 165, rowY + 2, { width: 60 });
        doc.text(shift.clock_in_time, 230, rowY + 2, { width: 50 });
        doc.text(shift.clock_out_time, 285, rowY + 2, { width: 50 });
        doc.text(
          shift.total_hours != null ? `${shift.total_hours.toFixed(2)}h` : '—',
          340,
          rowY + 2,
          { width: 45, align: 'right' }
        );
        doc.text(shift.is_late ? 'LATE' : 'On Time', 395, rowY + 2, {
          width: 45,
          align: 'center',
        });

        let geoExitLabel = '—';
        if (shift.auto_closed) {
          if (shift.clock_out_source === 'auto_geofence') {
            geoExitLabel = `Auto Exit (${shift.clock_out_distance_m ?? 0}m)`;
          } else if (shift.clock_out_source === 'auto_shift_close') {
            geoExitLabel = 'Auto Shift-End';
          } else {
            geoExitLabel = 'Auto Closed';
          }
        } else if (shift.clock_out_outside_geofence) {
          geoExitLabel = `Flagged (${shift.clock_out_distance_m ?? 0}m)`;
        } else if (shift.clock_out_at) {
          geoExitLabel = 'OK (Grounds)';
        }
        doc.text(geoExitLabel, 445, rowY + 2, { width: 110 });

        doc.y = rowY + 16;
      });
    }

    doc.end();
  });
}
