// The stats page's Analytics section, laid out the way a shop's analytics
// page is: four headline figures with their trend, sales over time against
// the period before, how the total adds up, then cards for what sold, who
// came and how many of them paid.
//
// Every card reads the page's own range, filters and comparison, so the
// figures on this one screen always describe the same stretch. "Sales" is
// money that arrived (captured online, or cash taken at the door), by when it
// arrived -- the same rows as "Money in" -- with discounts and refunds told
// apart. Nothing here is a second set of books.

import {
  bentoDayPreset,
  bentoFiltersNoun,
  countryMatches,
  istDateKey,
  istDayStart,
  istDayStartOfKey,
  type BentoFilters,
  type BentoWidgetId,
} from "./statsBento";
import {
  countText,
  pctOf,
  plural,
  scaled,
  unreadableWidget,
  type BentoBlock,
  type BentoTone,
  type BentoWidgetData,
} from "./statsBentoBlocks";
import {
  apptMatches,
  bounds,
  capturedPaise,
  DAY_MS,
  filterNote,
  inr,
  inrShort,
  isCaptured,
  ms,
  noun,
  paymentFacts,
  paymentMatches,
  previousBounds,
  type BentoCtx,
} from "./statsBentoCommon";
import { formatClinicMonthYear } from "./formatDateTime";
import type { BAppt, BPayment } from "./statsBentoInputs";
import { countryName, funnelSteps, GA_CUSTOM_NOTE, GA_NOTE, gaSubtitle, pageWord, toneAt } from "./statsBentoLive";
import { maps } from "./statsBentoMoney";
import { compareFigures, type BentoDelta, type BetterWay } from "./statsCompare";
import {
  averageSeries,
  bucketOf,
  istMonthStart,
  ratioSeries,
  seriesBuckets,
  sumByBucket,
  withoutFuture,
  type SeriesBuckets,
  type SeriesSide,
  type SeriesUnit,
} from "./statsSeries";

type Span = { fromMs: number; toMs: number };

/** How far back the page reads its logs (statsBentoServer.ts, LOG_DAYS). */
const LOG_DAYS = 90;

// ---------------------------------------------------------------- sales, as rows

/** What was bought. The order is each kind's colour, so a filter never repaints one. */
const KINDS = ["Online sessions", "Home visits", "Programmes", "Home-visit packs", "Other"] as const;
type Kind = (typeof KINDS)[number];

export type Sale = {
  t: number;
  patientId: string | null;
  /** What the clinic received. */
  paise: number;
  /** What the price was cut by, on the session it paid for. */
  discount: number;
  kind: Kind;
  condition: string;
  promoId: string | null;
  cash: boolean;
  /** Where it was for, as far as the booking says: a home visit's city, else the country it was priced in. */
  city: string | null;
  country: string | null;
};

export type Sales = { sales: Sale[]; refunds: { t: number; paise: number }[] };

