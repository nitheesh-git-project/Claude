// The Bento page's Money widgets: money in, orders, what is owed, refunds,
// abandoned checkouts, money out, profit & loss, business health, payouts.
//
// "Money in" is money the gateway captured (and cash taken at the door), by
// when it arrived -- the figure that matches the bank. Profit & loss reads
// Admin -> Money -> This month's own sums (buildStatsSnapshot), so the two
// screens agree to the rupee.

import { modeMatches } from "./statsBento";
import {
  countText,
  pctOf,
  pctText,
  plural,
  scaled,
  tally,
  unreadableWidget,
  type BentoBlock,
  type BentoWidgetData,
} from "./statsBentoBlocks";
import {
  ageText,
  apptMatches,
  type BentoCtx,
  bounds,
  capturedPaise,
  DAY_MS,
  dayAxis,
  dayPoints,
  deltaFor,
  deltaForSpan,
  hourPoint,
  filterNote,
  inr,
  inrShort,
  isCaptured,
  istHour,
  lastDays,
  modeWord,
  ms,
  paymentFacts,
  paymentMatches,
  perDay,
  person,
  previousBounds,
  therapist,
  whenText,
  within,
} from "./statsBentoCommon";
import type { BAppt, BentoInputs, BPayment } from "./statsBentoInputs";
import { bentoDayPreset, bentoFilterDays, bentoFiltersNoun, bentoRangeNoun, istDayStart } from "./statsBento";
import type { StatsSnapshot } from "./statsOverview";
import { compareFigures } from "./statsCompare";

export function maps(inputs: BentoInputs) {
  const apptById = new Map((inputs.appointments ?? []).map((a) => [a.id, a]));
  const packCountry = new Map((inputs.packages ?? []).map((p) => [p.id, p.pricing_country]));
  const names = new Map((inputs.profiles ?? []).map((p) => [p.id, p]));
  const cats = new Map((inputs.categories ?? []).map((c) => [c.id, c.title]));
  return { apptById, packCountry, names, cats };
}

/** Captured payments in [from, to) that pass the widget's filters. */
export function capturedIn(c: BentoCtx, b: { fromMs: number; toMs: number }, f = c.f): BPayment[] {
  const { apptById, packCountry } = maps(c.inputs);
  return (c.inputs.payments ?? []).filter(
    (p) => isCaptured(p) && within(p.captured_at, b) && paymentMatches(p, f, apptById, packCountry)
  );
}

/** Cash a therapist took at the door, in [from, to), for matching sessions. */
export function cashIn(c: BentoCtx, b: { fromMs: number; toMs: number }, f = c.f): BAppt[] {
  return (c.inputs.appointments ?? []).filter(
    (a) => (a.cash_collected_amount_paise ?? 0) > 0 && within(a.cash_collected_at, b) && apptMatches(a, f)
  );
}

export function sumPaid(payments: BPayment[]): number {
  return payments.reduce((s, p) => s + capturedPaise(p), 0);
}
export function sumCash(appts: BAppt[]): number {
  return appts.reduce((s, a) => s + (a.cash_collected_amount_paise ?? 0), 0);
}

/** What a payment was for, in a word or two. */
export function paymentWhat(p: BPayment, c: BentoCtx): string {
  const { apptById, cats } = maps(c.inputs);
  if (p.purpose === "session_package") return "Programme";
  if (p.purpose === "home_visit_package") return "Home pack";
  if (p.purpose === "pay_later_settlement") return "Pay-later settled";
  const a = p.target_appointment_id ? apptById.get(p.target_appointment_id) : undefined;
  return (a?.category_id && cats.get(a.category_id)) || "Session";
}

function paymentCode(p: BPayment, c: BentoCtx): string {
  const a = p.target_appointment_id ? maps(c.inputs).apptById.get(p.target_appointment_id) : undefined;
  return a?.session_code ?? "Order";
}

// ---------------------------------------------------------------- money in (hero)

