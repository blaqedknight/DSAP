/**
 * Formats an ISO UTC timestamp into Africa/Lagos (WAT, UTC+1) display time.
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
  }).format(date) + ' WAT';
}

export function formatLagosDate(isoStringOrDate: string | null | undefined): string {
  if (!isoStringOrDate) return '--';
  const date = new Date(isoStringOrDate);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatLagosShortTime(isoString: string | null | undefined): string {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Returns weekday name for a YYYY-MM-DD date in Africa/Lagos timezone.
 */
export function getLagosWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    weekday: 'long',
  }).format(dt);
}

/**
 * Calculates number of scheduled working days in a date range [startDate, endDate]
 * using the staff member's working days array and Africa/Lagos timezone rules.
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
