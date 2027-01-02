// The one way the stats page counts a visit and who is on the site now, used
// by Today, the Dashboard, the Reports and Live View alike, so no two of them
// can show different numbers for the same thing.
//
// A visit is a row of the clinic's own record (visitRecord.ts): followed when
// the visitor agreed to analytics, counted when they did not. Days before the
// record began come from Google Analytics where it is connected, and the page
// says from which day it is which.

import { countryMatches, istDateKey, istDayStart, istDayStartOfKey, type BentoCountry } from "./statsBento";
import type { BSiteVisit, BentoInputs } from "./statsBentoInputs";
import { formatClinicDate } from "./formatDateTime";

const DAY_MS = 86_400_000;
/** "Now" means something in the last five minutes, everywhere on the page. */
export const HERE_NOW_MS = 5 * 60_000;

const time = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);

type VisitInputs = Pick<BentoInputs, "visits" | "ga">;

/** So many visits at one moment: one of the site's own, or a day of Google's. */
export type VisitCount = { t: number; n: number };

/** When the site's own record began, or null while it is empty. */
export function visitRecordStart(visits: readonly BSiteVisit[]): number | null {
  // A loop, not Math.min(...rows): tens of thousands of arguments overflow the stack.
  let first: number | null = null;
  for (const v of visits) {
    const t = time(v.started_at);
    if (Number.isFinite(t) && (first === null || t < first)) first = t;
  }
  return first;
}

/**
 * Every visit there is a count for, as rows to sum. `wholeDays` lets Google's
 * daily figures fill the days before the record began; a stretch of hours has
 * the site's own only. With a country picked only the site's own visits with
 * a known country can answer. Null when the record could not be read.
 */
export function visitCounts(i: VisitInputs, wholeDays: boolean, country: BentoCountry = "all"): VisitCount[] | null {
  if (!i.visits) return null;
  if (country !== "all") return i.visits.filter((v) => v.visitor_id && countryMatches(country, v.country)).map((v) => ({ t: time(v.started_at), n: 1 })).filter((x) => Number.isFinite(x.t));
  const own = i.visits.map((v) => ({ t: time(v.started_at), n: 1 })).filter((x) => Number.isFinite(x.t));
  const ga = i.ga?.state === "ok" ? i.ga.data.daily ?? [] : [];
  if (!wholeDays || !ga.length) return own;
  const began = visitRecordStart(i.visits);
  const firstDay = began === null ? null : istDateKey(began);
  const perDay = new Map<string, number>();
  for (const d of ga) perDay.set(d.date, (perDay.get(d.date) ?? 0) + d.sessions);
  const out = own;
  for (const [date, n] of perDay) {
    const t = istDayStartOfKey(date);
    if (t === null) continue;
    if (firstDay === null || date < firstDay) out.push({ t, n });
    else if (date === firstDay) {
      // The day it began was part over: the larger of the two, never the sum.
      const had = own.filter((x) => x.t >= t && x.t < t + DAY_MS && x.n === 1).length;
      if (n > had) out.push({ t, n: n - had });
    }
  }
  return out;
}

/** How many visits fall in a stretch. */
export function visitsIn(counts: readonly VisitCount[], b: { fromMs: number; toMs: number }): number {
  return counts.reduce((s, x) => (x.t >= b.fromMs && x.t < b.toMs ? s + x.n : s), 0);
}

/** From when visits are known at all, so nothing is compared with a time nobody counted. */
export function visitsKnownFrom(i: VisitInputs, country: BentoCountry = "all"): number {
  if (i.ga?.state === "ok" && country === "all" && (i.ga.data.daily ?? []).length) return -Infinity;
  const began = visitRecordStart(i.visits ?? []);
  return began === null ? Infinity : istDayStart(began) + DAY_MS;
}

/** Where a stretch's visits come from, when it reaches back before the record began; null when it is all the site's own. */
export function visitSourceNote(i: VisitInputs, fromMs: number): string | null {
  if (!i.visits) return null;
  const began = visitRecordStart(i.visits);
  const google = i.ga?.state === "ok";
  if (began === null) return google ? "From Google Analytics. The site's own count starts with the next visit." : "The site has counted no visit yet. It starts with the next one.";
  if (fromMs >= istDayStart(began)) return null;
  const day = formatClinicDate(began);
  return google ? `Counted by the site since ${day}. Earlier days come from Google Analytics.` : `Counted by the site since ${day}. Earlier days are not known.`;
}

type SeenInputs = {
  visits: Pick<BSiteVisit, "visitor_id" | "user_id" | "last_at">[] | null;
  cookies: { visitor_id: string; created_at: string }[] | null;
  activity: { actor_id: string | null; actor_role: string; created_at: string }[] | null;
};

/**
 * Everyone the site has seen since a moment: visitors it follows, visitors
 * who have just answered the cookie pop-up, and signed-in people who did
 * something -- each once, whichever of the three saw them. Null when any of
 * the three could not be read.
 */
export function seenSince(i: SeenInputs, sinceMs: number): { all: number; publicNow: number; signedIn: number } | null {
  if (!i.visits || !i.cookies || !i.activity) return null;
  const people = new Set<string>();
  const visitors = new Set<string>();
  const known = new Set<string>();
  for (const a of i.activity) if (a.actor_id && a.actor_role !== "system" && time(a.created_at) >= sinceMs) people.add(a.actor_id);
  for (const v of i.visits) {
    if (!v.visitor_id || !(time(v.last_at) >= sinceMs)) continue;
    if (v.user_id) {
      people.add(v.user_id);
      known.add(v.visitor_id);
    } else visitors.add(v.visitor_id);
  }
  for (const c of i.cookies) if (time(c.created_at) >= sinceMs) visitors.add(c.visitor_id);
  // One browser signed in during its visit is one person, not a person and a visitor.
  for (const id of known) visitors.delete(id);
  return { all: people.size + visitors.size, publicNow: visitors.size, signedIn: people.size };
}