/** Every sale and refund the widget's filters let through, all time, oldest first. Null when a source could not be read. */
export function salesOf(c: BentoCtx): Sales | null {
  const { payments, appointments, razorpayRefunds } = c.inputs;
  if (!payments || !appointments || !razorpayRefunds) return null;
  const { apptById, packCountry, cats } = maps(c.inputs);
  const packCategory = new Map((c.inputs.packages ?? []).map((p) => [p.id, p.category_id]));
  const conditionOf = (id: string | null | undefined) => (id && cats.get(id)) || "No condition set";
  const sales: (Sale & { appt: string | null })[] = [];
  for (const p of payments) {
    const t = ms(p.captured_at);
    if (t === null || !isCaptured(p) || !paymentMatches(p, c.f, apptById, packCountry)) continue;
    const a = p.target_appointment_id ? apptById.get(p.target_appointment_id) : undefined;
    const facts = paymentFacts(p, apptById, packCountry);
    sales.push({
      t,
      patientId: p.patient_id,
      paise: capturedPaise(p),
      discount: a?.discount_paise ?? 0,
      kind: kindOf(p, facts.mode),
      condition: conditionOf(a?.category_id ?? packCategory.get(p.target_package_purchase_id ?? "")),
      promoId: a?.promo_code_id ?? null,
      cash: false,
      city: a?.visit_city ?? null,
      country: facts.country ?? "IN",
      appt: a?.id ?? null,
    });
  }
  for (const a of appointments) {
    const t = ms(a.cash_collected_at);
    if (t === null || !((a.cash_collected_amount_paise ?? 0) > 0) || !apptMatches(a, c.f)) continue;
    sales.push({
      t,
      patientId: a.patient_id,
      paise: a.cash_collected_amount_paise ?? 0,
      discount: a.discount_paise ?? 0,
      kind: a.visit_mode === "home_visit" ? "Home visits" : "Online sessions",
      condition: conditionOf(a.category_id),
      promoId: a.promo_code_id,
      cash: true,
      city: a.visit_city,
      country: a.pricing_country ?? "IN",
      appt: a.id,
    });
  }
  // A session paid in two goes was cut in price once: its first payment carries it.
  sales.sort((x, y) => x.t - y.t);
  const cut = new Set<string>();
  for (const s of sales) {
    if (!s.appt) continue;
    if (cut.has(s.appt)) s.discount = 0;
    cut.add(s.appt);
  }
  const refunds: Sales["refunds"] = [];
  for (const r of razorpayRefunds) {
    const t = ms(r.processed_at ?? r.first_seen_at);
    if (r.status !== "processed" || t === null) continue;
    const a: BAppt | undefined = r.appointment_id ? apptById.get(r.appointment_id) : undefined;
    // As the Refunds widget: one with no session behind it counts only with no filter on.
    if (a ? apptMatches(a, c.f) : c.f.mode === "all" && c.f.country === "all") refunds.push({ t, paise: r.amount_paise });
  }
  return { sales, refunds };
}

function kindOf(p: BPayment, mode: "online" | "home_visit" | null): Kind {
  if (p.purpose === "session_package") return "Programmes";
  if (p.purpose === "home_visit_package") return "Home-visit packs";
  if (mode === "home_visit") return "Home visits";
  return mode === "online" ? "Online sessions" : "Other";
}

export const inSpan = (b: Span) => (x: { t: number }) => x.t >= b.fromMs && x.t < b.toMs;
export const add = <T,>(rows: readonly T[], value: (r: T) => number) => rows.reduce((s, r) => s + value(r), 0);
const gross = (s: Sale) => s.paise + s.discount;

/** Gross sales, less discounts, less refunds. */
export function totalSales(d: Sales, b: Span): number {
  return add(d.sales.filter(inSpan(b)), (s) => s.paise) - add(d.refunds.filter(inSpan(b)), (r) => r.paise);
}

function firstOf(rows: readonly { t: number }[]): number | null {
  // A loop, not Math.min(...rows): tens of thousands of arguments overflow the stack.
  let first: number | null = null;
  for (const r of rows) if (first === null || r.t < first) first = r.t;
  return first;
}

// ---------------------------------------------------------------- the shapes every card shares

/** A figure against the stretch before; undefined for "All time". */
function deltaOf(c: BentoCtx, figure: (b: Span) => number, better: BetterWay = "up"): BentoDelta | undefined {
  const prev = previousBounds(c);
  return prev ? compareFigures(figure(bounds(c)), figure(prev), prev.label, better) : undefined;
}

/** The same for a rate or an average: null is "nothing to work it out from", which is not a zero to grow from. */
function rateDelta(c: BentoCtx, figure: (b: Span) => number | null): BentoDelta | undefined {
  const prev = previousBounds(c);
  const [now, was] = [figure(bounds(c)), prev && figure(prev)];
  return prev && now !== null && was !== null ? compareFigures(now, was, prev.label, "up") : undefined;
}

/** The same for the page's logs, which only reach back 90 days: a stretch before that is not known, so nothing is claimed. */
function logDelta(c: BentoCtx, figure: (b: Span) => number, better: BetterWay = "up"): BentoDelta | undefined {
  const prev = previousBounds(c);
  return prev && prev.fromMs >= logStart(c) ? deltaOf(c, figure, better) : undefined;
}

function logStart(c: BentoCtx): number {
  return istDayStart(c.nowMs) - (LOG_DAYS - 1) * DAY_MS;
}

type LineOpts = { compact?: boolean; height?: number; average?: boolean; noBefore?: boolean };

