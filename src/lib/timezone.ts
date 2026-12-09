export const COLOMBO_TZ = "Asia/Colombo";
export const COLOMBO_OFFSET = "+05:30";
export const COLOMBO_OFFSET_MINUTES = 330;

/**
 * Parses a YYYY-MM-DD date string into integer year, month (1-12), day (1-31).
 */
export function parseLocalDate(dateStr: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid date format '${dateStr}', expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = daysInMonth(year, month);
  if (month < 1 || month > 12 || day < 1 || day > maxDay) {
    throw new Error(`Invalid calendar date '${dateStr}'`);
  }
  return { year, month, day };
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  const table = [0, 31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return table[month] ?? 30;
}

/**
 * Adds deltaDays to a YYYY-MM-DD calendar date deterministically without timezone drift.
 */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseLocalDate(dateStr);
  const utcMs = Date.UTC(year, month - 1, day) + deltaDays * 86_400_000;
  const d = new Date(utcMs);
  return formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Returns day of week (0 = Sunday .. 6 = Saturday) for a YYYY-MM-DD date in Asia/Colombo.
 */
export function getWeekdayForDate(dateStr: string): number {
  const { year, month, day } = parseLocalDate(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Month addition preserving anchorDay (1..31); clamps to last day of target month if shorter.
 * e.g. anchorDay=31 from 2026-01-31: +1 month -> 2026-02-28, +2 months -> 2026-03-31.
 */
export function addMonthsAnchored(
  startYear: number,
  startMonth: number,
  monthsToAdd: number,
  anchorDay: number
): string {
  const totalMonths = (startYear * 12 + (startMonth - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return formatYmd(targetYear, targetMonth, clampedDay);
}

/**
 * Combines a local Asia/Colombo YYYY-MM-DD and HH:mm into a Date (exact instant).
 */
export function colomboDateTimeToDate(dateStr: string, timeStr: string): Date {
  parseLocalDate(dateStr);
  const m = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!m) {
    throw new Error(`Invalid time format '${timeStr}', expected HH:mm`);
  }
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    throw new Error(`Invalid time value '${timeStr}'`);
  }
  return new Date(`${dateStr}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`);
}

export function colomboDateTimeToIso(dateStr: string, timeStr: string): string {
  return colomboDateTimeToDate(dateStr, timeStr).toISOString();
}

/**
 * Extracts YYYY-MM-DD in Asia/Colombo for any Date or ISO timestamp.
 */
export function toColomboDateString(input: Date | string = new Date()): string {
  const d = typeof input === "string" ? new Date(input) : input;
  const shifted = new Date(d.getTime() + COLOMBO_OFFSET_MINUTES * 60_000);
  return formatYmd(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

/**
 * Extracts HH:mm in Asia/Colombo for any Date or ISO timestamp.
 */
export function toColomboTimeString(input: Date | string = new Date()): string {
  const d = typeof input === "string" ? new Date(input) : input;
  const shifted = new Date(d.getTime() + COLOMBO_OFFSET_MINUTES * 60_000);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Human-friendly formatting in Asia/Colombo.
 */
export function formatColomboDisplay(
  input: Date | string | null | undefined,
  mode: "date" | "time" | "datetime" = "datetime"
): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";

  if (mode === "date") {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: COLOMBO_TZ,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  }
  if (mode === "time") {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: COLOMBO_TZ,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: COLOMBO_TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function getColomboDayBounds(dateStr: string): {
  startIso: string;
  endIso: string;
} {
  const start = colomboDateTimeToDate(dateStr, "00:00");
  const nextDate = addCalendarDays(dateStr, 1);
  const end = colomboDateTimeToDate(nextDate, "00:00");
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}
