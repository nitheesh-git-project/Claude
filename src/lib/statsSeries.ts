// The maths behind the Analytics section's line charts (/stats): how a time
// range splits into points, the same points one period earlier, and the
// scale beside them. Pure, so a chart's edges (a day not finished yet, a
// stretch picked to the minute, "All time") are tested without rendering.
//
// Every edge is an instant; every name is written in the clinic's zone.

import { formatClinicDateShort, formatClinicMonthYear, formatClinicTime, formatClinicDayDate } from "./formatDateTime";
import { formatInr } from "./formatMoney";
import { bentoFilterBounds, bentoFilterPreviousBounds, bentoFiltersLabel, istDayStart, type BentoFilters } from "./statsBento";
import { countText } from "./statsBentoBlocks";
import { formatInrCompact } from "./statsOverview";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type SeriesUnit = "count" | "paise" | "pct";

/** One stretch cut into points: where each starts, and where the last ends. */
export type SeriesSide = {
  starts: number[];
  toMs: number;
  /** Each point's name on the axis: "6 AM", "3 Dec", "Dec 2026". */
  points: string[];
  /** Each point's full name for the tooltip: "6 AM, 3 Dec". */
  names: string[];
  /** The whole stretch in the legend: "3 Dec – 9 Dec", "Last hour". */
  label: string;
};

export type SeriesBuckets = {
  now: SeriesSide;
  /** The stretch it is compared with, point for point; null for "All time". */
  before: SeriesSide | null;
  /** Points that have not started yet: the chart stops before them. */
  futureFrom: number;
  /** The point still being counted ("today so far"), or null when the stretch is over. */
  ongoing: number | null;
  /** How the stretch is cut, for a chart's title: "by day", "every 5 minutes". */
  by: string;
  /** One point, when it has a plain name: "day", "hour", "month". */
  each: "hour" | "day" | "month" | null;
  /** What the bottom of the chart counts: "Date (IST)", "Time (IST)". */
  axis: string;
};

const isMidnight = (t: number) => istDayStart(t) === t;

/** "3 Dec – 9 Dec", or "3 Dec" for one day; `toMs` is exclusive. */
export function daySpanLabel(fromMs: number, toMs: number): string {
  const first = formatClinicDateShort(fromMs);
  const last = formatClinicDateShort(toMs - 1);
  return first === last ? first : `${first} – ${last}`;
}

/** The start of the IST calendar month `months` after the one `t` is in. */
export function istMonthStart(t: number, months = 0): number {
  const d = new Date(istDayStart(t) + 330 * MINUTE);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1) - 330 * MINUTE;
}

type Step = number | "day" | "days" | "month";

/**
 * The length of one point for a stretch: enough points to show a shape, few
 * enough to read. A rate or an average (`steady`) takes several days to a
 * point on a long stretch: one order a day is 0% or 100%, which is noise.
 */
function stepFor(span: number, steady: boolean): Step {
  if (span <= 20 * MINUTE) return MINUTE;
  if (span <= 90 * MINUTE) return 5 * MINUTE;
  if (span <= 6 * HOUR) return 15 * MINUTE;
  if (span <= 12 * HOUR) return 30 * MINUTE;
  if (span <= 49 * HOUR) return HOUR;
  if (steady && span >= 14 * DAY && span <= 100 * DAY) return "days";
  if (span <= 100 * DAY) return "day";
  return "month";
}

function startsOf(fromMs: number, toMs: number, steady: boolean): { starts: number[]; step: Step } {
  const step = stepFor(toMs - fromMs, steady);
  const starts = [fromMs];
  if (step === "month") {
    for (let t = istMonthStart(fromMs, 1); t < toMs; t = istMonthStart(t, 1)) starts.push(t);
  } else if (step === "day" || step === "days") {
    // Fives up to six weeks, then sevens.
    const each = (step === "day" ? 1 : toMs - fromMs <= 42 * DAY ? 5 : 7) * DAY;
    for (let t = istDayStart(fromMs) + each; t < toMs; t += each) starts.push(t);
  } else {
    for (let t = fromMs + step; t < toMs; t += step) starts.push(t);
  }
  return { starts, step };
}

function hourName(t: number): string {
  const h = Math.floor((t - istDayStart(t)) / HOUR);
  if ((t - istDayStart(t)) % HOUR !== 0) return formatClinicTime(t);
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
}