export function moneyHero(c: BentoCtx): BentoWidgetData {
  const title = "Money in";
  if (!c.inputs.payments || !c.inputs.appointments) return unreadableWidget("moneyHero", title);
  const b = bounds(c);
  const prev = previousBounds(c);
  const paid = capturedIn(c, b);
  const cash = cashIn(c, b);
  const total = sumPaid(paid) + sumCash(cash);
  const { apptById, packCountry } = maps(c.inputs);
  const orders = (c.inputs.payments ?? []).filter((p) => within(p.created_at, b) && paymentMatches(p, c.f, apptById, packCountry));
  const paidCount = paid.length + cash.length;
  const blocks: BentoBlock[] = [];
  // Against the stretch before; "All time" has none, and says so.
  const delta = deltaFor(c, (x) => sumPaid(capturedIn(c, x)) + sumCash(cashIn(c, x)), "up");
  blocks.push({ k: "big", value: inr(total), size: "hero", delta, chips: prev ? [] : [{ text: "Since launch", tone: "hi" }] });
  blocks.push({
    k: "tiles",
    min: 96,
    items: [
      { label: "Orders", value: countText(orders.length) },
      { label: "Paid", value: countText(paidCount) },
      { label: "Avg order", value: paidCount ? inr(Math.round(total / paidCount)) : "-" },
    ],
  });
  // Through the day when the range is today, day by day otherwise.
  if (c.f.range === "today") {
    const hours = Array.from({ length: 24 }, () => 0);
    for (const p of paid) {
      const t = ms(p.captured_at);
      if (t !== null) hours[istHour(t)] += capturedPaise(p);
    }
    for (const a of cash) {
      const t = ms(a.cash_collected_at);
      if (t !== null) hours[istHour(t)] += a.cash_collected_amount_paise ?? 0;
    }
    const nowHour = istHour(c.nowMs);
    const from = Math.min(6, nowHour);
    blocks.push({ k: "bars", label: `Money in by hour today, ${inr(total)} in all`, values: hours.slice(from, nowHour + 1), points: Array.from({ length: nowHour + 1 - from }, (_, i) => hourPoint(from + i)), tone: "brand", axis: [`${from === 0 ? "12" : from} AM`, "", "Now"], height: 56, highlightLast: true, paise: true });
  } else {
    // The range's own last days (picked dates end where they end, not today), at most 30 bars.
    // A window of hours shows the one or two days it touches.
    const n = Math.max(1, Math.min(30, bentoFilterDays(c.f, c.nowMs)));
    const days = lastDays(n, Math.min(c.nowMs, b.toMs - 1));
    const values = perDay(
      [...paid.map((p) => ms(p.captured_at)), ...cash.map((a) => ms(a.cash_collected_at))],
      days,
      [...paid.map(capturedPaise), ...cash.map((a) => a.cash_collected_amount_paise ?? 0)]
    );
    blocks.push({ k: "bars", label: !bentoDayPreset(c.f) ? `Money in per day, ${bentoFiltersNoun(c.f)}${n < bentoFilterDays(c.f, c.nowMs) ? ` (the last ${n} days)` : ""}` : `Money in per day, last ${n} days`, values, points: dayPoints(days, b.toMs >= c.nowMs), tone: "brand", axis: dayAxis(days, b.toMs >= c.nowMs), height: 56, highlightLast: true, paise: true });
  }
  // Top earners: what the money was for.
  const byWhat = new Map<string, number>();
  for (const p of paid) {
    const facts = paymentFacts(p, apptById, packCountry);
    const key = facts.mode === "home_visit" && p.purpose !== "home_visit_package" ? "Home visits" : paymentWhat(p, c);
    byWhat.set(key, (byWhat.get(key) ?? 0) + capturedPaise(p));
  }
  if (cash.length) byWhat.set("Cash at the door", (byWhat.get("Cash at the door") ?? 0) + sumCash(cash));
  const top = [...byWhat.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3);
  if (top.length) {
    blocks.push({ k: "label", text: `Top earners ${bentoFiltersNoun(c.f)}` });
    blocks.push({ k: "tiles", min: 96, items: top.map(([label, v]) => ({ label, value: inr(v) })) });
  }
  // A best-day note, only when it is true.
  const monthDays = lastDays(Math.max(1, Math.round((istDayStart(c.nowMs) - monthStart(c.nowMs)) / DAY_MS) + 1), c.nowMs);
  const allPaid = capturedIn(c, { fromMs: monthDays[0], toMs: istDayStart(c.nowMs) + DAY_MS });
  const perMonthDay = perDay(allPaid.map((p) => ms(p.captured_at)), monthDays, allPaid.map(capturedPaise));
  const todayV = perMonthDay[perMonthDay.length - 1];
  if (todayV > 0 && monthDays.length > 1 && todayV >= Math.max(...perMonthDay)) {
    blocks.push({ k: "chips", items: [{ text: "Best day this month so far", tone: "soft" }] });
  }
  return {
    id: "moneyHero",
    title,
    subtitle: ["Captured from patients", filterNote(c.f) || "every mode"].join(", "),
    panes: [{ label: "", blocks }],
    filterable: true,
  };
}

function monthStart(nowMs: number): number {
  const day = istDayStart(nowMs);
  const d = new Date(day + 330 * 60_000);
  return day - (d.getUTCDate() - 1) * DAY_MS;
}

// ---------------------------------------------------------------- orders

function ordersPane(c: BentoCtx, range: "today" | "7d" | "30d", label: string): BentoBlock[] {
  const sub: BentoCtx = { ...c, f: { ...c.f, range } };
  const b = bounds(sub);
  const { apptById, packCountry, names } = maps(c.inputs);
  const all = (c.inputs.payments ?? []).filter((p) => paymentMatches(p, c.f, apptById, packCountry));
  const orders = all.filter((p) => within(p.created_at, b));
  const paid = orders.filter(isCaptured);
  const failed = orders.filter((p) => p.status === "failed");
  const pending = orders.filter((p) => p.status === "created" || p.status === "authorized");
  const tries = (c.inputs.tries ?? []).filter((t) => within(t.created_at, b) && t.outcome !== "dismissed" && modeMatches(c.f.mode, t.flow === "home_visit" ? "home_visit" : "online"));
  const failTries = failed.length + tries.length;
  const total = Math.max(1, paid.length + pending.length + failTries);
  const blocks: BentoBlock[] = [
    {
      k: "big",
      value: countText(orders.length),
      label: `orders ${bentoRangeNoun(range)} · ${inr(sumPaid(paid))} paid`,
      size: "lg",
      delta: deltaFor(sub, (x) => all.filter((p) => within(p.created_at, x)).length, "up"),
      spark: { values: perDay(all.map((p) => ms(p.created_at)), lastDays(14, c.nowMs)), label: "Orders per day, last 14 days" },
    },
    {
      k: "stack",
      label: "Orders by status",
      parts: [
        { label: "Paid", value: countText(paid.length), weight: pctOf(paid.length, total), tone: "brand" },
        { label: "Pending", value: countText(pending.length), weight: pctOf(pending.length, total), tone: "indigo" },
        { label: "Failed tries", value: countText(failTries), weight: pctOf(failTries, total), tone: "rose" },
      ],
    },
  ];
  const recent = [...orders].sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0)).slice(0, 3);
  if (recent.length) {
    blocks.push({
      k: "list",
      items: recent.map((p) => {
        const facts = paymentFacts(p, apptById, packCountry);
        return {
          title: `${paymentCode(p, c)} · ${paymentWhat(p, c)}`,
          sub: [facts.mode ? modeWord(facts.mode) : null, person(c, names.get(p.patient_id)?.full_name), whenText(p.created_at, c.nowMs)].filter(Boolean).join(" · "),
          right: inr(isCaptured(p) ? capturedPaise(p) : p.amount_paise),
          chip: isCaptured(p) ? { text: "Paid", tone: "hi" as const } : p.status === "failed" ? { text: "Failed", tone: "rose" as const } : { text: "Pending", tone: "indigo" as const },
        };
      }),
    });
  } else {
    blocks.push({ k: "note", text: `No orders ${bentoRangeNoun(range)} yet.` });
  }
  const days = lastDays(14, c.nowMs);
  blocks.push({ k: "bars", label: "Orders per day, last 14 days", values: perDay(all.map((p) => ms(p.created_at)), days), points: dayPoints(days), tone: "brand", axis: dayAxis(days), height: 56, highlightLast: true });
  const month = all.filter((p) => within(p.created_at, { fromMs: days[days.length - 1] - 29 * DAY_MS, toMs: days[days.length - 1] + DAY_MS }));
  blocks.push({ k: "note", text: `30 days: ${plural(month.length, "order")} · ${inr(sumPaid(month.filter(isCaptured)))} captured` });
  void label;
  return blocks;
}