function line(label: string, unit: SeriesUnit, k: SeriesBuckets, values: (s: SeriesSide) => (number | null)[], opts: LineOpts = {}): BentoBlock {
  const { noBefore, ...rest } = opts;
  return {
    k: "line",
    label,
    unit,
    now: { label: k.now.label, points: k.now.points, names: k.now.names, values: withoutFuture(values(k.now), k.futureFrom) },
    ...(k.before && !noBefore ? { before: { label: k.before.label, names: k.before.names, values: values(k.before) } } : {}),
    ...rest,
  };
}

function widget(id: BentoWidgetId, title: string, subtitle: string, blocks: BentoBlock[], filterable = true): BentoWidgetData {
  return { id, title, subtitle, panes: [{ label: "", blocks }], filterable };
}

/** "Captured from patients, Online": what a card counts, and its filters. */
function about(c: BentoCtx, what: string): string {
  const note = filterNote(c.f);
  return note ? `${what}, ${note}` : what;
}

const CHART_HEIGHT = 150;

// ---------------------------------------------------------------- the four headline figures

export function anGross(c: BentoCtx): BentoWidgetData {
  const title = "Sales before discounts";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anGross", title);
  const k = seriesBuckets(c.f, c.nowMs, firstOf(d.sales));
  const figure = (b: Span) => add(d.sales.filter(inSpan(b)), gross);
  return widget("anGross", title, about(c, "Before discounts and refunds"), [
    { k: "big", value: wholeInr(figure(bounds(c))), size: "md", delta: deltaOf(c, figure) },
    line("Sales before discounts, over time", "paise", k, (s) => sumByBucket(s, d.sales, (x) => x.t, gross), { compact: true }),
  ]);
}

export function anReturning(c: BentoCtx): BentoWidgetData {
  const title = "Returning patients";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anReturning", title);
  const known = d.sales.filter((s) => s.patientId);
  // A patient's second payment onwards is a return.
  const seen = new Set<string>();
  const again = known.map((s) => {
    const back = seen.has(s.patientId as string);
    seen.add(s.patientId as string);
    return { t: s.t, id: s.patientId as string, back };
  });
  const rate = (b: Span) => {
    const rows = again.filter(inSpan(b));
    const all = new Set(rows.map((r) => r.id)).size;
    return all > 0 ? (new Set(rows.filter((r) => r.back).map((r) => r.id)).size / all) * 100 : null;
  };
  const now = rate(bounds(c));
  const k = seriesBuckets(c.f, c.nowMs, firstOf(d.sales), true);
  return widget("anReturning", title, about(c, "Paying patients who had paid before"), [
    { k: "big", value: now === null ? "-" : `${Math.round(now)}%`, size: "md", delta: rateDelta(c, rate) },
    line("Returning patients over time", "pct", k, (s) => s.starts.map((from, i) => rate({ fromMs: from, toMs: s.starts[i + 1] ?? s.toMs })), { compact: true, average: true }),
  ]);
}

export function anCompleted(c: BentoCtx): BentoWidgetData {
  const title = "Sessions completed";
  if (!c.inputs.appointments) return unreadableWidget("anCompleted", title);
  // As "This month's goals" counts them: a no-show is not one.
  const done = c.inputs.appointments
    .filter((a) => a.status === "completed" && !a.no_show && apptMatches(a, c.f))
    .map((a) => ({ t: ms(a.completed_at ?? a.slot_time) }))
    .filter((x): x is { t: number } => x.t !== null);
  const figure = (b: Span) => done.filter(inSpan(b)).length;
  return widget("anCompleted", title, about(c, "Done with patients"), [
    { k: "big", value: countText(figure(bounds(c))), size: "md", delta: deltaOf(c, figure) },
    line("Sessions completed over time", "count", seriesBuckets(c.f, c.nowMs, firstOf(done)), (s) => sumByBucket(s, done, (x) => x.t), { compact: true }),
  ]);
}

export function anOrders(c: BentoCtx): BentoWidgetData {
  const title = "Payments";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anOrders", title);
  const figure = (b: Span) => d.sales.filter(inSpan(b)).length;
  return widget("anOrders", title, about(c, "Paid online, or cash at the door"), [
    { k: "big", value: countText(figure(bounds(c))), size: "md", delta: deltaOf(c, figure) },
    line("Payments over time", "count", seriesBuckets(c.f, c.nowMs, firstOf(d.sales)), (s) => sumByBucket(s, d.sales, (x) => x.t), { compact: true }),
  ]);
}

