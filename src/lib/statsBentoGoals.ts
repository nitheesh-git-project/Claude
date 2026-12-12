// "This month's goals": money in and completed sessions against the monthly
// goals set on the stats door's settings (statsGoals.ts). Clinic-wide and
// per IST calendar month, so the page's range and filters do not move it.
// The weekly summary email (statsWeekly.ts) reads the same two figures.
import type { BentoBlock, BentoWidgetData } from "./statsBentoBlocks";
import { countText, unreadableWidget } from "./statsBentoBlocks";
import type { BentoInputs } from "./statsBentoInputs";
import { capturedPaise, inr, inrShort, isCaptured, ms, type BentoCtx } from "./statsBentoCommon";
import { goalProgress, istMonth, type GoalProgress } from "./statsGoals";

type Span = { fromMs: number; toMs: number };

function inSpan(value: string | null | undefined, b: Span): boolean {
  const t = ms(value);
  return t !== null && t >= b.fromMs && t < b.toMs;
}

/** Money in over a span, every mode and country: captured payments plus cash taken at the door. */
export function moneyInPaise(inputs: Pick<BentoInputs, "payments" | "appointments">, b: Span): number | null {
  if (!inputs.payments || !inputs.appointments) return null;
  const paid = inputs.payments.filter((p) => isCaptured(p) && inSpan(p.captured_at, b)).reduce((s, p) => s + capturedPaise(p), 0);
  const cash = inputs.appointments
    .filter((a) => (a.cash_collected_amount_paise ?? 0) > 0 && inSpan(a.cash_collected_at, b))
    .reduce((s, a) => s + (a.cash_collected_amount_paise ?? 0), 0);
  return paid + cash;
}

/** Sessions completed over a span (a no-show is not one), dated when completed. */
export function sessionsDoneIn(inputs: Pick<BentoInputs, "appointments">, b: Span): number | null {
  if (!inputs.appointments) return null;
  return inputs.appointments.filter((a) => a.status === "completed" && !a.no_show && inSpan(a.completed_at ?? a.slot_time, b)).length;
}

/** One sentence on where a goal stands, in words (the meter's colour is never the only signal). */
export function goalSentence(p: GoalProgress, money: boolean): string {
  const fmt = (n: number) => (money ? inr(n) : countText(n));
  if (p.reached) return p.actual > p.goal ? `Goal reached, ${fmt(p.actual - p.goal)} over` : "Goal reached";
  if (p.onPace) return `On pace for ${money ? inrShort(p.projected) : countText(p.projected)} by the month's end`;
  const each = money ? inr(p.perDayNeeded) : `${countText(p.perDayNeeded)} ${p.perDayNeeded === 1 ? "session" : "sessions"}`;
  return p.daysLeft > 0 ? `Behind: needs ${each} a day for the ${p.daysLeft + 1} days left` : `Behind: needs ${each} today`;
}

export function goals(c: BentoCtx): BentoWidgetData {
  const id = "goals";
  const title = "This month's goals";
  const set = c.inputs.goals;
  if (!set) return unreadableWidget(id, title);
  const m = istMonth(c.nowMs);
  const subtitle = `${m.label}, day ${m.day} of ${m.days} · every mode`;
  if (set.moneyPaise === null && set.sessions === null) {
    return { id, title, subtitle, panes: [{ label: "", blocks: [{ k: "empty", text: "No monthly goals are set yet.", tone: "off" }] }] };
  }
  const month = { fromMs: m.fromMs, toMs: m.toMs };
  const meters: Extract<BentoBlock, { k: "meters" }>["items"] = [];
  const rows: Extract<BentoBlock, { k: "list" }>["items"] = [];
  let expected = 0;
  if (set.moneyPaise !== null) {
    const actual = moneyInPaise(c.inputs, month);
    if (actual === null) return unreadableWidget(id, title);
    const p = goalProgress(actual, set.moneyPaise, c.nowMs);
    expected = p.expectedPct;
    meters.push({ label: "Money in", value: `${inrShort(actual)} of ${inrShort(p.goal)} · ${p.pct}%`, pct: p.pct, tone: p.onPace ? "brand" : "amber", mark: p.expectedPct });
    rows.push({ title: "Money in", sub: goalSentence(p, true), chip: { text: p.reached ? "Reached" : p.onPace ? "On pace" : "Behind", tone: p.onPace ? "hi" : "amber" } });
  }
  if (set.sessions !== null) {
    const actual = sessionsDoneIn(c.inputs, month);
    if (actual === null) return unreadableWidget(id, title);
    const p = goalProgress(actual, set.sessions, c.nowMs);
    expected = p.expectedPct;
    meters.push({ label: "Completed sessions", value: `${countText(actual)} of ${countText(p.goal)} · ${p.pct}%`, pct: p.pct, tone: p.onPace ? "brand" : "amber", mark: p.expectedPct });
    rows.push({ title: "Completed sessions", sub: goalSentence(p, false), chip: { text: p.reached ? "Reached" : p.onPace ? "On pace" : "Behind", tone: p.onPace ? "hi" : "amber" } });
  }
  const blocks: BentoBlock[] = [
    { k: "meters", items: meters },
    { k: "list", items: rows, plain: true },
    { k: "note", text: `The line on each bar is where an even pace would be by the end of today (${expected}% of the month).` },
  ];
  return { id, title, subtitle, panes: [{ label: "", blocks }] };
}