export function orders(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.payments) return unreadableWidget("orders", "Orders");
  // The pane nearest the page's range: a window of hours opens Today, yesterday 7D.
  const r = c.f.range;
  const start: "today" | "7d" | "30d" = r === "7d" || r === "yesterday" ? "7d" : r === "today" || r === "15m" || r === "1h" || r === "6h" || r === "24h" ? "today" : "30d";
  const panes = (["today", "7d", "30d"] as const).map((r) => ({ label: r === "today" ? "Today" : r.toUpperCase(), blocks: ordersPane(c, r, r) }));
  // The pane matching the page's range opens first.
  const first = panes.findIndex((p) => p.label.toLowerCase() === (start === "today" ? "today" : start));
  if (first > 0) panes.unshift(...panes.splice(first, 1));
  return { id: "orders", title: "Orders", subtitle: "Every session order and its money", panes, hasNames: true, filterable: true };
}

// ---------------------------------------------------------------- owed to therapists

/** Each therapist's share of delivered sessions not yet paid out to them. */
function owedByTherapist(inputs: BentoInputs): Map<string, number> | null {
  if (!inputs.settlements || !inputs.appointments) return null;
  const apptById = new Map(inputs.appointments.map((a) => [a.id, a]));
  const owed = new Map<string, number>();
  for (const s of inputs.settlements) {
    if (s.superseded_at || !s.therapist_id || !s.appointment_id) continue;
    const a = apptById.get(s.appointment_id);
    if (!a || a.therapist_payout_paid_at) continue;
    owed.set(s.therapist_id, (owed.get(s.therapist_id) ?? 0) + s.therapist_share_paise);
  }
  return owed;
}

export function owed(c: BentoCtx): BentoWidgetData {
  const title = "Owed to therapists";
  const by = owedByTherapist(c.inputs);
  if (!by || !c.inputs.payoutRequests) return unreadableWidget("owed", title);
  const { names } = maps(c.inputs);
  const total = [...by.values()].reduce((s, v) => s + v, 0);
  const top = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const open = c.inputs.payoutRequests.filter((r) => r.status === "pending" || r.status === "reviewing").length;
  const blocks: BentoBlock[] = [{ k: "big", value: inr(total), size: "lg" }];
  if (top.length) blocks.push({ k: "rows", items: top.map(([id, v]) => ({ label: therapist(c, names.get(id)?.full_name), value: inr(v) })) });
  blocks.push({ k: "chips", items: [{ text: plural([...by.values()].filter((v) => v > 0).length, "therapist") }, { text: `${plural(open, "request")} open`, tone: open ? "amber" : "soft" }] });
  return { id: "owed", title, subtitle: "Delivered sessions not paid out yet", panes: [{ label: "", blocks }], hasNames: true };
}

// ---------------------------------------------------------------- revenue from patients