function side(starts: number[], toMs: number, step: Step, label: string): SeriesSide {
  if (step === "month") {
    const points = starts.map((t) => formatClinicMonthYear(t));
    return { starts, toMs, points, names: points, label };
  }
  if (step === "day") {
    return { starts, toMs, points: starts.map((t) => formatClinicDateShort(t)), names: starts.map((t) => formatClinicDayDate(t)), label };
  }
  if (step === "days") {
    return { starts, toMs, points: starts.map((t) => formatClinicDateShort(t)), names: starts.map((t, i) => daySpanLabel(t, starts[i + 1] ?? toMs)), label };
  }
  const points = starts.map(hourName);
  return { starts, toMs, points, names: starts.map((t, i) => `${points[i]}, ${formatClinicDateShort(t)}`), label };
}

/** "6 hours before" from "vs the 6 hours before". */
function beforeWords(label: string): string {
  const words = label.replace(/^vs (the )?/, "");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The page's range as points, and the stretch before it cut the same way, so
 * point 3 of one sits over point 3 of the other. "All time" starts at the
 * first thing there is to show (`firstMs`) and has nothing before it.
 */
export function seriesBuckets(f: BentoFilters, nowMs: number, firstMs: number | null = null, steady = false): SeriesBuckets {
  const b = bentoFilterBounds(f, nowMs);
  const all = f.range === "all";
  const recent = istDayStart(nowMs) - 29 * DAY;
  const fromMs = all ? Math.min(recent, istDayStart(firstMs ?? recent)) : b.fromMs;
  const { starts, step } = startsOf(fromMs, b.toMs, steady);
  const whole = isMidnight(fromMs) && isMidnight(b.toMs);
  const now = side(starts, b.toMs, step, all ? "All time" : whole ? daySpanLabel(fromMs, b.toMs) : bentoFiltersLabel(f));
  const prev = bentoFilterPreviousBounds(f, nowMs);
  // The same cuts, moved back by the distance between the two stretches.
  const shift = prev ? fromMs - prev.fromMs : 0;
  const before = prev
    ? side(starts.map((t) => t - shift), prev.toMs, step, isMidnight(prev.fromMs) && isMidnight(prev.toMs) ? daySpanLabel(prev.fromMs, prev.toMs) : beforeWords(prev.label))
    : null;
  const i = starts.findIndex((t) => t > nowMs);
  const futureFrom = i < 0 ? starts.length : i;
  return { now, before, futureFrom, ongoing: b.toMs > nowMs && futureFrom > 0 ? futureFrom - 1 : null, ...cutWords(step, b.toMs - fromMs) };
}

function cutWords(step: Step, span: number): Pick<SeriesBuckets, "by" | "each" | "axis"> {
  if (step === "month") return { by: "by month", each: "month", axis: "Month" };
  if (step === "day") return { by: "by day", each: "day", axis: "Date (IST)" };
  if (step === "days") return { by: `every ${span <= 42 * DAY ? 5 : 7} days`, each: null, axis: "Date (IST)" };
  if (step === HOUR) return { by: "by hour", each: "hour", axis: "Time (IST)" };
  return { by: step === MINUTE ? "by minute" : `every ${step / MINUTE} minutes`, each: null, axis: "Time (IST)" };
}

/** Which point an instant falls in, or -1 outside the stretch. */
export function bucketOf(s: Pick<SeriesSide, "starts" | "toMs">, t: number | null): number {
  if (t === null || t < s.starts[0] || t >= s.toMs) return -1;
  let lo = 0;
  let hi = s.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s.starts[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Adds each row's value to the point it falls in. */
export function sumByBucket<T>(s: SeriesSide, rows: readonly T[], at: (r: T) => number | null, value: (r: T) => number = () => 1): number[] {
  const out = s.starts.map(() => 0);
  for (const r of rows) {
    const i = bucketOf(s, at(r));
    if (i >= 0) out[i] += value(r);
  }
  return out;
}

/** Points that have not started yet are gaps, not zeros. */
export function withoutFuture(values: (number | null)[], futureFrom: number): (number | null)[] {
  return values.map((v, i) => (i >= futureFrom ? null : v));
}

/** Part of a whole per point, 0-100; a point with no whole is a gap, not a zero. */
export function ratioSeries(part: number[], whole: number[]): (number | null)[] {
  return whole.map((w, i) => (w > 0 ? (part[i] / w) * 100 : null));
}

/** One total over another per point (an average order); no orders is a gap. */
export function averageSeries(total: number[], count: number[]): (number | null)[] {
  return count.map((n, i) => (n > 0 ? total[i] / n : null));
}

const STEPS = [1, 2, 4, 6, 8, 10];

/** The first clean figure at or above `v` whose half is clean too. */
function cleanTop(v: number, unit: SeriesUnit): number {
  // Paise count in rupees, so the scale never lands between two of them.
  const unitSize = unit === "paise" ? 100 : 1;
  const x = v / unitSize;
  if (unit === "pct" && x > 80) return 100;
  if (x <= 2) return 2 * unitSize;
  const mag = 10 ** Math.floor(Math.log10(x));
  for (const s of STEPS) if (x <= s * mag * (1 + 1e-9)) return s * mag * unitSize;
  return 10 * mag * unitSize;
}

/** Where a chart starts and ends, and the three lines drawn across it. */
export function seriesScale(values: readonly (number | null)[], unit: SeriesUnit): { lo: number; hi: number; ticks: number[] } {
  let max = 0;
  let min = 0;
  for (const v of values) {
    if (v === null) continue;
    if (v > max) max = v;
    if (v < min) min = v;
  }
  if (min < 0) {
    const top = max > 0 ? cleanTop(max, unit) : 0;
    const bottom = -cleanTop(-min, unit);
    // A dip too shallow to label apart from zero is drawn, not named.
    if (-bottom < top * 0.2) return { lo: bottom, hi: top, ticks: [0, top / 2, top] };
    return { lo: bottom, hi: top, ticks: top > 0 ? [bottom, 0, top] : [bottom, bottom / 2, 0] };
  }
  const hi = cleanTop(max, unit);
  return { lo: 0, hi, ticks: [0, hi / 2, hi] };
}

/** A point's exact value: "₹4,500", "12", "37.5%". */
export function seriesValueText(v: number, unit: SeriesUnit): string {
  if (unit === "paise") return v < 0 ? `-${formatInr(-Math.round(v))}` : formatInr(Math.round(v));
  if (unit === "pct") return `${Math.round(v * 10) / 10}%`;
  return countText(v);
}

/** The same value, short enough for the scale: "₹4.5K". */
export function seriesTickText(v: number, unit: SeriesUnit): string {
  return unit === "paise" ? formatInrCompact(v) : seriesValueText(v, unit);
}

/** The points named along the bottom: the last, and even steps back from it with `apart` pixels between two names. */
export function axisPicks(n: number, width: number, apart = 64): number[] {
  if (n <= 0) return [];
  const every = Math.max(1, Math.ceil(apart / Math.max(1, width / n)));
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i -= every) out.unshift(i);
  return out;
}

export type ChartFact = { label: string; value: string; tail?: string };

/** What a chart says in words under it: its total, its average, its best point. A rate has no total, so it gives its overall figure. */
export function chartFacts(o: { values: readonly (number | null)[]; names: readonly string[]; unit: SeriesUnit; each: string | null; average?: boolean; overall?: number | null }): ChartFact[] {
  const known = o.values.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (!known.length) return [];
  const best = known.reduce((a, x) => (x.v > a.v ? x : a));
  const total = known.reduce((t, x) => t + x.v, 0);
  const rupees = (v: number) => (o.unit === "paise" ? Math.round(v / 100) * 100 : Math.round(v * 10) / 10);
  const out: ChartFact[] = [];
  if (!o.average) out.push({ label: "Total", value: seriesValueText(total, o.unit) });
  else if (o.overall !== undefined && o.overall !== null) out.push({ label: "Overall", value: seriesValueText(rupees(o.overall), o.unit) });
  if (!o.average && o.each && known.length > 1) out.push({ label: `Average ${o.each === "hour" ? "an" : "a"} ${o.each}`, value: o.unit === "count" ? String(rupees(total / known.length)) : seriesValueText(rupees(total / known.length), o.unit) });
  if (best.v > 0 && known.length > 1) out.push({ label: o.each ? `Best ${o.each}` : "Highest", value: seriesValueText(best.v, o.unit), tail: o.names[best.i] });
  return out;
}
