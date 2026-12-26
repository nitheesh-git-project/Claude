// The stats page's time range picker (/stats): the stretch being picked,
// how a calendar month lays out, and what the picked stretch would show.
//
// Dependency-free and pure so the picker's rules can be tested without a
// browser. Every check defers to parseCustomRange in statsBento.ts, the same
// reading the server makes of the address, so the picker can never offer a
// stretch the page would refuse.

import {
  bentoFilterBounds,
  bentoFilterPreviousBounds,
  bentoFiltersLabel,
  customRangeLimits,
  istDateKey,
  istDayStart,
  istDayStartOfKey,
  istTimeKey,
  parseCustomRange,
  type BentoFilters,
} from "./statsBento";

/** A start time that means "from the start of the day", and an end time that means "to the end of it". */
export const DAY_START_TIME = "00:00";
export const DAY_END_TIME = "23:59";

/**
 * The stretch being picked, IST: days "YYYY-MM-DD"; times as typed (read by
 * parseTimeKey, so "9:30", "0930" and "6pm" all count; empty is the whole
 * day); an empty end day is still being picked.
 */
export type RangeDraft = { startDay: string; startTime: string; endDay: string; endTime: string; untilNow: boolean };

const DAY_MS = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The picker's starting point: the stretch the page shows now, in days and times. */
export function draftFromFilters(f: BentoFilters, nowMs: number): RangeDraft {
  const { min } = customRangeLimits(nowMs);
  const { fromMs, toMs } = bentoFilterBounds(f, nowMs);
  const floor = istDayStartOfKey(min) as number;
  const start = Math.max(fromMs, floor);
  // Windows ending now, and a picked stretch "until now", keep moving.
  const untilNow = f.range === "15m" || f.range === "1h" || f.range === "6h" || f.range === "24h" || (f.range === "custom" && f.custom?.to === "now");
  const endsAtMidnight = toMs === istDayStart(toMs);
  return {
    startDay: istDateKey(start),
    startTime: istTimeKey(start),
    endDay: istDateKey(untilNow ? nowMs : toMs - 1),
    endTime: untilNow ? DAY_END_TIME : endsAtMidnight ? DAY_END_TIME : istTimeKey(toMs),
    untilNow,
  };
}

/**
 * A time as typed, as "HH:MM" on the 24-hour clock: "9" and "9:30" and
 * "0930" and "21:05" and "6pm" and "6:30 am". Empty is `fallback` (the start
 * or end of the day); anything else is null.
 */
export function parseTimeKey(text: string, fallback: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, "").replace(/\./g, ":");
  if (!t) return fallback;
  const m = /^(\d{1,2})(?::?(\d{2}))?(am|pm)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "pm" ? 12 : 0);
  }
  if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** The address's `from` and `to` for a draft: whole days stay days, "until now" is "now"; null while a part is missing or unreadable. */
export function draftParams(d: RangeDraft): { from: string; to: string } | null {
  if (!d.startDay || (!d.untilNow && !d.endDay)) return null;
  const start = parseTimeKey(d.startTime, DAY_START_TIME);
  const end = d.untilNow ? DAY_END_TIME : parseTimeKey(d.endTime, DAY_END_TIME);
  if (start === null || end === null) return null;
  const from = start === DAY_START_TIME ? d.startDay : `${d.startDay}T${start}`;
  const to = d.untilNow ? "now" : end === DAY_END_TIME ? d.endDay : `${d.endDay}T${end}`;
  return { from, to };
}

/** "3 November", for a limit in a sentence. */
function longDay(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** What is wrong with a draft, in words, or "" when the page would show it. */
export function draftProblem(d: RangeDraft, nowMs: number): string {
  if (!d.startDay) return "Pick the first day on the calendar.";
  if (!d.untilNow && !d.endDay) return "Now pick the last day, or tick Until now.";
  if (parseTimeKey(d.startTime, DAY_START_TIME) === null) return "Type the start time as HH:MM on the 24-hour clock, like 09:30.";
  if (!d.untilNow && parseTimeKey(d.endTime, DAY_END_TIME) === null) return "Type the end time as HH:MM on the 24-hour clock, like 18:00.";
  const p = draftParams(d) as { from: string; to: string };
  if (parseCustomRange(p.from, p.to, nowMs)) return "";
  const { min, max } = customRangeLimits(nowMs);
  if (d.startDay < min) return `Figures reach back 90 days at most, to ${longDay(min)}.`;
  if (d.startDay > max || (!d.untilNow && d.endDay > max)) return "Pick days up to today.";
  if (istDayStartOfKey(d.startDay) === null || (!d.untilNow && istDayStartOfKey(d.endDay) === null)) return "Pick a real day.";
  return "The start is after the end. Pick an earlier start or a later end.";
}

/**
 * A day clicked on the calendar: the first click starts a stretch, the second
 * ends it (either way round). With "Until now" ticked, a click moves the start.
 */
export function pickDay(d: RangeDraft, day: string): RangeDraft {
  if (d.untilNow) return { ...d, startDay: day };
  if (d.startDay && !d.endDay) {
    return day < d.startDay ? { ...d, startDay: day, endDay: d.startDay } : { ...d, endDay: day };
  }
  return { ...d, startDay: day, endDay: "" };
}

/** What the picked stretch would show, and what it is compared with; null while it can't be shown. */
export function draftSummary(d: RangeDraft, nowMs: number): { label: string; vs: string } | null {
  const p = draftParams(d);
  const custom = p ? parseCustomRange(p.from, p.to, nowMs) : null;
  if (!custom) return null;
  const f: BentoFilters = { range: "custom", mode: "all", country: "all", custom };
  return { label: bentoFiltersLabel(f), vs: bentoFilterPreviousBounds(f, nowMs)?.label ?? "" };
}

/** A month as the calendar draws it: weeks from Monday, blanks before the 1st and after the last. */
export function monthCells(year: number, month0: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const days = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${year}-${String(month0 + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** The month a day falls in, and the month `n` later (or earlier). */
export function monthOf(key: string): { year: number; month0: number } {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month0: m - 1 };
}
export function addMonths(at: { year: number; month0: number }, n: number): { year: number; month0: number } {
  const i = at.year * 12 + at.month0 + n;
  return { year: Math.floor(i / 12), month0: ((i % 12) + 12) % 12 };
}
export function monthTitle(at: { year: number; month0: number }): string {
  return `${MONTHS[at.month0]} ${at.year}`;
}

/** "Saturday 12 December 2026", for a day's button to say aloud. */
export function dayName(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "Sat 12 Dec", for a picked day's box. */
export function dayShort(key: string): string {
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

/** The day `n` days from `key`, "YYYY-MM-DD". */
export function shiftDay(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}
