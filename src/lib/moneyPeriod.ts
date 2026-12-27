// The dates a figures screen is showing, and what to compare them with.
//
// One module, so This month, By treatment & therapist, For your accountant and
// How it's going all mean the same thing by "This month". Calendar periods
// rather than "30d": an owner thinks in months, a bank asks about months, and
// "90 days" once covered 91 of them. Date keys are `YYYY-MM-DD` in the clinic's
// zone. No React, no database.

export type PeriodKey =
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "this_year"
  | "financial_year"
  | "all"
  | "custom";

export type Period = { key: PeriodKey; from: string; to: string };

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  this_month: "This month",
  last_month: "Last month",
  last_3_months: "Last 3 months",
  this_year: "This year",
  financial_year: "This financial year",
  all: "All time",
  custom: "Your own dates",
};

/** The short row every screen offers. */
export const PERIOD_CHOICES: PeriodKey[] = ["this_month", "last_month", "last_3_months", "this_year", "all"];
/** The accountant's row: a year there runs April to March. */
export const ACCOUNTANT_PERIOD_CHOICES: PeriodKey[] = [
  "this_month",
  "last_month",
  "last_3_months",
  "financial_year",
  "all",
];

function parts(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

/** Month may run outside 1-12; day 0 is the last day of the month before. */
function keyOf(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(key: string, days: number): string {
  const { y, m, d } = parts(key);
  return keyOf(y, m, d + days);
}

/** Both ends included. */
export function daysCovered(from: string, to: string): number {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
}

/**
 * The dates a choice stands for, up to today. `earliest` is the first session
 * on the books, which is where "All time" starts.
 */
export function periodFor(key: Exclude<PeriodKey, "custom">, today: string, earliest: string | null): Period {
  const { y, m } = parts(today);
  switch (key) {
    case "this_month":
      return { key, from: keyOf(y, m, 1), to: today };
    case "last_month":
      return { key, from: keyOf(y, m - 1, 1), to: keyOf(y, m, 0) };
    case "last_3_months":
      return { key, from: keyOf(y, m - 2, 1), to: today };
    case "this_year":
      return { key, from: keyOf(y, 1, 1), to: today };
    case "financial_year":
      return { key, from: keyOf(m >= 4 ? y : y - 1, 4, 1), to: today };
    case "all":
      return { key, from: earliest && earliest < today ? earliest : today, to: today };
  }
}

/**
 * The stretch before it, and how to say its name in "12% more than ___".
 * A part-month is set against the same days of the month before, never the
 * whole of it: on the 5th that would always read as a collapse.
 */
export function comparisonFor(period: Period): { from: string; to: string; name: string } | null {
  const { from, to } = period;
  if (period.key === "all") return null;
  if (period.key === "this_month") {
    const { y, m, d } = parts(to);
    const prev = parts(keyOf(y, m - 1, 1));
    return {
      from: keyOf(prev.y, prev.m, 1),
      to: keyOf(prev.y, prev.m, Math.min(d, daysInMonth(prev.y, prev.m))),
      name: "the same days last month",
    };
  }
  if (period.key === "last_month") {
    const { y, m } = parts(from);
    return { from: keyOf(y, m - 1, 1), to: keyOf(y, m, 0), name: "the month before" };
  }
  if (period.key === "this_year" || period.key === "financial_year") {
    const a = parts(from);
    const b = parts(to);
    return {
      from: keyOf(a.y - 1, a.m, a.d),
      to: keyOf(b.y - 1, b.m, Math.min(b.d, daysInMonth(b.y - 1, b.m))),
      name: "the same time last year",
    };
  }
  const days = daysCovered(from, to);
  return {
    from: addDays(from, -days),
    to: addDays(from, -1),
    name: days === 1 ? "the day before" : `the ${days} days before`,
  };
}

/** The clinic's midnights around a period, `toMs` being the first instant after it. */
export function periodMs({ from, to }: { from: string; to: string }): { fromMs: number; toMs: number } {
  return {
    fromMs: new Date(`${from}T00:00:00+05:30`).getTime(),
    toMs: new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000,
  };
}

/** The day of the first dated session, for "All time". */
export function earliestDay(slotTimes: (string | null)[], dayKey: (iso: string) => string): string | null {
  let earliest: number | null = null;
  for (const slot of slotTimes) {
    if (!slot) continue;
    const ms = Date.parse(slot);
    if (Number.isNaN(ms)) continue;
    if (earliest === null || ms < earliest) earliest = ms;
  }
  return earliest === null ? null : dayKey(new Date(earliest).toISOString());
}