export function moneyIn(c: BentoCtx): BentoWidgetData {
  const title = "Revenue from patients";
  if (!c.inputs.payments || !c.inputs.appointments) return unreadableWidget("moneyIn", title);
  const days = lastDays(14, c.nowMs);
  const span = { fromMs: days[0], toMs: days[days.length - 1] + DAY_MS };
  const { apptById, packCountry } = maps(c.inputs);
  const month = { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const monthPaid = capturedIn(c, month);
  const kind = (p: BPayment): "online" | "home" | "packages" | "other" => {
    if (p.purpose === "session_package" || p.purpose === "home_visit_package") return "packages";
    const m = paymentFacts(p, apptById, packCountry).mode;
    return m === "home_visit" ? "home" : m === "online" ? "online" : "other";
  };
  const monthCash = sumCash(cashIn(c, month));
  const monthTotal = sumPaid(monthPaid) + monthCash;
  const share = (k: string) => pctText(sumPaid(monthPaid.filter((p) => kind(p) === k)) + (k === "home" ? monthCash : 0), monthTotal);
  const pane = (label: string, keep: (p: BPayment) => boolean, withCash: boolean): { label: string; blocks: BentoBlock[] } => {
    const paid = capturedIn(c, span).filter(keep);
    const cash = withCash ? cashIn(c, span) : [];
    const values = perDay([...paid.map((p) => ms(p.captured_at)), ...cash.map((a) => ms(a.cash_collected_at))], days, [...paid.map(capturedPaise), ...cash.map((a) => a.cash_collected_amount_paise ?? 0)]);
    const total = values.reduce((s, v) => s + v, 0);
    return {
      label,
      blocks: [
        {
          k: "big",
          value: inr(total),
          label: "Last 14 days",
          size: "lg",
          delta: deltaForSpan(span, (x) => sumPaid(capturedIn(c, x).filter(keep)) + (withCash ? sumCash(cashIn(c, x)) : 0), "up", "vs the 14 days before"),
          chips: [{ text: `${inr(values[values.length - 1])} today`, tone: "hi" }],
        },
        { k: "bars", label: `${label === "14D" ? "Revenue" : label} per day, last 14 days`, values, points: dayPoints(days), tone: "brand", axis: dayAxis(days), height: 96, highlightLast: true, paise: true },
      ],
    };
  };
  const panes = [
    pane("14D", () => true, true),
    pane("Online", (p) => kind(p) === "online", false),
    pane("Home", (p) => kind(p) === "home", true),
    pane("Packages", (p) => kind(p) === "packages", false),
  ];
  const split: BentoBlock[] = [
    { k: "label", text: "By mode, 30 days" },
    { k: "tiles", min: 92, items: [{ label: "Online", value: share("online") }, { label: "Home", value: share("home") }, { label: "Packages", value: share("packages") }, { label: "Cash at door", value: inr(monthCash) }] },
  ];
  for (const p of panes) p.blocks.push(...split);
  return { id: "moneyIn", title, subtitle: filterNote(c.f) || undefined, panes, filterable: true };
}

// ---------------------------------------------------------------- every money status

function statusPane(c: BentoCtx, range: "30d" | "today"): BentoBlock[] {
  const sub: BentoCtx = { ...c, f: { ...c.f, range } };
  const b = bounds(sub);
  const { apptById, packCountry } = maps(c.inputs);
  const pays = (c.inputs.payments ?? []).filter((p) => within(p.created_at, b) && paymentMatches(p, c.f, apptById, packCountry));
  const appts = (c.inputs.appointments ?? []).filter((a) => apptMatches(a, c.f));
  const sumOf = (list: BPayment[], v: (p: BPayment) => number) => list.reduce((s, p) => s + v(p), 0);
  const captured = pays.filter((p) => p.status === "captured");
  const pending = pays.filter((p) => p.status === "created" || p.status === "authorized");
  const failed = pays.filter((p) => p.status === "failed");
  const refunded = pays.filter((p) => p.status === "refunded");
  const part = pays.filter((p) => p.status === "partially_refunded");
  // A part-refunded payment is split between the two: what the clinic kept is
  // still captured, or the ring would lose money the clinic has.
  const kept = part.reduce((s, p) => s + Math.max(0, capturedPaise(p) - p.refunded_paise), 0);
  const owing = appts.filter((a) => a.payment_terms === "pay_later" && a.payment_status !== "paid" && !a.pay_later_outcome && a.status !== "cancelled" && within(a.slot_time, b));
  const cash = appts.filter((a) => (a.cash_collected_amount_paise ?? 0) > 0 && within(a.cash_collected_at, b));
  const written = appts.filter((a) => a.pay_later_outcome === "written_off" && within(a.slot_time, b));
  const items = [
    { label: "Captured", value: sumOf(captured, capturedPaise) + kept, n: captured.length + part.length, tone: "brand" as const },
    { label: "Pending", value: sumOf(pending, (p) => p.amount_paise), n: pending.length, tone: "indigo" as const },
    { label: "Pay later due", value: owing.reduce((s, a) => s + (a.amount_due_paise ?? 0), 0), n: owing.length, tone: "amber" as const },
    { label: "Failed", value: sumOf(failed, (p) => p.amount_paise), n: failed.length, tone: "rose" as const },
    { label: "Refunded", value: sumOf(refunded, (p) => p.refunded_paise || capturedPaise(p)), n: refunded.length, tone: "slate" as const },
    { label: "Cash at the door", value: cash.reduce((s, a) => s + (a.cash_collected_amount_paise ?? 0), 0), n: cash.length, tone: "teal2" as const },
    { label: "Part refunded", value: sumOf(part, (p) => p.refunded_paise), n: part.length, tone: "soft" as const },
    { label: "Written off", value: written.reduce((s, a) => s + (a.pay_later_forgiven_paise ?? a.amount_due_paise ?? 0), 0), n: written.length, tone: "slate" as const },
  ];
  const total = items.reduce((s, i) => s + i.value, 0);
  // Those are in both rows, and are one payment each.
  const count = items.reduce((s, i) => s + i.n, 0) - part.length;
  return [
    {
      k: "donut",
      label: `Money by status, ${range === "today" ? "today" : "30 days"}: ${items.map((i) => `${i.label} ${inr(i.value)}`).join("; ")}`,
      center: inrShort(total),
      sub: "tracked",
      items: items.map((i) => ({ label: i.label, value: i.value, amount: `${inr(i.value)} · ${countText(i.n)}`, tone: i.tone })),
    },
    { k: "note", text: `${plural(count, "payment")} · 8 statuses` },
  ];
}

export function moneyStatus(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.payments || !c.inputs.appointments || !c.inputs.razorpayRefunds) return unreadableWidget("moneyStatus", "Every money status");
  return {
    id: "moneyStatus",
    title: "Every money status",
    panes: [
      { label: "30D", blocks: statusPane(c, "30d") },
      { label: "Today", blocks: statusPane(c, "today") },
    ],
    filterable: true,
  };
}

// ---------------------------------------------------------------- refunds

