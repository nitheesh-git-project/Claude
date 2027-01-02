// Shared pieces for the Bento widget builders: the context each builder gets,
// time helpers in the clinic's zone, and how a payment or a session answers
// the page's mode and country filters. Dependency-free apart from the date
// and money formatters every screen uses.

import { formatClinicDateShort, formatClinicTime } from "./formatDateTime";
import { formatInr } from "./formatMoney";
import { formatInrCompact } from "./statsOverview";
import {
  bentoFilterBounds,
  bentoFilterPreviousBounds,
  bentoFiltersNoun,
  countryMatches,
  istDayStart,
  maskName,
  maskTherapist,
  modeMatches,
  type BentoFilters,
} from "./statsBento";
import type { BAppt, BentoInputs, BPayment } from "./statsBentoInputs";
import { compareFigures, type BentoDelta, type BetterWay } from "./statsCompare";

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;

export type BentoCtx = {
  inputs: BentoInputs;
  /** The filters this widget reads: the page's, or its own override. */
  f: BentoFilters;
  nowMs: number;
  /**
   * Full names instead of initials: only while a signed-in admin has shown
   * them, which is logged (src/app/api/admin/stats-names). Off by default.
   */
  names?: boolean;
};

/** A person as this page shows them: initials, or the full name while names are shown. */
export function person(c: Pick<BentoCtx, "names">, name: string | null | undefined): string {
  if (!c.names) return maskName(name);
  return name?.trim() || "Someone";
}

/** A therapist as this page shows them, always with the "Dr." the canvas shows. */
export function therapist(c: Pick<BentoCtx, "names">, name: string | null | undefined): string {
  if (!c.names) return maskTherapist(name);
  const full = name?.trim();
  if (!full) return "A therapist";
  return /^dr\.?\s/i.test(full) ? full : `Dr. ${full}`;
}

