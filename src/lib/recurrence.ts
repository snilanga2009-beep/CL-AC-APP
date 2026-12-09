import {
  addCalendarDays,
  addMonthsAnchored,
  colomboDateTimeToDate,
  formatColomboDisplay,
  getWeekdayForDate,
  parseLocalDate,
} from "./timezone";
import { PlanFrequency } from "./types";

export interface RecurrenceSpec {
  frequency: PlanFrequency;
  startDate: string; // YYYY-MM-DD in Asia/Colombo
  effectiveFromDate?: string; // YYYY-MM-DD in Asia/Colombo
  endDate?: string | null; // optional YYYY-MM-DD inclusive
  weekdays?: number[]; // 0=Sun..6=Sat for SELECTED_WEEKDAYS
  anchorDayOfMonth?: number; // 1..31; defaults to day of startDate
  localStartTime: string; // HH:mm in Asia/Colombo
  durationMinutes: number;
}

export interface OccurrencePreview {
  occurrenceDate: string;
  localStartTime: string;
  scheduledStartIso: string;
  scheduledEndIso: string;
  displayColombo: string;
  weekdayName: string;
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function monthStepForFrequency(freq: PlanFrequency): number | null {
  switch (freq) {
    case "MONTHLY":
      return 1;
    case "QUARTERLY":
      return 3;
    case "SEMI_ANNUAL":
      return 6;
    case "ANNUAL":
      return 12;
    default:
      return null;
  }
}

/**
 * Generates occurrence YYYY-MM-DD dates in Asia/Colombo within [windowStartDate, windowEndDate]
 * (or up to maxCount occurrences starting >= windowStartDate).
 */
export function generateOccurrenceDates(
  spec: RecurrenceSpec,
  options: {
    windowStartDate?: string;
    windowEndDate?: string;
    maxCount?: number;
  }
): string[] {
  const parsedStart = parseLocalDate(spec.startDate);
  const anchorDay = spec.anchorDayOfMonth ?? parsedStart.day;
  const minDate =
    options.windowStartDate && options.windowStartDate > spec.startDate
      ? options.windowStartDate
      : spec.effectiveFromDate && spec.effectiveFromDate > spec.startDate
      ? spec.effectiveFromDate
      : spec.startDate;

  const hardEndDate = (() => {
    if (spec.endDate && options.windowEndDate) {
      return spec.endDate < options.windowEndDate
        ? spec.endDate
        : options.windowEndDate;
    }
    return spec.endDate || options.windowEndDate || null;
  })();

  if (hardEndDate && hardEndDate < minDate) {
    return [];
  }

  const maxCount = options.maxCount ?? 1000;
  const results: string[] = [];
  const monthStep = monthStepForFrequency(spec.frequency);

  if (monthStep !== null) {
    let stepIndex = 0;
    while (results.length < maxCount && stepIndex < 2400) {
      const candidate = addMonthsAnchored(
        parsedStart.year,
        parsedStart.month,
        stepIndex * monthStep,
        anchorDay
      );
      stepIndex++;
      if (candidate < spec.startDate) continue;
      if (hardEndDate && candidate > hardEndDate) break;
      if (candidate >= minDate) {
        results.push(candidate);
      }
    }
    return results;
  }

  if (spec.frequency === "DAILY") {
    let cursor = minDate > spec.startDate ? minDate : spec.startDate;
    let safety = 0;
    while (results.length < maxCount && safety < 5000) {
      safety++;
      if (hardEndDate && cursor > hardEndDate) break;
      results.push(cursor);
      cursor = addCalendarDays(cursor, 1);
    }
    return results;
  }

  if (spec.frequency === "WEEKLY") {
    let cursor = spec.startDate;
    let safety = 0;
    while (results.length < maxCount && safety < 5000) {
      safety++;
      if (hardEndDate && cursor > hardEndDate) break;
      if (cursor >= minDate) {
        results.push(cursor);
      }
      cursor = addCalendarDays(cursor, 7);
    }
    return results;
  }

  if (spec.frequency === "SELECTED_WEEKDAYS") {
    const allowed = Array.from(
      new Set((spec.weekdays ?? []).filter((d) => d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
    if (allowed.length === 0) {
      throw new Error(
        "SELECTED_WEEKDAYS frequency requires at least one weekday (0=Sun..6=Sat)"
      );
    }
    const allowedSet = new Set(allowed);
    let cursor = minDate > spec.startDate ? minDate : spec.startDate;
    let safety = 0;
    while (results.length < maxCount && safety < 5000) {
      safety++;
      if (hardEndDate && cursor > hardEndDate) break;
      if (allowedSet.has(getWeekdayForDate(cursor))) {
        results.push(cursor);
      }
      cursor = addCalendarDays(cursor, 1);
    }
    return results;
  }

  return results;
}

/**
 * Previews the next N (default 5) visit occurrences in Asia/Colombo before saving a plan.
 */
export function previewNextOccurrences(
  spec: RecurrenceSpec,
  count = 5,
  fromDate?: string
): OccurrencePreview[] {
  const dates = generateOccurrenceDates(spec, {
    windowStartDate: fromDate ?? spec.startDate,
    maxCount: count,
  });

  return dates.map((occurrenceDate) => {
    const start = colomboDateTimeToDate(occurrenceDate, spec.localStartTime);
    const end = new Date(start.getTime() + spec.durationMinutes * 60_000);
    const weekday = getWeekdayForDate(occurrenceDate);
    return {
      occurrenceDate,
      localStartTime: spec.localStartTime,
      scheduledStartIso: start.toISOString(),
      scheduledEndIso: end.toISOString(),
      displayColombo: `${WEEKDAY_NAMES[weekday]}, ${formatColomboDisplay(
        start,
        "date"
      )} · ${formatColomboDisplay(start, "time")} – ${formatColomboDisplay(
        end,
        "time"
      )} (Asia/Colombo)`,
      weekdayName: WEEKDAY_NAMES[weekday],
    };
  });
}

/**
 * Computes the single next occurrence date from an actual completion date (YYYY-MM-DD in Asia/Colombo)
 * for AC Preventive Service plans in COMPLETION_BASED mode.
 */
export function computeNextCompletionBasedDate(
  actualCompletionDateColombo: string,
  frequency: PlanFrequency,
  weekdays: number[] = []
): string {
  const parsed = parseLocalDate(actualCompletionDateColombo);
  const monthStep = monthStepForFrequency(frequency);
  if (monthStep !== null) {
    return addMonthsAnchored(parsed.year, parsed.month, monthStep, parsed.day);
  }
  if (frequency === "DAILY") {
    return addCalendarDays(actualCompletionDateColombo, 1);
  }
  if (frequency === "WEEKLY") {
    return addCalendarDays(actualCompletionDateColombo, 7);
  }
  if (frequency === "SELECTED_WEEKDAYS") {
    const allowed = new Set(weekdays.filter((d) => d >= 0 && d <= 6));
    if (allowed.size === 0) {
      return addCalendarDays(actualCompletionDateColombo, 7);
    }
    let cursor = addCalendarDays(actualCompletionDateColombo, 1);
    for (let i = 0; i < 14; i++) {
      if (allowed.has(getWeekdayForDate(cursor))) {
        return cursor;
      }
      cursor = addCalendarDays(cursor, 1);
    }
  }
  return addCalendarDays(actualCompletionDateColombo, 30);
}
