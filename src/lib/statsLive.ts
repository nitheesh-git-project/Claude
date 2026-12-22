// The stats page's Live View: what is happening now, on a globe, with today's
// figures beside it. The cards and what each one counts follow the shop
// dashboard the clinic asked for; the words under a card say what the step
// is here, where a "cart" is a booking.
//
// Pure: rows in, a view out. The rows are today's only (statsLiveServer.ts),
// and sales are counted by the same function as the Analytics section
// (salesOf), so the two cannot disagree about today.
//
// Nobody is named and nothing points at a person: a dot is a town or a
// country, and how many.

import { DAY_MS, isCaptured, MINUTE_MS, ms, type BentoCtx } from "./statsBentoCommon";
import type { BActivity, BAppt, BentoInputs, BPackage, BPayment } from "./statsBentoInputs";
import { add, inSpan, salesOf, signed, totalSales, type Sale } from "./statsBentoAnalytics";
import { inr } from "./statsBentoCommon";
import { istDayStart } from "./statsBento";
import { locate } from "./globePlaces";
import type { GaInput, GaLiveInput } from "./googleAnalyticsReport";

/** "Right now". */
export const LIVE_NOW_MS = 5 * MINUTE_MS;
/** What customers are doing. */
export const LIVE_STEPS_MS = 10 * MINUTE_MS;
/** How long a visitor keeps a dot. */
export const LIVE_DOT_MS = 30 * MINUTE_MS;

export type LiveRows = {
  payments: BPayment[] | null;
  /** The sessions today's payments paid for, today's bookings and today's cash. */
  appointments: BAppt[] | null;
  packages: Pick<BPackage, "id" | "category_id" | "pricing_country">[] | null;
  categories: { id: string; title: string }[] | null;
  razorpayRefunds: BentoInputs["razorpayRefunds"];
  cookies: { visitor_id: string; country: string | null; created_at: string }[] | null;
  activity: Pick<BActivity, "actor_id" | "actor_role" | "created_at">[] | null;
  gaLive: GaLiveInput;
  ga: GaInput;
};

export type LiveDot = { lat: number; lon: number; n: number; label: string };
export type LiveShare = { label: string; value: string; pct: number };

/** Every figure is null when it could not be read: the card says so, never a zero. */
export type LiveView = {
  asOfMs: number;
  visitorsNow: number | null;
  totalSales: string | null;
  sessions: number | null;
  orders: number | null;
  behaviour: { carts: number; checkingOut: number; purchased: number } | null;
  locations: LiveShare[] | null;
  customers: { fresh: number; returning: number } | null;
  products: LiveShare[] | null;
  visitorDots: LiveDot[];
  orderDots: LiveDot[];
};

/** The larger of two counts of the same people. Neither source sees everybody
 *  (Google only those who allowed it, the site only those who answered the
 *  cookie pop-up or signed in), and adding them would count some twice.
 *  Unknown when either failed: the other alone would pass a smaller figure off
 *  as the whole. Google never connected is not a failure. */
function larger(google: { state: GaInput["state"] }, itsCount: number | null, own: number | null): number | null {
  if (own === null || google.state === "unreadable") return null;
  return Math.max(itsCount ?? 0, own);
}

/** Everyone the site itself saw since a moment: cookie answers and signed-in people. */
function seenSince(r: LiveRows, since: number): number | null {
  if (!r.cookies || !r.activity) return null;
  const visitors = new Set(r.cookies.filter((x) => (ms(x.created_at) ?? 0) >= since).map((x) => x.visitor_id));
  const people = new Set(r.activity.filter((x) => x.actor_id && x.actor_role !== "system" && (ms(x.created_at) ?? 0) >= since).map((x) => x.actor_id));
  return visitors.size + people.size;
}

/** The largest five, as bars against the largest. */
function top(by: Map<string, number>, text: (v: number) => string): LiveShare[] {
  const rows = [...by.entries()].filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 5);
  const max = rows[0]?.[1] ?? 1;
  return rows.map(([label, v]) => ({ label, value: text(v), pct: (v / max) * 100 }));
}