function refundsPane(c: BentoCtx, all: boolean): { blocks: BentoBlock[]; subtitle: string } {
  const b = all ? { fromMs: 0, toMs: c.nowMs + DAY_MS } : { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const { apptById, names } = maps(c.inputs);
  const keep = (id: string | null) => {
    if (!id) return c.f.mode === "all" && c.f.country === "all";
    const a = apptById.get(id);
    return a ? apptMatches(a, c.f) : c.f.mode === "all" && c.f.country === "all";
  };
  const rz = (c.inputs.razorpayRefunds ?? []).filter((r) => keep(r.appointment_id));
  const done = rz.filter((r) => r.status === "processed" && within(r.processed_at ?? r.first_seen_at, b));
  const doneAmt = done.reduce((s, r) => s + r.amount_paise, 0);
  const days = done
    .map((r) => {
      const from = ms(r.gateway_created_at ?? r.first_seen_at);
      const to = ms(r.processed_at);
      return from !== null && to !== null ? (to - from) / DAY_MS : null;
    })
    .filter((d): d is number => d !== null);
  const avg = days.length ? days.reduce((s, d) => s + d, 0) / days.length : null;
  const appts = (c.inputs.appointments ?? []).filter((a) => apptMatches(a, c.f));
  const part = appts.filter((a) => a.refund_status === "partial" || (a.refund_amount_paise ?? 0) > 0 && (a.refund_amount_paise ?? 0) < (a.amount_paid_paise ?? 0)).filter((a) => within(a.refunded_at, b));
  const failedTries = (c.inputs.refundAttempts ?? []).filter((r) => r.status === "failed" && within(r.created_at, b) && keep(r.appointment_id));
  const unrefunded = appts.filter((a) => a.status === "cancelled" && a.payment_status === "paid" && !a.refund_status && !(a.refund_amount_paise ?? 0) && within(a.cancelled_at, b));
  const blocks: BentoBlock[] = [
    {
      k: "stages",
      items: [
        { label: "Refunded", value: countText(done.length), note: inr(doneAmt), tone: "hi" },
        { label: "Part refunded", value: countText(part.length), note: inr(part.reduce((s, a) => s + (a.refund_amount_paise ?? 0), 0)) },
        { label: "Failed tries", value: countText(failedTries.length), note: failedTries.length ? "retrying" : undefined, tone: failedTries.length ? "rose" : undefined },
        { label: "Paid, cancelled, no refund", value: countText(unrefunded.length), note: unrefunded.length ? "needs a look" : undefined, tone: unrefunded.length ? "amber" : undefined },
      ],
    },
  ];
  const list = [
    ...done.slice().sort((x, y) => (ms(y.processed_at) ?? 0) - (ms(x.processed_at) ?? 0)).slice(0, 2).map((r) => {
      const a = r.appointment_id ? apptById.get(r.appointment_id) : undefined;
      return { title: `${a?.session_code ?? "Refund"} · ${person(c, names.get(r.patient_id ?? "")?.full_name)}`, sub: `refunded ${whenText(r.processed_at, c.nowMs)}`, right: inr(r.amount_paise) };
    }),
    ...failedTries.slice(0, 1).map((r) => {
      const a = r.appointment_id ? apptById.get(r.appointment_id) : undefined;
      return { title: `${a?.session_code ?? "Refund"} · try failed`, sub: `${ageText(r.created_at, c.nowMs)} ago`, chip: { text: "Failed", tone: "rose" as const } };
    }),
    ...unrefunded.slice(0, 1).map((a) => ({ title: `${a.session_code ?? "Session"} · ${person(c, names.get(a.patient_id)?.full_name)}`, sub: "Cancelled after paying · no refund logged", chip: { text: "Check", tone: "amber" as const } })),
  ];
  if (list.length) blocks.push({ k: "list", items: list });
  else blocks.push({ k: "note", text: "No refunds in this window." });
  return {
    blocks,
    subtitle: `${plural(done.length, "refund")} · ${inr(doneAmt)}${avg !== null ? ` · average ${avg.toFixed(1)} days` : ""}`,
  };
}

export function refunds(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.razorpayRefunds || !c.inputs.appointments || !c.inputs.refundAttempts) return unreadableWidget("refunds", "Refunds");
  const d30 = refundsPane(c, false);
  const all = refundsPane(c, true);
  return {
    id: "refunds",
    title: "Refunds",
    panes: [
      { label: "30D", subtitle: d30.subtitle, blocks: d30.blocks },
      { label: "All", subtitle: all.subtitle, blocks: all.blocks },
    ],
    hasNames: true,
    filterable: true,
  };
}

// ---------------------------------------------------------------- abandoned checkouts

const ABANDON_AFTER_MS = 30 * 60_000;