// ---------------------------------------------------------------- sales over time, and how they add up

export function anSales(c: BentoCtx): BentoWidgetData {
  const title = "Total sales";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anSales", title);
  const k = seriesBuckets(c.f, c.nowMs, firstOf(d.sales));
  const total = totalSales(d, bounds(c));
  return widget("anSales", title, about(c, "After discounts and refunds"), [
    { k: "big", value: signed(total), size: "lg", delta: deltaOf(c, (b) => totalSales(d, b)) },
    line("Total sales over time", "paise", k, (s) => {
      const sold = sumByBucket(s, d.sales, (x) => x.t, (x) => x.paise);
      const back = sumByBucket(s, d.refunds, (x) => x.t, (x) => x.paise);
      return sold.map((v, i) => v - back[i]);
    }, { height: 220 }),
  ]);
}

/** To the rupee, for a headline in a small card; the breakdown beside it has the paise. */
function wholeInr(paise: number): string {
  return inr(Math.round(paise / 100) * 100);
}

/** Money that may be less than nothing: "-₹500", the sign before the rupee. */
export function signed(paise: number): string {
  return paise < 0 ? `-${inr(-paise)}` : inr(paise);
}

export function anBreakdown(c: BentoCtx): BentoWidgetData {
  const title = "How the total adds up";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anBreakdown", title);
  const parts: { label: string; figure: (b: Span) => number; less?: boolean; better: BetterWay; total?: boolean }[] = [
    { label: "Sales before discounts", figure: (b) => add(d.sales.filter(inSpan(b)), gross), better: "up" },
    { label: "Discounts", figure: (b) => add(d.sales.filter(inSpan(b)), (s) => s.discount), less: true, better: "none" },
    { label: "Refunds", figure: (b) => add(d.refunds.filter(inSpan(b)), (r) => r.paise), less: true, better: "down" },
    { label: "Total sales", figure: (b) => totalSales(d, b), better: "up", total: true },
  ];
  const b = bounds(c);
  const row = ({ label, figure, less, better, total }: (typeof parts)[number]) => {
    const v = figure(b);
    return { label, value: signed(less && v > 0 ? -v : v), delta: deltaOf(c, figure, better), total };
  };
  const cash = (x: Span) => add(d.sales.filter(inSpan(x)).filter((s) => s.cash), (s) => s.paise);
  const online = (x: Span) => add(d.sales.filter(inSpan(x)).filter((s) => !s.cash), (s) => s.paise);
  return widget("anBreakdown", title, about(c, "Sales, less what came off"), [
    { k: "rows", items: parts.map(row) },
    { k: "label", text: "How it was paid, before refunds" },
    {
      k: "rows",
      items: [
        { label: "Paid online", value: inr(online(b)), delta: deltaOf(c, online) },
        { label: "Cash at the door", value: inr(cash(b)), delta: deltaOf(c, cash) },
      ],
    },
  ]);
}

// ---------------------------------------------------------------- what sold

export function anByType(c: BentoCtx): BentoWidgetData {
  const title = "Sales by type";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anByType", title);
  const sold = d.sales.filter(inSpan(bounds(c)));
  const total = add(sold, (s) => s.paise);
  if (!total) return widget("anByType", title, about(c, "Before refunds"), [nothing(c, "No sales")]);
  const items = KINDS.map((kind, i) => ({ label: kind as string, value: add(sold.filter((s) => s.kind === kind), (s) => s.paise), tone: toneAt(i) }))
    .filter((x) => x.value > 0)
    .map((x) => ({ ...x, amount: inr(x.value) }));
  return widget("anByType", title, about(c, "Before refunds"), [
    { k: "donut", label: `Sales by type: ${items.map((x) => `${x.label} ${x.amount}`).join(", ")}`, center: inrShort(total), sub: "in all", items },
  ]);
}

