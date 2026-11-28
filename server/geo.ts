/**
 * CSAA Geo & Time Utility Functions
 * Africa/Lagos (UTC+1, WAT)
 */

export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth mean radius in metres
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Returns the current date in Africa/Lagos (WAT, UTC+1) as YYYY-MM-DD.
 */
export function getLagosDate(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Formats an ISO UTC date string into Africa/Lagos time for display (e.g. 08:30:15 WAT).
 */
export function formatLagosTime(isoString: string | null | undefined): string {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Returns the weekday in Africa/Lagos (e.g. "Monday", "Tuesday", etc.) for a YYYY-MM-DD date.
 */
export function getLagosWeekday(dateStr: string): string {
  // Use noon Lagos time (UTC+1) to avoid any edge boundary shifts
  const d = new Date(`${dateStr}T12:00:00+01:00`);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    weekday: 'long',
  }).format(d);
}

/**
 * Returns current Africa/Lagos time in minutes from midnight (0.0 to 1440.0).
 */
export function getCurrentLagosMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
  return hour * 60 + minute + second / 60;
}

/**
 * Returns minutes from midnight in Africa/Lagos for an ISO UTC timestamp.
 */
export function getLagosMinutesFromIso(isoString: string): number {
  const d = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
  return hour * 60 + minute + second / 60;
}

/**
 * Parses "HH:mm" time string into minutes from midnight.
 */
export function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return 8 * 60; // Default 08:00
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  return h * 60 + m;
}

/**
 * Returns the Monday-to-Sunday week bounds and all dates for a given anchor date (YYYY-MM-DD).
 */
export function getLagosWeekBounds(dateStr: string): {
  startDate: string;
  endDate: string;
  dates: string[];
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = dt.getUTCDay(); // 0 is Sunday, 1 is Monday, ..., 6 is Saturday
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getTime() + diffToMonday * 86400000);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday.getTime() + i * 86400000);
    dates.push(cur.toISOString().slice(0, 10));
  }
  return {
    startDate: dates[0],
    endDate: dates[6],
    dates,
  };
}

/**
 * Returns the first and last dates and all days in the calendar month for YYYY-MM or YYYY-MM-DD.
 */
export function getLagosMonthBounds(monthOrDateStr: string): {
  startDate: string;
  endDate: string;
  dates: string[];
  month: string;
} {
  const parts = monthOrDateStr.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const monthStr = `${parts[0]}-${String(m).padStart(2, '0')}`;
  const firstDate = `${monthStr}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
  const lastDate = `${monthStr}-${String(lastDay).padStart(2, '0')}`;
  const dates: string[] = [];
  for (let d = 1; d <= lastDay; d++) {
    dates.push(`${monthStr}-${String(d).padStart(2, '0')}`);
  }
  return {
    startDate: firstDate,
    endDate: lastDate,
    dates,
    month: monthStr,
  };
}

/**
 * Calculates the quantity of scheduled working days for a staff member within a date range (inclusive),
 * adhering to Africa/Lagos weekday timezone rules.
 */
export function calculateWorkingDaysInDateRange(
  startDateStr: string,
  endDateStr: string,
  workingDays: string[]
): { quantity: number; workingDates: string[]; totalDays: number } {
  const workingSet = new Set(workingDays || []);
  let scheduledCount = 0;
  let totalDays = 0;
  const workingDates: string[] = [];

  const [y1, m1, d1] = startDateStr.split('-').map(Number);
  const [y2, m2, d2] = endDateStr.split('-').map(Number);

  const startUtc = new Date(Date.UTC(y1, m1 - 1, d1, 12, 0, 0));
  const endUtc = new Date(Date.UTC(y2, m2 - 1, d2, 12, 0, 0));

  let cur = new Date(startUtc);
  while (cur <= endUtc) {
    totalDays++;
    const curStr = cur.toISOString().slice(0, 10);
    const weekday = getLagosWeekday(curStr);
    if (workingSet.has(weekday)) {
      scheduledCount++;
      workingDates.push(curStr);
    }
    cur = new Date(cur.getTime() + 86400000);
  }

  return { quantity: scheduledCount, workingDates, totalDays };
}

/**
 * Computes scheduled shift end ISO UTC timestamp given a workDate (YYYY-MM-DD) and an endTime (HH:mm).
 * Uses Africa/Lagos timezone (WAT, UTC+1).
 * E.g. workDate="2026-10-01", endTime="18:00" -> "2026-10-01T17:00:00.000Z"
 */
export function getLagosScheduledEndUtc(workDate: string, endTimeStr: string = '18:00'): string {
  const [hStr, mStr] = (endTimeStr || '18:00').split(':');
  const h = String(parseInt(hStr, 10) || 18).padStart(2, '0');
  const m = String(parseInt(mStr, 10) || 0).padStart(2, '0');
  const lagosIso = `${workDate}T${h}:${m}:00+01:00`;
  return new Date(lagosIso).toISOString();
}