function abandonedPane(c: BentoCtx, days: 7 | 30): BentoBlock[] {
  const b = { fromMs: istDayStart(c.nowMs) - (days - 1) * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const { apptById, packCountry } = maps(c.inputs);
  const pays = (c.inputs.payments ?? []).filter((p) => paymentMatches(p, c.f, apptById, packCountry));
  // Started paying and never finished: an order still open half an hour on.
  const abandonedIn = (x: { fromMs: number; toMs: number }) =>
    pays.filter((p) => (p.status === "created" || p.status === "failed") && within(p.created_at, x) && c.nowMs - (ms(p.created_at) ?? c.nowMs) > ABANDON_AFTER_MS);
  const abandoned = abandonedIn(b);
  const later = (p: BPayment) => pays.filter((q) => q.patient_id === p.patient_id && (ms(q.created_at) ?? 0) > (ms(p.created_at) ?? 0));
  const tried = abandoned.filter((p) => later(p).length > 0);
  const recovered = abandoned.filter((p) => later(p).some(isCaptured));
  const recoveredAmt = recovered.reduce((s, p) => s + capturedPaise(later(p).find(isCaptured) as BPayment), 0);
  const left = abandoned.reduce((s, p) => s + p.amount_paise, 0);
  const reasons = tally((c.inputs.failures ?? []).filter((f) => within(f.created_at, b)), (f) => f.error_reason ?? f.error_description);
  const blocks: BentoBlock[] = [
    {
      k: "big",
      value: countText(abandoned.length),
      label: `checkouts · ${inr(left)} left on the table`,
      size: "lg",
      delta: deltaForSpan(b, (x) => abandonedIn(x).length, "down", `vs the ${days} days before`),
    },
    {
      k: "stages",
      items: [
        { label: "Abandoned", value: countText(abandoned.length), tone: "amber" },
        { label: "Tried again", value: countText(tried.length) },
        { label: "Recovered", value: countText(recovered.length), note: recoveredAmt ? inr(recoveredAmt) : undefined, tone: "hi" },
      ],
    },
    { k: "rows", items: [{ label: "Most common stop", value: reasons[0] ? humanReason(reasons[0][0]) : "None recorded" }] },
  ];
  return blocks;
}

function humanReason(reason: string): string {
  const r = reason.replace(/_/g, " ").toLowerCase();
  return r.charAt(0).toUpperCase() + r.slice(1);
}

export function abandoned(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.payments || !c.inputs.failures) return unreadableWidget("abandoned", "Signed up, didn't pay");
  return {
    id: "abandoned",
    title: "Signed up, didn't pay",
    subtitle: "Started paying and did not finish",
    panes: [
      { label: "7D", blocks: abandonedPane(c, 7) },
      { label: "30D", blocks: abandonedPane(c, 30) },
    ],
    filterable: true,
  };
}

// ---------------------------------------------------------------- money out

function moneyOutPane(c: BentoCtx, b: { fromMs: number; toMs: number }): BentoBlock[] {
  const { apptById } = maps(c.inputs);
  const sets = (c.inputs.settlements ?? []).filter((s) => !s.superseded_at && within(s.recognised_at, b) && (!s.appointment_id || !apptById.get(s.appointment_id) || apptMatches(apptById.get(s.appointment_id) as BAppt, c.f)));
  const therapists = sets.reduce((s, x) => s + x.therapist_share_paise, 0);
  const hospitals = sets.reduce((s, x) => s + x.partner_share_paise, 0);
  const expenses = (c.inputs.expenses ?? []).filter((e) => within(`${e.incurred_on}T00:00:00+05:30`, b)).reduce((s, e) => s + e.amount_paise, 0);
  const refunded = (c.inputs.razorpayRefunds ?? []).filter((r) => r.status === "processed" && within(r.processed_at ?? r.first_seen_at, b)).reduce((s, r) => s + r.amount_paise, 0);
  const total = therapists + hospitals + expenses + refunded;
  return [
    { k: "big", value: inr(total), size: "lg" },
    {
      k: "stack",
      label: "Money out by kind",
      parts: [
        { label: "Therapists", value: inr(therapists), weight: pctOf(therapists, total), tone: "brand" },
        { label: "Hospitals", value: inr(hospitals), weight: pctOf(hospitals, total), tone: "indigo" },
        { label: "Expenses", value: inr(expenses), weight: pctOf(expenses, total), tone: "amber" },
        { label: "Refunds", value: inr(refunded), weight: pctOf(refunded, total), tone: "rose" },
      ],
    },
  ];
}

export function moneyOut(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.settlements || !c.inputs.expenses || !c.inputs.razorpayRefunds) return unreadableWidget("moneyOut", "Money out");
  return {
    id: "moneyOut",
    title: "Money out",
    panes: [
      { label: "30D", blocks: moneyOutPane(c, { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS }) },
      { label: "All", blocks: moneyOutPane(c, { fromMs: 0, toMs: istDayStart(c.nowMs) + DAY_MS }) },
    ],
  };
}

// ---------------------------------------------------------------- patients owe (pay later)

