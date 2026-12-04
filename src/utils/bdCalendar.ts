const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export interface DhakaDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  monthKey: string; // YYYY-MM
}

export function formatMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey);
  if (!match) {
    throw new Error(`Invalid monthKey: ${monthKey}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

export function toDhakaParts(date: Date = new Date()): DhakaDateParts {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return {
    year,
    month,
    day,
    monthKey: formatMonthKey(year, month),
  };
}

export function getNextMonthKey(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  if (month === 12) {
    return formatMonthKey(year + 1, 1);
  }
  return formatMonthKey(year, month + 1);
}

export function compareMonthKey(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function enumerateMonthKeys(fromMonthKey: string, toMonthKey: string): string[] {
  if (compareMonthKey(fromMonthKey, toMonthKey) > 0) {
    return [];
  }
  const result: string[] = [];
  let cursor = fromMonthKey;
  while (compareMonthKey(cursor, toMonthKey) <= 0) {
    result.push(cursor);
    cursor = getNextMonthKey(cursor);
  }
  return result;
}

/**
 * No-proration rule:
 * - If subscription starts on the 1st day of the month in Asia/Dhaka, that month is eligible.
 * - If it starts after the 1st (e.g. 20 October), the first eligible obligation is the next month (November).
 */
export function computeFirstEligibleMonthKey(startDate: Date): string {
  const parts = toDhakaParts(startDate);
  if (parts.day === 1) {
    return parts.monthKey;
  }
  return getNextMonthKey(parts.monthKey);
}

/**
 * Computes the next eligible month when resuming a paused subscription.
 * Resuming never retroactively generates dues for missed paused months:
 * - If resumed on the 1st in Asia/Dhaka, current month is eligible; otherwise next month.
 */
export function computeResumeEligibleMonthKey(
  resumeDate: Date,
  firstEligibleMonthKey: string
): string {
  const candidate = computeFirstEligibleMonthKey(resumeDate);
  return compareMonthKey(candidate, firstEligibleMonthKey) >= 0
    ? candidate
    : firstEligibleMonthKey;
}

/**
 * Due date is the 5th of the month in Asia/Dhaka (weekends/holidays do not shift).
 * Overdue starts at 00:00:00 on the 6th day in Asia/Dhaka.
 */
export function computeDueTimestamps(
  monthKey: string,
  dueDay = 5
): { dueDate: Date; overdueStartsAt: Date } {
  const { year, month } = parseMonthKey(monthKey);
  const dueUtcMs = Date.UTC(year, month - 1, dueDay, 0, 0, 0) - DHAKA_OFFSET_MS;
  const overdueUtcMs =
    Date.UTC(year, month - 1, dueDay + 1, 0, 0, 0) - DHAKA_OFFSET_MS;
  return {
    dueDate: new Date(dueUtcMs),
    overdueStartsAt: new Date(overdueUtcMs),
  };
}

export function isDueOverdue(
  remainingBalancePaisa: number,
  overdueStartsAt: Date,
  now: Date = new Date()
): boolean {
  return remainingBalancePaisa > 0 && now.getTime() >= overdueStartsAt.getTime();
}
