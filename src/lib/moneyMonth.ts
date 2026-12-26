// "This month" on Money: what came in, who it went to, and what was kept.
//
// One pass, one answer. The page, its session lists, the comparison with the
// month before and the "You kept" line on the accountant's page are all this
// function, so they cannot print two profits. The sums themselves are
// adminMetrics.ts and operatingCosts.ts. No React, no database.

import {
  buildBuckets,
  explainMoneyLines,
  filterBySlotRange,
  type MetricsAppointment,
  type MoneyLine,
  type MoneyRates,
  type PeriodBucket,
} from "./adminMetrics";
import { expensesInRange, gatewayFeePaise, sumExpensesPaise, type ExpenseRow } from "./operatingCosts";

export type MoneyMonth = {
  buckets: PeriodBucket[];
  lines: MoneyLine[];
  /** Charged for the sessions in these dates, before any refund. */
  chargedPaise: number;
  refundedPaise: number;
  /** Charged less refunds. */
  cameInPaise: number;
  therapistPaise: number;
  partnerPaise: number;
  feesPaise: number;
  costsPaise: number;
  costEntries: number;
  /** Came in for sessions nobody can share out yet: no therapist, or no share
   *  set. Held back from "kept" rather than counted as the clinic's. */
  unsplitPaise: number;
  unsplitSessions: number;
  keptPaise: number;
  cameInByBucket: number[];
};

export function moneyMonth({
  appointments,
  expenses,
  gatewayFeePercent,
  rates,
  fromMs,
  toMs,
}: {
  appointments: MetricsAppointment[];
  expenses: ExpenseRow[];
  gatewayFeePercent: number;
  rates: MoneyRates;
  fromMs: number;
  toMs: number;
}): MoneyMonth {
  const inRange = filterBySlotRange(appointments, fromMs, toMs);
  const buckets = buildBuckets(fromMs, toMs);
  const lines = explainMoneyLines(inRange, buckets, rates);
  const total = (pick: (l: MoneyLine) => number) => lines.reduce((sum, l) => sum + pick(l), 0);

  const chargedPaise = total((l) => l.paidPaise);
  const refundedPaise = total((l) => l.refundPaise);
  const cameInPaise = chargedPaise - refundedPaise;
  const therapistPaise = total((l) => l.therapistCutPaise);
  const partnerPaise = total((l) => l.hospitalCutPaise);
  const unsplit = lines.filter((l) => l.excluded);
  const unsplitPaise = unsplit.reduce((sum, l) => sum + l.paidPaise - l.refundPaise, 0);
  const rangeExpenses = expensesInRange(expenses, fromMs, toMs);
  const costsPaise = sumExpensesPaise(rangeExpenses);
  const feesPaise = gatewayFeePaise(inRange, gatewayFeePercent, fromMs, toMs);

  return {
    buckets,
    lines,
    chargedPaise,
    refundedPaise,
    cameInPaise,
    therapistPaise,
    partnerPaise,
    feesPaise,
    costsPaise,
    costEntries: rangeExpenses.length,
    unsplitPaise,
    unsplitSessions: unsplit.length,
    keptPaise: cameInPaise - unsplitPaise - therapistPaise - partnerPaise - feesPaise - costsPaise,
    cameInByBucket: buckets.map((b) =>
      lines.reduce(
        (sum, l) => (l.slotMs >= b.startMs && l.slotMs < b.endMs ? sum + l.paidPaise - l.refundPaise : sum),
        0
      )
    ),
  };
}

export type MoneyGroup = {
  /** Null for the sessions that have none (no therapist yet, no condition). */
  id: string | null;
  sessions: number;
  cameInPaise: number;
  therapistPaise: number;
  /** After the therapist and any partner hospital, before fees and costs. */
  leftPaise: number;
  /** Came in, but with no share set yet, so it is in neither figure above. */
  unsplitPaise: number;
  lines: MoneyLine[];
};

/** The same sessions, grouped by treatment, therapist or patient. Biggest first. */
export function groupMoney(lines: readonly MoneyLine[], by: (l: MoneyLine) => string | null): MoneyGroup[] {
  const groups = new Map<string | null, MoneyGroup>();
  for (const l of lines) {
    const id = by(l);
    const g = groups.get(id) ?? { id, sessions: 0, cameInPaise: 0, therapistPaise: 0, leftPaise: 0, unsplitPaise: 0, lines: [] };
    g.sessions += 1;
    g.cameInPaise += l.paidPaise - l.refundPaise;
    g.therapistPaise += l.therapistCutPaise;
    g.leftPaise += l.clinicSharePaise;
    if (l.excluded) g.unsplitPaise += l.netPaise;
    g.lines.push(l);
    groups.set(id, g);
  }
  return [...groups.values()].sort((a, b) => b.cameInPaise - a.cameInPaise);
}

export type SoldProgramme = {
  paymentStatus: string | null;
  paidPaise: number | null;
  refundedPaise?: number | null;
  paidAt: string | null;
};

/**
 * Programmes and home-visit packs paid for in these dates, less what went
 * back. Not part of "came in": their money is counted session by session, on
 * the day each one takes place.
 */
export function programmesSold(
  purchases: readonly SoldProgramme[],
  fromMs: number,
  toMs: number
): { count: number; paise: number } {
  let count = 0;
  let paise = 0;
  for (const p of purchases) {
    if (p.paymentStatus !== "paid" && p.paymentStatus !== "refunded") continue;
    const ms = p.paidAt ? Date.parse(p.paidAt) : NaN;
    if (!Number.isFinite(ms) || ms < fromMs || ms >= toMs) continue;
    const kept = Math.max(0, (p.paidPaise ?? 0) - (p.refundedPaise ?? 0));
    if (kept === 0) continue;
    count += 1;
    paise += kept;
  }
  return { count, paise };
}