function sum<T>(rows: readonly T[], key: (r: T) => string, value: (r: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(key(r), (out.get(key(r)) ?? 0) + value(r));
  return out;
}

/** One dot a place, with how many. */
function dots(rows: { city: string | null; country: string | null; n: number }[]): LiveDot[] {
  const out = new Map<string, LiveDot>();
  for (const r of rows) {
    const at = locate(r.city, r.country);
    if (!at) continue;
    const had = out.get(at.label);
    if (had) had.n += r.n;
    else out.set(at.label, { ...at, n: r.n });
  }
  return [...out.values()].sort((x, y) => y.n - x.n || x.label.localeCompare(y.label));
}

/** "Knee pain", "Knee pain programme", "Knee pain home visit": what a sale was for. */
function product(s: Sale): string {
  if (s.kind === "Home-visit packs") return "Home-visit pack";
  if (s.condition === "No condition set") return s.kind === "Programmes" ? "Programme" : s.kind === "Home visits" ? "Home visit" : "Session";
  return s.kind === "Programmes" ? `${s.condition} programme` : s.kind === "Home visits" ? `${s.condition} home visit` : s.condition;
}

const count = (n: number) => n.toLocaleString("en-IN");

export function buildLiveView(r: LiveRows, nowMs: number): LiveView {
  const today = { fromMs: istDayStart(nowMs), toMs: istDayStart(nowMs) + DAY_MS };
  const ctx = { inputs: { nowMs, ...r } as unknown as BentoInputs, f: { range: "today", mode: "all", country: "all" }, nowMs } as BentoCtx;
  // Without the packages or conditions a sale would lose its name, and a pack its country.
  const all = r.packages && r.categories ? salesOf(ctx) : null;
  const sales = all?.sales.filter(inSpan(today)) ?? null;
  const live = r.gaLive.state === "ok" ? r.gaLive.data : null;
  const gaToday = r.ga.state === "ok" ? r.ga.data : null;

  // Today's visits: Google's day report runs behind, so never below what the site saw itself.
  const todayKey = new Date(nowMs + 330 * MINUTE_MS).toISOString().slice(0, 10);
  const gaSessions = gaToday ? add(gaToday.daily.filter((d) => d.date === todayKey), (d) => d.sessions) : null;

  const freshSince = nowMs - LIVE_STEPS_MS;
  const recent = (t: string | null) => (ms(t) ?? 0) >= freshSince;
  let behaviour: LiveView["behaviour"] = null;
  const stepsFailed = r.gaLive.state === "unreadable" || (live !== null && live.steps === null);
  if (r.payments && r.appointments && !stepsFailed) {
    const paid = new Set(r.payments.filter((p) => isCaptured(p) && recent(p.captured_at)).map((p) => p.patient_id));
    const opened = new Set([...paid, ...r.payments.filter((p) => recent(p.created_at)).map((p) => p.patient_id)]);
    const started = new Set([...opened, ...r.appointments.filter((a) => recent(a.created_at)).map((a) => a.patient_id)]);
    // Each step is part of the one before it, so none may be larger.
    const checkingOut = Math.max(opened.size, live?.steps?.openedCheckout ?? 0);
    behaviour = { carts: Math.max(started.size, live?.steps?.pickedTime ?? 0, checkingOut), checkingOut, purchased: paid.size };
  }

  let customers: LiveView["customers"] = null;
  if (all && sales) {
    // As Analytics counts it: today's payment is not their first ever, even if the first was this morning.
    const seen = new Set<string>();
    const [everyone, back] = [new Set<string>(), new Set<string>()];
    for (const s of all.sales) {
      if (!s.patientId || s.t >= today.toMs) continue;
      if (s.t >= today.fromMs) {
        everyone.add(s.patientId);
        if (seen.has(s.patientId)) back.add(s.patientId);
      }
      seen.add(s.patientId);
    }
    customers = { fresh: everyone.size - back.size, returning: back.size };
  }

  // Where today's visitors are: Google's towns when it has any, else the countries the cookie pop-up saw.
  const towns = gaToday?.byRange.today.cities.length ? gaToday.byRange.today.cities : (live?.places ?? []);
  const place = (city: string | null, country: string | null) => locate(city, country)?.label ?? "Somewhere else";
  const visitorCountries = [...new Map((r.cookies ?? []).filter((x) => (ms(x.created_at) ?? 0) >= today.fromMs).map((x) => [x.visitor_id, x.country])).values()];
  const known = (city: string) => (city && city !== "Unknown city" ? city : null);
  const locations = r.ga.state === "unreadable"
    ? null
    : towns.length
    ? top(sum(towns, (t) => place(known(t.city), t.country), (t) => t.users), count)
    : r.cookies && top(sum(visitorCountries, (c) => place(null, c), () => 1), count);

  const dotCookies = [...new Map((r.cookies ?? []).filter((x) => (ms(x.created_at) ?? 0) >= nowMs - LIVE_DOT_MS).map((x) => [x.visitor_id, x.country])).values()];
  return {
    asOfMs: nowMs,
    visitorsNow: larger(r.gaLive, live?.now ?? null, seenSince(r, nowMs - LIVE_NOW_MS)),
    totalSales: all ? signed(totalSales(all, today)) : null,
    sessions: larger(r.ga, gaSessions, seenSince(r, today.fromMs)),
    orders: sales?.length ?? null,
    behaviour,
    locations,
    customers,
    products: sales && top(sum(sales, product, (s) => s.paise), inr),
    visitorDots: dots(live?.places.length ? live.places.map((p) => ({ city: known(p.city), country: p.country, n: p.users })) : dotCookies.map((country) => ({ city: null, country, n: 1 }))),
    orderDots: dots((sales ?? []).map((s) => ({ city: s.city, country: s.country, n: 1 }))),
  };
}