export function ms(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

export function within(value: string | null | undefined, b: { fromMs: number; toMs: number }): boolean {
  const t = ms(value);
  return t !== null && t >= b.fromMs && t < b.toMs;
}

export function bounds(c: Pick<BentoCtx, "f" | "nowMs">) {
  return bentoFilterBounds(c.f, c.nowMs);
}

/** The page's range inside a sentence: "in 30 days", "today", "so far". */
export function noun(c: BentoCtx): string {
  return bentoFiltersNoun(c.f);
}

/**
 * The page's range over a log kept for `days` days only. Reaching further
 * back than the log does is that many days, and says so, never a smaller
 * count under a longer name.
 */
export function logBounds(c: BentoCtx, days: number): { fromMs: number; toMs: number; noun: string } {
  const b = bounds(c);
  const today = istDayStart(c.nowMs);
  const first = today - (days - 1) * DAY_MS;
  return b.fromMs >= first ? { ...b, noun: noun(c) } : { fromMs: first, toMs: today + DAY_MS, noun: `in ${days} days` };
}

/** How long the page's own logs are kept (statsBentoServer.ts). */
export const LOG_DAYS = 90;
/** The message logs: read for eight days, so seven whole ones and today. */
export const MESSAGE_LOG_DAYS = 7;

export function previousBounds(c: BentoCtx) {
  return bentoFilterPreviousBounds(c.f, c.nowMs);
}

/**
 * A figure against the stretch before it, the same way: `figure` is asked
 * for the page's range and for the comparison's. Nothing to compare with
 * ("All time") is undefined, and the figure shows without a change.
 */
export function deltaFor(c: BentoCtx, figure: (b: { fromMs: number; toMs: number }) => number, better: BetterWay): BentoDelta | undefined {
  const prev = previousBounds(c);
  if (!prev) return undefined;
  return compareFigures(figure(bounds(c)), figure(prev), prev.label, better);
}

/** A fixed stretch (the last 14 days) against the one before it. */
export function deltaForSpan(span: { fromMs: number; toMs: number }, figure: (b: { fromMs: number; toMs: number }) => number, better: BetterWay, against: string): BentoDelta {
  const len = span.toMs - span.fromMs;
  return compareFigures(figure(span), figure({ fromMs: span.fromMs - len, toMs: span.fromMs }), against, better);
}

export const inr = formatInr;
export const inrShort = formatInrCompact;

/** "today, 6:14 pm", "yesterday, 9:00 am" or "12 Sep, 9:00 am": a time never stands without its day. */
export function whenText(value: string | null | undefined, nowMs: number): string {
  const t = ms(value);
  if (t === null) return "-";
  const today = istDayStart(nowMs);
  if (t >= today && t < today + DAY_MS) return `today, ${formatClinicTime(t)}`;
  if (t >= today - DAY_MS && t < today) return `yesterday, ${formatClinicTime(t)}`;
  if (t >= today + DAY_MS && t < today + 2 * DAY_MS) return `tomorrow, ${formatClinicTime(t)}`;
  return `${formatClinicDateShort(t)}, ${formatClinicTime(t)}`;
}

/** "today" / "1 day" / "3 days": how old something is, in whole days. */
export function ageText(value: string | null | undefined, nowMs: number): string {
  const t = ms(value);
  if (t === null) return "-";
  const days = Math.floor((istDayStart(nowMs) - istDayStart(t)) / DAY_MS);
  if (days <= 0) return "today";
  return days === 1 ? "1 day" : `${days} days`;
}

/** The hour of the day (0-23) in the clinic's zone. */
export function istHour(t: number): number {
  return Math.floor((t - istDayStart(t)) / HOUR_MS);
}

/** Day of the week in the clinic's zone, Monday 0 ... Sunday 6. */
export function istWeekday(t: number): number {
  // 1 Jan 1970 was a Thursday (3 when Monday is 0).
  return (Math.floor((t + 330 * MINUTE_MS) / DAY_MS) + 3) % 7;
}

/** N whole IST days ending today, oldest first: their start instants. */
export function lastDays(n: number, nowMs: number): number[] {
  const today = istDayStart(nowMs);
  return Array.from({ length: n }, (_, i) => today - (n - 1 - i) * DAY_MS);
}

export function dayAxis(days: number[], lastIsToday = true): string[] {
  if (days.length === 0) return [];
  const last = lastIsToday ? "Today" : formatClinicDateShort(days[days.length - 1]);
  // One or two bars (a window of hours) name their ends only, never a day twice.
  if (days.length <= 2) return [days.length === 2 ? formatClinicDateShort(days[0]) : "", "", last];
  return [formatClinicDateShort(days[0]), formatClinicDateShort(days[Math.floor(days.length / 2)]), last];
}

/** Each day's own name, for a bar's tooltip: "3 Dec", and "Today" for today. */
export function dayPoints(days: number[], lastIsToday = true): string[] {
  return days.map((d, i) => (lastIsToday && i === days.length - 1 ? "Today" : formatClinicDateShort(d)));
}

/** "6 AM", "12 PM": an hour of the day as a bar's name. */
export function hourPoint(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
}

export function perDay(times: (number | null)[], days: number[], weights?: number[]): number[] {
  const out = days.map(() => 0);
  times.forEach((t, i) => {
    if (t === null) return;
    const idx = Math.floor((t - days[0]) / DAY_MS);
    if (idx >= 0 && idx < days.length) out[idx] += weights ? weights[i] : 1;
  });
  return out;
}

// ---------------------------------------------------------------- filters

export function apptMatches(a: Pick<BAppt, "visit_mode" | "pricing_country">, f: BentoFilters): boolean {
  return modeMatches(f.mode, a.visit_mode) && countryMatches(f.country, a.pricing_country);
}

/**
 * What a payment was for, as the filters read it: a session takes its own
 * mode and country, a programme is online and priced where it was bought, a
 * home-visit pack is a home visit in India. A pay-later settlement covers
 * sessions of either kind, so it counts only when no mode is chosen.
 */
export function paymentFacts(
  p: BPayment,
  apptById: Map<string, BAppt>,
  packCountry: Map<string, string | null>
): { mode: "online" | "home_visit" | null; country: string | null } {
  if (p.target_appointment_id) {
    const a = apptById.get(p.target_appointment_id);
    if (a) return { mode: a.visit_mode, country: a.pricing_country };
  }
  if (p.purpose === "session_package") return { mode: "online", country: packCountry.get(p.target_package_purchase_id ?? "") ?? null };
  if (p.purpose === "home_visit_package") return { mode: "home_visit", country: null };
  return { mode: null, country: null };
}

export function paymentMatches(
  p: BPayment,
  f: BentoFilters,
  apptById: Map<string, BAppt>,
  packCountry: Map<string, string | null>
): boolean {
  const facts = paymentFacts(p, apptById, packCountry);
  return modeMatches(f.mode, facts.mode) && countryMatches(f.country, facts.country);
}

/** A payment that brought money in: captured, or captured and since refunded. */
export function isCaptured(p: BPayment): boolean {
  return p.status === "captured" || p.status === "refunded" || p.status === "partially_refunded";
}

export function capturedPaise(p: BPayment): number {
  return p.captured_amount_paise ?? p.amount_paise;
}

/** A short note of which filters a widget is reading, or "" for none. */
export function filterNote(f: BentoFilters): string {
  const parts: string[] = [];
  if (f.mode === "online") parts.push("Online");
  if (f.mode === "home") parts.push("Home visits");
  if (f.country === "india") parts.push("India");
  if (f.country === "abroad") parts.push("Outside India");
  return parts.join(" · ");
}

export function modeWord(mode: "online" | "home_visit"): string {
  return mode === "home_visit" ? "Home" : "Online";
}

/** A session's state as a person reads it. */
export function sessionStateWord(a: BAppt, nowMs: number): string {
  if (a.status === "cancelled") return "Cancelled";
  if (a.status === "completed") return a.no_show ? "No-show" : "Completed";
  const start = ms(a.slot_time);
  const end = start !== null ? start + (a.duration_minutes ?? 45) * MINUTE_MS : null;
  if (start !== null && end !== null && nowMs >= start && nowMs < end) return "In progress";
  if (!a.therapist_id && a.payment_status === "paid") return "Unassigned";
  if (a.payment_status !== "paid" && a.payment_terms !== "pay_later") return "Unpaid";
  return "Upcoming";
}

/** A session going ahead: paid or on agreed terms, not cancelled or done. */
export function isGoingAhead(a: BAppt): boolean {
  if (a.status === "cancelled" || a.status === "completed") return false;
  return a.payment_status === "paid" || a.payment_terms === "pay_later";
}