export function payLater(c: BentoCtx): BentoWidgetData {
  const title = "Patients owe";
  if (!c.inputs.appointments) return unreadableWidget("payLater", title);
  const owing = c.inputs.appointments.filter(
    (a) => apptMatches(a, c.f) && a.payment_terms === "pay_later" && a.payment_status !== "paid" && !a.pay_later_outcome && a.status !== "cancelled" && (a.amount_due_paise ?? 0) > 0
  );
  const age = (a: BAppt) => Math.floor((c.nowMs - (ms(a.slot_time) ?? c.nowMs)) / DAY_MS);
  // Not yet delivered is owed but not due.
  const due = owing.filter((a) => age(a) >= 0);
  const sum = (list: BAppt[]) => list.reduce((s, a) => s + (a.amount_due_paise ?? 0), 0);
  const buckets = [
    { label: "0–7 days", list: due.filter((a) => age(a) <= 7) },
    { label: "8–30 days", list: due.filter((a) => age(a) > 7 && age(a) <= 30) },
    { label: "Over 30 days", list: due.filter((a) => age(a) > 30) },
  ];
  const widths = scaled(buckets, (x) => sum(x.list));
  const patients = new Set(due.map((a) => a.patient_id)).size;
  const monthFrom = monthStart(c.nowMs);
  const written = c.inputs.appointments.filter((a) => apptMatches(a, c.f) && a.pay_later_outcome === "written_off");
  const writtenMonth = written.filter((a) => (ms(a.slot_time) ?? 0) >= monthFrom);
  const overdue = due.filter((a) => age(a) > 7);
  return {
    id: "payLater",
    title,
    subtitle: "Pay later",
    filterable: true,
    panes: [
      {
        label: "Due",
        blocks: [
          { k: "big", value: inr(sum(due)), label: plural(patients, "patient"), size: "lg" },
          { k: "meters", items: buckets.map((x, i) => ({ label: x.label, value: `${inr(sum(x.list))} · ${countText(x.list.length)}`, pct: widths[i], tone: i === 2 ? "rose" : i === 1 ? "amber" : "brand" })) },
          { k: "note", text: `${inr(writtenMonth.reduce((s, a) => s + (a.pay_later_forgiven_paise ?? a.amount_due_paise ?? 0), 0))} written off this month` },
        ],
      },
      {
        label: "Overdue",
        blocks: [
          { k: "big", value: inr(sum(overdue)), label: `${plural(new Set(overdue.map((a) => a.patient_id)).size, "patient")} past a week`, size: "lg" },
          { k: "meters", items: buckets.slice(1).map((x, i) => ({ label: x.label, value: `${inr(sum(x.list))} · ${countText(x.list.length)}`, pct: widths[i + 1], tone: i === 1 ? "rose" : "amber" })) },
        ],
      },
      {
        label: "Written off",
        blocks: [
          { k: "big", value: inr(written.reduce((s, a) => s + (a.pay_later_forgiven_paise ?? a.amount_due_paise ?? 0), 0)), label: `${plural(written.length, "session")} written off, all time`, size: "lg" },
          { k: "rows", items: [{ label: "This month", value: inr(writtenMonth.reduce((s, a) => s + (a.pay_later_forgiven_paise ?? a.amount_due_paise ?? 0), 0)) }] },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------- settlements

function settlementsPane(c: BentoCtx, b: { fromMs: number; toMs: number }, noun: string, prev: { fromMs: number; toMs: number; label: string }): BentoBlock[] {
  const feePct = c.inputs.settings?.paymentGatewayFeePercent ?? 0;
  const net = (x: { fromMs: number; toMs: number }) => {
    const g = sumPaid(capturedIn(c, x, { ...c.f, mode: "all", country: "all" }));
    const f = Math.round((g * feePct) / 100);
    const r = (c.inputs.razorpayRefunds ?? []).filter((z) => z.status === "processed" && within(z.processed_at ?? z.first_seen_at, x)).reduce((t, z) => t + z.amount_paise, 0);
    return { gross: g, fees: f, refunded: r, net: Math.max(0, g - f - r) };
  };
  const { gross, fees, refunded, net: toBank } = net(b);
  // Captured today reaches the bank on the next settlement run.
  const inTransit = sumPaid(capturedIn(c, { fromMs: istDayStart(c.nowMs), toMs: istDayStart(c.nowMs) + DAY_MS }, { ...c.f, mode: "all", country: "all" }));
  return [
    {
      k: "big",
      value: inr(toBank),
      label: `to the bank ${noun}, after fees and refunds`,
      size: "lg",
      delta: compareFigures(toBank, net(prev).net, prev.label, "up"),
    },
    {
      k: "rows",
      items: [
        { label: "Captured", value: inr(gross) },
        { label: "In transit (captured today)", value: inr(inTransit) },
        { label: `Gateway fees · ${feePct}%`, value: inr(fees) },
        { label: "Refunded", value: inr(refunded) },
      ],
    },
    { k: "note", text: "Worked out from payments recorded here; Razorpay's own settlement report is not read." },
  ];
}

export function settlements(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.payments || !c.inputs.razorpayRefunds || !c.inputs.settings) return unreadableWidget("settlements", "Razorpay settlements");
  return {
    id: "settlements",
    title: "Razorpay settlements",
    panes: [
      {
        label: "30D",
        blocks: settlementsPane(c, { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS }, "in 30 days", {
          fromMs: istDayStart(c.nowMs) - 59 * DAY_MS,
          toMs: istDayStart(c.nowMs) - 29 * DAY_MS,
          label: "vs the 30 days before",
        }),
      },
      {
        label: "Today",
        blocks: settlementsPane(c, { fromMs: istDayStart(c.nowMs), toMs: istDayStart(c.nowMs) + DAY_MS }, "today", {
          fromMs: istDayStart(c.nowMs) - 7 * DAY_MS,
          toMs: istDayStart(c.nowMs) - 6 * DAY_MS,
          label: "vs the same day last week",
        }),
      },
    ],
  };
}

// ---------------------------------------------------------------- profit & loss

function plPane(s: StatsSnapshot): BentoBlock[] {
  const m = s.money;
  return [
    {
      k: "rows",
      items: [
        { label: "Revenue", value: inr(m.netPaise), tone: "brand" },
        { label: "Therapists", value: `−${inr(m.therapistsPaise)}`, tone: "indigo" },
        { label: "Hospitals", value: `−${inr(m.hospitalsPaise)}`, tone: "slate" },
        { label: "Gateway fees", value: `−${inr(m.gatewayFeePaise)}`, tone: "soft" },
        { label: "Expenses", value: `−${inr(m.expensesPaise)}`, tone: "amber" },
      ],
    },
    { k: "big", value: inr(m.afterCostsPaise), label: "Margin", size: "md", chips: m.marginPercent !== null ? [{ text: `${Math.round(m.marginPercent)}%`, tone: "hi" }] : [] },
    ...(m.unsplitCount > 0 ? [{ k: "note" as const, text: `${plural(m.unsplitCount, "session")} left out until a share is set.` }] : []),
  ];
}

export function pl(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.moneyMonth || !c.inputs.moneyQuarter) return unreadableWidget("pl", "Profit & loss");
  return {
    id: "pl",
    title: "Profit & loss",
    subtitle: "Same sums as Money → This month",
    panes: [
      { label: "Month", subtitle: "Last 30 days", blocks: plPane(c.inputs.moneyMonth) },
      { label: "Quarter", subtitle: "Last 90 days", blocks: plPane(c.inputs.moneyQuarter) },
    ],
  };
}

// ---------------------------------------------------------------- business health

function businessPane(c: BentoCtx, days: number): BentoBlock[] {
  const b = { fromMs: istDayStart(c.nowMs) - (days - 1) * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const capital = (c.inputs.capital ?? []).reduce((s, x) => s + x.amount_paise, 0);
  // The newest balance-sheet date holds the current picture.
  const latest = (c.inputs.balance ?? []).reduce((m, e) => (e.as_of > m ? e.as_of : m), "");
  const sheet = (c.inputs.balance ?? []).filter((e) => e.as_of === latest);
  const assets = sheet.filter((e) => e.side === "asset").reduce((s, e) => s + e.amount_paise, 0);
  const liabilities = sheet.filter((e) => e.side === "liability").reduce((s, e) => s + e.amount_paise, 0);
  const cash = sheet.filter((e) => e.side === "asset" && /cash|bank/i.test(e.label)).reduce((s, e) => s + e.amount_paise, 0);
  const spent = (c.inputs.expenses ?? []).filter((e) => within(`${e.incurred_on}T00:00:00+05:30`, b));
  const spentTotal = spent.reduce((s, e) => s + e.amount_paise, 0);
  const perMonth = (spentTotal / days) * 30;
  const runway = perMonth > 0 && cash > 0 ? Math.floor(cash / perMonth) : null;
  const cats = new Map<string, number>();
  for (const e of spent) cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount_paise);
  const top = [...cats.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5);
  const tones = ["indigo", "amber", "brand", "rose", "slate"] as const;
  const owedOut = [...(owedByTherapist(c.inputs)?.values() ?? [])].reduce((s, v) => s + v, 0);
  return [
    {
      k: "tiles",
      min: 110,
      items: [
        { label: "Capital invested", value: inr(capital) },
        { label: "Cash in the bank", value: latest ? inr(cash) : "Not recorded" },
        { label: `Spent, ${days === 30 ? "this month" : days === 90 ? "this quarter" : "this year"}`, value: inr(spentTotal) },
        { label: "Runway", value: runway === null ? "-" : `${plural(runway, "month")}`, tone: "hi" },
      ],
    },
    top.length
      ? { k: "stack", label: "Spending by category", parts: top.map(([label, v], i) => ({ label, value: inr(v), weight: pctOf(v, spentTotal), tone: tones[i] })) }
      : { k: "note", text: "No expenses recorded in this window." },
    {
      k: "rows",
      items: [
        { label: latest ? `Assets (balance sheet ${latest})` : "Assets", value: inr(assets) },
        { label: "Liabilities", value: inr(liabilities) },
        { label: "Owed out (therapists)", value: inr(owedOut) },
      ],
    },
  ];
}

export function business(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.capital || !c.inputs.balance || !c.inputs.expenses) return unreadableWidget("business", "Business health");
  return {
    id: "business",
    title: "Business health",
    subtitle: "For your accountant",
    panes: [
      { label: "Month", blocks: businessPane(c, 30) },
      { label: "Quarter", blocks: businessPane(c, 90) },
      { label: "Year", blocks: businessPane(c, 365) },
    ],
  };
}

// ---------------------------------------------------------------- therapist payouts

export function payouts(c: BentoCtx): BentoWidgetData {
  const title = "Therapist payouts";
  if (!c.inputs.payoutRequests || !c.inputs.payoutBatches) return unreadableWidget("payouts", title);
  const { names } = maps(c.inputs);
  const reqs = c.inputs.payoutRequests;
  const by = (s: string) => reqs.filter((r) => r.status === s);
  const amt = (list: typeof reqs) => list.reduce((s, r) => s + (r.requested_amount_paise ?? 0), 0);
  const month = { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const paid = reqs.filter((r) => r.status === "completed" && within(r.completed_at, month));
  const open = [...by("pending"), ...by("reviewing")].sort((x, y) => (ms(x.requested_at) ?? 0) - (ms(y.requested_at) ?? 0));
  const reqBlocks: BentoBlock[] = [
    {
      k: "stages",
      items: [
        { label: "Requested", value: countText(open.length) },
        { label: "Pending", value: countText(by("pending").length), note: inr(amt(by("pending"))) },
        { label: "Reviewing", value: countText(by("reviewing").length), note: inr(amt(by("reviewing"))) },
        { label: "Paid, 30 days", value: countText(paid.length), note: inr(amt(paid)), tone: "hi" },
      ],
    },
  ];
  if (open.length) {
    reqBlocks.push({ k: "list", items: open.slice(0, 3).map((r) => ({ title: therapist(c, names.get(r.therapist_id)?.full_name), sub: `Requested ${ageText(r.requested_at, c.nowMs) === "today" ? "today" : `${ageText(r.requested_at, c.nowMs)} ago`}`, right: inr(r.requested_amount_paise ?? 0) })) });
  } else {
    reqBlocks.push({ k: "note", text: "No payout requests waiting." });
  }
  const batches = [...c.inputs.payoutBatches].sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0));
  const batchBlocks: BentoBlock[] = batches.length
    ? [
        { k: "big", value: inr(batches.filter((x) => within(x.created_at, month)).reduce((s, x) => s + x.amount_paise, 0)), label: "paid out in 30 days", size: "md" },
        { k: "rows", items: batches.slice(0, 5).map((x) => ({ label: `${therapist(c, names.get(x.therapist_id ?? "")?.full_name)} · ${whenText(x.created_at, c.nowMs)}`, value: inr(x.amount_paise) })) },
      ]
    : [{ k: "note", text: "No payouts recorded yet." }];
  return { id: "payouts", title, panes: [{ label: "Requests", blocks: reqBlocks }, { label: "Batches", blocks: batchBlocks }], hasNames: true };
}