export function anAverage(c: BentoCtx): BentoWidgetData {
  const title = "Average payment";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anAverage", title);
  const figure = (b: Span) => {
    const rows = d.sales.filter(inSpan(b));
    return rows.length ? add(rows, (s) => s.paise) / rows.length : null;
  };
  const now = figure(bounds(c));
  return widget("anAverage", title, about(c, "What one payment brings in"), [
    { k: "big", value: now === null ? "-" : wholeInr(now), size: "md", delta: rateDelta(c, figure) },
    line("Average payment", "paise", seriesBuckets(c.f, c.nowMs, firstOf(d.sales), true), (s) => averageSeries(sumByBucket(s, d.sales, (x) => x.t, (x) => x.paise), sumByBucket(s, d.sales, (x) => x.t)), { height: CHART_HEIGHT, average: true }),
  ]);
}

/** The largest few of a list as bars, each against the stretch before. */
function topMeters(c: BentoCtx, now: Map<string, number>, before: Map<string, number> | null, text: (v: number) => string, tone: BentoTone, better: BetterWay = "up"): BentoBlock {
  const top = [...now.entries()].filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 5);
  const widths = scaled(top, (x) => x[1]);
  const against = previousBounds(c)?.label ?? "";
  return {
    k: "meters",
    items: top.map(([label, v], i) => ({ label, value: text(v), pct: widths[i], tone, delta: before ? compareFigures(v, before.get(label) ?? 0, against, better) : undefined })),
  };
}

function sumBy<T>(rows: readonly T[], key: (r: T) => string, value: (r: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(key(r), (out.get(key(r)) ?? 0) + value(r));
  return out;
}

function nothing(c: BentoCtx, what: string): BentoBlock {
  return { k: "empty", text: `${what} ${bentoFiltersNoun(c.f)}.` };
}

export function anByCondition(c: BentoCtx): BentoWidgetData {
  const title = "Sales by condition";
  const d = salesOf(c);
  if (!d || !c.inputs.categories || !c.inputs.packages) return unreadableWidget("anByCondition", title);
  const by = (b: Span) => sumBy(d.sales.filter(inSpan(b)), (s) => s.condition, (s) => s.paise);
  const prev = previousBounds(c);
  const now = by(bounds(c));
  return widget("anByCondition", title, about(c, "What patients paid for, before refunds"), [
    now.size ? topMeters(c, now, prev && by(prev), inr, "brand") : nothing(c, "No sales"),
  ]);
}

export function anPromo(c: BentoCtx): BentoWidgetData {
  const title = "Sales by promo code";
  const d = salesOf(c);
  if (!d || !c.inputs.promos) return unreadableWidget("anPromo", title);
  const codes = new Map(c.inputs.promos.map((p) => [p.id, p.code]));
  const used = d.sales.filter(inSpan(bounds(c))).filter((s) => s.promoId);
  const by = new Map<string, Sale[]>();
  for (const s of used) by.set(s.promoId as string, [...(by.get(s.promoId as string) ?? []), s]);
  const top = [...by.entries()].map(([id, rows]) => ({ id, rows, paise: add(rows, (s) => s.paise) })).sort((x, y) => y.paise - x.paise).slice(0, 5);
  return widget("anPromo", title, about(c, "Payments that used a code"), [
    top.length
      ? {
          k: "list",
          plain: true,
          items: top.map((x) => ({
            title: codes.get(x.id) ?? "Removed code",
            sub: `${plural(x.rows.length, "payment")} · ${inr(add(x.rows, (s) => s.discount))} off`,
            right: inr(x.paise),
          })),
        }
      : nothing(c, "No payment used a promo code"),
  ]);
}

// ---------------------------------------------------------------- who came

/** Whether the range is whole IST days, which is how Google Analytics counts. */
function wholeDays(b: Span): boolean {
  return istDayStart(b.fromMs) === b.fromMs && istDayStart(b.toMs) === b.toMs;
}

/** The newest 90 days, for "All time" where a source goes back no further. */
function reach(c: BentoCtx): { f: BentoFilters; b: Span; capped: boolean } {
  if (bentoDayPreset(c.f) !== "all") return { f: c.f, b: bounds(c), capped: false };
  const f: BentoFilters = { ...c.f, range: "90d" };
  return { f, b: bounds({ ...c, f }), capped: true };
}

const REACH_NOTE = "The last 90 days: visits are kept no further back.";

/** Each visitor once, at their first answer to the cookie banner. */
function firstVisits(c: BentoCtx): { t: number; country: string | null; page: string | null }[] {
  const first = new Map<string, { t: number; country: string | null; page: string | null }>();
  for (const x of c.inputs.cookies ?? []) {
    const t = ms(x.created_at);
    if (t === null || !countryMatches(c.f.country, x.country)) continue;
    const had = first.get(x.visitor_id);
    if (!had || t < had.t) first.set(x.visitor_id, { t, country: x.country, page: x.page_path });
  }
  return [...first.values()];
}

/** Google Analytics' visits per day, as rows that can be summed over any whole days. */
function gaVisits(c: BentoCtx): { t: number; device: string; n: number }[] | null {
  const ga = c.inputs.ga;
  if (!ga || ga.state !== "ok") return null;
  return (ga.data.daily ?? []).flatMap((d) => {
    const t = istDayStartOfKey(d.date);
    return t === null ? [] : [{ t, device: d.device, n: d.sessions }];
  });
}

export function anVisits(c: BentoCtx): BentoWidgetData {
  const title = "Visits over time";
  const { f, b, capped } = reach(c);
  const sub: BentoCtx = { ...c, f };
  const note: BentoBlock[] = capped ? [{ k: "note", text: REACH_NOTE }] : [];
  if (c.inputs.ga?.state === "unreadable") return unreadableWidget("anVisits", title);
  const ga = gaVisits(c);
  if (ga && c.inputs.ga?.state === "ok" && wholeDays(b)) {
    const total = (x: Span) => add(ga.filter(inSpan(x)), (r) => r.n);
    // One day has no line of its own in daily figures: show the week it ends.
    const single = b.toMs - b.fromMs === DAY_MS;
    const chart: BentoFilters = single ? { ...f, range: "custom", custom: { from: istDateKey(b.fromMs - 6 * DAY_MS), to: istDateKey(b.fromMs) } } : f;
    return widget("anVisits", title, gaSubtitle(c.inputs.ga.data.asOfMs), [
      { k: "big", value: countText(total(b)), size: "md", delta: capped ? undefined : deltaOf(sub, total) },
      line(single ? "Visits per day, the week to this day" : "Visits per day", "count", seriesBuckets(chart, c.nowMs), (s) => sumByBucket(s, ga, (r) => r.t, (r) => r.n), { height: CHART_HEIGHT, noBefore: capped }),
      ...note,
    ], false);
  }
  if (!c.inputs.cookies) return unreadableWidget("anVisits", title);
  const visits = firstVisits(c);
  const figure = (x: Span) => visits.filter(inSpan(x)).length;
  const prev = previousBounds(sub);
  const before = prev && !capped ? figure(prev) : 0;
  if (!figure(b) && !before) return widget("anVisits", title, "New visitors who answered the cookie banner", [{ k: "note", text: `No new visitor answered the cookie banner ${noun({ ...c, f })}.` }, ...note], false);
  return widget("anVisits", title, "New visitors who answered the cookie banner", [
    { k: "big", value: countText(figure(b)), size: "md", delta: capped ? undefined : logDelta(sub, figure) },
    line("New visitors", "count", seriesBuckets(f, c.nowMs), (s) => sumByBucket(s, visits, (x) => x.t), { height: CHART_HEIGHT, noBefore: capped || !prev || prev.fromMs < logStart(c) }),
    ...note,
  ], false);
}

const DEVICE_WORDS: Record<string, string> = { mobile: "Phone", desktop: "Computer", tablet: "Tablet", "smart tv": "TV" };
const DEVICE_ORDER = ["Phone", "Computer", "Tablet", "TV", "Other"];

export function anDevices(c: BentoCtx): BentoWidgetData {
  const title = "Visits by device";
  const source = "From Google Analytics";
  const { b, capped } = reach(c);
  const ga = c.inputs.ga;
  if (!ga || ga.state === "not-set-up") return { ...widget("anDevices", title, source, [{ k: "empty", text: GA_NOTE, tone: "off" }], false), notConnected: GA_NOTE };
  const rows = gaVisits(c);
  if (ga.state !== "ok" || !rows) return unreadableWidget("anDevices", title);
  if (!wholeDays(b)) return widget("anDevices", title, source, [{ k: "empty", text: GA_CUSTOM_NOTE, tone: "off" }], false);
  const by = sumBy(rows.filter(inSpan(b)), (r) => DEVICE_WORDS[r.device] ?? "Other", (r) => r.n);
  const total = add([...by.values()], (v) => v);
  if (!total) return widget("anDevices", title, gaSubtitle(ga.data.asOfMs), [nothing(c, "No visits")], false);
  const items = DEVICE_ORDER.map((label, i) => ({ label, value: by.get(label) ?? 0, tone: toneAt(i) }))
    .filter((x) => x.value > 0)
    .map((x) => ({ ...x, amount: `${countText(x.value)} · ${Math.round(pctOf(x.value, total))}%` }));
  return widget("anDevices", title, gaSubtitle(ga.data.asOfMs), [
    { k: "donut", label: `Visits by device: ${items.map((x) => `${x.label} ${x.amount}`).join(", ")}`, center: countText(total), sub: total === 1 ? "visit" : "visits", items },
    ...(capped ? [{ k: "note", text: REACH_NOTE } as BentoBlock] : []),
  ], false);
}

/** New visitors by one thing about them, the largest five. */
function visitorsBy(c: BentoCtx, id: "anPlaces" | "anLanding", title: string, subtitle: string, key: (v: { country: string | null; page: string | null }) => string): BentoWidgetData {
  if (!c.inputs.cookies) return unreadableWidget(id, title);
  const { b, capped } = reach(c);
  const visits = firstVisits(c);
  const by = (x: Span) => sumBy(visits.filter(inSpan(x)), key, () => 1);
  const prev = capped ? null : previousBounds(c);
  const now = by(b);
  return widget(id, title, subtitle, [
    now.size ? topMeters(c, now, prev && prev.fromMs >= logStart(c) ? by(prev) : null, countText, "indigo") : nothing(c, "No new visitors"),
    ...(capped ? [{ k: "note", text: REACH_NOTE } as BentoBlock] : []),
  ], false);
}

export function anPlaces(c: BentoCtx): BentoWidgetData {
  return visitorsBy(c, "anPlaces", "Visitors by country", "New visitors, from the cookie banner", (v) => countryName(v.country));
}

export function anLanding(c: BentoCtx): BentoWidgetData {
  return visitorsBy(c, "anLanding", "Visitors by first page", "Where new visitors answered the cookie banner", (v) => pageWord(v.page));
}

// ---------------------------------------------------------------- how many of them paid

export function anConversion(c: BentoCtx): BentoWidgetData {
  const title = "How many finish paying";
  if (!c.inputs.payments || !c.inputs.appointments) return unreadableWidget("anConversion", title);
  const { apptById, packCountry } = maps(c.inputs);
  const orders = c.inputs.payments
    .filter((p) => paymentMatches(p, c.f, apptById, packCountry))
    .map((p) => ({ t: ms(p.created_at), paid: isCaptured(p) }))
    .filter((x): x is { t: number; paid: boolean } => x.t !== null);
  const counts = (b: Span) => {
    const rows = orders.filter(inSpan(b));
    return { all: rows.length, paid: rows.filter((r) => r.paid).length };
  };
  const rate = (b: Span) => {
    const n = counts(b);
    return n.all ? (n.paid / n.all) * 100 : null;
  };
  const now = counts(bounds(c));
  const share = rate(bounds(c));
  if (!now.all) return widget("anConversion", title, about(c, "Of everyone who went to pay"), [{ k: "note", text: `Nobody went to pay ${noun(c)}.` }]);
  return widget("anConversion", title, about(c, "Of everyone who went to pay"), [
    {
      k: "big",
      value: share === null ? "-" : `${Math.round(share)}%`,
      label: now.all ? `${countText(now.paid)} of ${countText(now.all)}` : undefined,
      size: "md",
      delta: rateDelta(c, rate),
    },
    line("Share who finished paying", "pct", seriesBuckets(c.f, c.nowMs, firstOf(orders), true), (s) => ratioSeries(sumByBucket(s, orders.filter((o) => o.paid), (o) => o.t), sumByBucket(s, orders, (o) => o.t)), { height: CHART_HEIGHT, average: true }),
  ]);
}

export function anFunnel(c: BentoCtx): BentoWidgetData {
  const title = "From first visit to paying";
  if (!c.inputs.cookies || !c.inputs.profiles || !c.inputs.appointments || !c.inputs.payments) return unreadableWidget("anFunnel", title);
  const { b, capped } = reach(c);
  const prev = capped ? null : previousBounds(c);
  const now = funnelSteps(c, b, c.f.mode);
  const before = prev && prev.fromMs >= logStart(c) ? funnelSteps(c, prev, c.f.mode) : null;
  const steps = [
    ["Visited", "visited"],
    ["Signed up", "signedUp"],
    ["Started booking", "started"],
    ["Paid", "paid"],
  ] as const;
  // The widest step is the scale: a patient can join without answering the
  // banner, so signing up may outnumber visiting on a quiet day.
  const max = Math.max(1, ...steps.map(([, key]) => now[key]));
  const brief = steps.filter(([, key]) => now[key] > 0).map(([label, key]) => `${countText(now[key])} ${label.toLowerCase()}`).join(" · ");
  if (!brief) return widget("anFunnel", title, "New visitors, from the first page to the first payment", [{ k: "note", text: `No new visitors, sign-ups or payments ${noun(c)}.` }]);
  return { ...widget("anFunnel", title, "New visitors, from the first page to the first payment", [
    {
      k: "meters",
      items: steps.map(([label, key]) => ({
        label,
        value: now.visited > 0 && now[key] <= now.visited ? `${countText(now[key])} · ${Math.round(pctOf(now[key], now.visited))}%` : countText(now[key]),
        pct: (now[key] / max) * 100,
        tone: key === "paid" ? "brand" : "indigo",
        delta: before && prev ? compareFigures(now[key], before[key], prev.label, "up") : undefined,
      })),
    },
    ...(capped || now.visited ? [{ k: "note" as const, text: capped ? REACH_NOTE : "Each share is of the visitors at the top." }] : []),
  ]), brief };
}

// ---------------------------------------------------------------- who came back

const COHORT_MONTHS = 6;

export function anCohorts(c: BentoCtx): BentoWidgetData {
  const title = "Patients who came back";
  const d = salesOf(c);
  if (!d) return unreadableWidget("anCohorts", title);
  const thisMonth = istMonthStart(c.nowMs);
  const months = Array.from({ length: COHORT_MONTHS }, (_, i) => istMonthStart(c.nowMs, i - (COHORT_MONTHS - 1)));
  const side = { starts: months, toMs: istMonthStart(c.nowMs, 1) };
  const first = new Map<string, number>();
  const paidIn = new Map<string, Set<number>>();
  for (const s of d.sales) {
    if (!s.patientId) continue;
    first.set(s.patientId, Math.min(first.get(s.patientId) ?? s.t, s.t));
    const m = bucketOf(side, s.t);
    if (m >= 0) paidIn.set(s.patientId, (paidIn.get(s.patientId) ?? new Set()).add(m));
  }
  const rows = months.map((start, i) => {
    const group = [...first.entries()].filter(([, t]) => bucketOf(side, t) === i).map(([id]) => id);
    return {
      label: formatClinicMonthYear(start),
      cells: [
        { text: countText(group.length), level: 0 },
        ...Array.from({ length: COHORT_MONTHS - 1 }, (_, j) => {
          const at = i + j + 1;
          // A month that has not come yet, or a month nobody joined: no figure, not a zero.
          if (at >= COHORT_MONTHS || months[at] > thisMonth || group.length === 0) return { text: "", level: 0 };
          const back = group.filter((id) => paidIn.get(id)?.has(at)).length;
          const share = (back / group.length) * 100;
          return { text: `${Math.round(share)}%`, level: share / 100 };
        }),
      ],
    };
  });
  const cameBack = rows.some((r) => r.cells.some((x) => x.level > 0));
  const joined = rows.reduce((s, r) => s + Number(r.cells[0].text.replace(/\D/g, "")), 0);
  return widget("anCohorts", title, about(c, "By the month of their first payment, whatever range is picked"), [
    joined && !cameBack
      ? { k: "note", text: "Nobody who first paid in the last six months has paid again in a later month yet." }
      : joined
      ? {
          k: "heat",
          columns: ["New", ...Array.from({ length: COHORT_MONTHS - 1 }, (_, i) => `+${i + 1} mo`)],
          rows,
          caption: "Share of each month's new patients who paid again, one to five months later.",
        }
      : { k: "empty", text: "No first payments in the last six months." },
  ]);
}
