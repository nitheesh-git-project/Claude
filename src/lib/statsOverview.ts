// The stats page's figures (/stats, behind its door): Overview and Money.
//
// Everything here is a reading of the same rows, through the same functions,
// as Admin -> Money -> This month: moneyByBucketFor for every money figure,
// packageRevenueInRange for packages, gatewayFeePaise / operatingResult for
// what is left after costs, computeNoShowRate / computeCancellationRate for
// how sessions went. Same dates in, same rupees out -- the stats page is a
// simpler picture of the back office's numbers, never a second opinion.
//
// Only totals and per-period series leave this module. No name, id or row
// reaches the browser: the stats page shows the clinic, not its patients.
import {
  computeCancellationRate,
  computeNoShowRate,
  filterBySlotRange,
  moneyByBucketFor,
  packageRevenueInRange,
  previousRange,
  type MetricsAppointment,
  type MetricsPackagePurchase,
  type MoneyRates,
  type PeriodBucket,
} from "@/lib/adminMetrics";
import { clinicDayParts, formatClinicDateShort, formatClinicMonthYear } from "@/lib/formatDateTime";
import { expensesInRange, gatewayFeePaise, operatingResult, sumExpensesPaise, type ExpenseRow } from "@/lib/operatingCosts";

export type StatsRangeKey = "7d" | "30d" | "90d" | "12m";

export const STATS_RANGES: { key: StatsRangeKey; label: string; days: number; noun: string }[] = [
  { key: "7d", label: "7 days", days: 7, noun: "7 days" },
  { key: "30d", label: "30 days", days: 30, noun: "30 days" },
  { key: "90d", label: "90 days", days: 90, noun: "90 days" },
  { key: "12m", label: "12 months", days: 365, noun: "12 months" },
];

export const DEFAULT_STATS_RANGE: StatsRangeKey = "30d";

export function parseStatsRange(value: unknown): StatsRangeKey {
  return STATS_RANGES.some((r) => r.key === value) ? (value as StatsRangeKey) : DEFAULT_STATS_RANGE;
}

export const STATS_TABS = ["overview", "money", "people", "sessions", "live", "catalog", "trust", "health"] as const;
export type StatsTab = (typeof STATS_TABS)[number];

export function parseStatsTab(value: unknown): StatsTab {
  return STATS_TABS.includes(value as StatsTab) ? (value as StatsTab) : "overview";
}

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

/** Midnight in the clinic's zone (IST) of the day `ms` falls on. */
export function istMidnight(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/**
 * The dates a range covers, the way Admin -> Money -> This month reads its From
 * and To boxes: from midnight (IST) `days` days ago, up to the end of today.
 * So "90 days" here is the Summary screen's own default range, to the rupee.
 */
export function statsRangeBounds(key: StatsRangeKey, nowMs: number): { fromMs: number; toMs: number } {
  const range = STATS_RANGES.find((r) => r.key === key) ?? STATS_RANGES[1];
  const toMs = istMidnight(nowMs) + DAY_MS;
  const fromMs = istMidnight(nowMs - range.days * DAY_MS);
  return { fromMs, toMs };
}

/**
 * The bars a range is drawn with: one per day up to a month, one per week up
 * to a quarter, one per month beyond. Every bucket is a whole IST day or run
 * of days, and together they cover the range exactly, so the bars always add
 * up to the headline beside them.
 */
export function statsBuckets(fromMs: number, toMs: number): PeriodBucket[] {
  const days = Math.round((toMs - fromMs) / DAY_MS);
  const buckets: PeriodBucket[] = [];
  if (days <= 31) {
    for (let start = fromMs; start < toMs; start += DAY_MS) {
      buckets.push({ label: "", startMs: start, endMs: Math.min(start + DAY_MS, toMs) });
    }
  } else if (days <= 120) {
    for (let start = fromMs; start < toMs; start += 7 * DAY_MS) {
      buckets.push({ label: "", startMs: start, endMs: Math.min(start + 7 * DAY_MS, toMs) });
    }
  } else {
    // Calendar months in IST, the first and last clipped to the range.
    let start = fromMs;
    while (start < toMs) {
      const local = new Date(start + IST_OFFSET_MS);
      const nextMonthLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1);
      const end = Math.min(nextMonthLocal - IST_OFFSET_MS, toMs);
      buckets.push({ label: "", startMs: start, endMs: end });
      start = end;
    }
  }
  return buckets;
}

export type StatsAppointment = MetricsAppointment & {
  patient_rating_excluded?: boolean | null;
  /** How long the session runs; read by the Live tab's "right now". */
  duration_minutes?: number | null;
  /** The home-visit area it was booked in (Catalog tab). */
  visit_area_id?: string | null;
  /** The promo code it used, when it used one (Catalog tab). */
  promo_code_id?: string | null;
  /** Whether a meeting link exists yet -- never the link itself (Health tab). */
  has_meet_link?: boolean;
};

export type StatsPatient = {
  id: string;
  created_at: string | null;
  /** Came through a partner hospital (referred_by_hospital_id is set). */
  referred?: boolean;
};

export type StatsInputs = {
  appointments: StatsAppointment[];
  patients: StatsPatient[];
  packagePurchases: MetricsPackagePurchase[];
  expenses: ExpenseRow[];
  rates: MoneyRates;
  gatewayFeePercent: number;
};

export type StatsChange = { percent: number | null; direction: "up" | "down" | "flat" };

export function statsChange(current: number, previous: number): StatsChange {
  if (previous === 0) return { percent: null, direction: current > 0 ? "up" : "flat" };
  const percent = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(percent) < 0.5) return { percent, direction: "flat" };
  return { percent, direction: percent > 0 ? "up" : "down" };
}

export type StatsSnapshot = {
  range: StatsRangeKey;
  rangeNoun: string;
  fromMs: number;
  toMs: number;
  /** One entry per bar: when it starts and ends. */
  buckets: { startMs: number; endMs: number }[];
  money: {
    /** Paid minus refunded: Admin -> Money -> This month's net revenue. */
    netPaise: number;
    /** Sessions in the range that count towards it: paid, or delivered on agreed terms. */
    paidSessions: number;
    previousNetPaise: number;
    change: StatsChange;
    grossPaise: number;
    refundsPaise: number;
    therapistsPaise: number;
    hospitalsPaise: number;
    clinicPaise: number;
    /** Sessions left out of the split because a rate isn't set. */
    unsplitCount: number;
    unsplitPaise: number;
    gatewayFeePaise: number;
    expensesPaise: number;
    afterCostsPaise: number;
    marginPercent: number | null;
    packagesPaise: number;
    netByBucket: number[];
    clinicByBucket: number[];
  };
  sessions: {
    completed: number;
    previousCompleted: number;
    change: StatsChange;
    completedByBucket: number[];
    today: number;
    next7Days: number;
    noShowRate: number | null;
    cancellationRate: number | null;
  };
  patients: {
    newCount: number;
    previousNew: number;
    change: StatsChange;
    newByBucket: number[];
  };
  rating: { average: number | null; count: number };
};

function sum(values: number[]): number {
  return values.reduce((s, v) => s + v, 0);
}

function countByBucket(times: number[], buckets: PeriodBucket[]): number[] {
  const counts = buckets.map(() => 0);
  for (const ms of times) {
    const idx = buckets.findIndex((b) => ms >= b.startMs && ms < b.endMs);
    if (idx >= 0) counts[idx] += 1;
  }
  return counts;
}

function slotMs(a: { slot_time: string | null }): number | null {
  if (!a.slot_time) return null;
  const ms = new Date(a.slot_time).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function createdMs(p: StatsPatient): number | null {
  if (!p.created_at) return null;
  const ms = new Date(p.created_at).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** A session that is going ahead: booked and paid (or on agreed terms), not cancelled, not done yet. */
export function isUpcomingSession(a: Pick<StatsAppointment, "status" | "payment_status" | "payment_terms">): boolean {
  if (a.status === "cancelled" || a.status === "completed") return false;
  return a.payment_status === "paid" || a.payment_terms === "pay_later";
}

/** `span` names the days itself (the stats page's own range) instead of a preset's. */
export function buildStatsSnapshot(
  inputs: StatsInputs,
  range: StatsRangeKey,
  nowMs: number,
  span: { fromMs: number; toMs: number } = statsRangeBounds(range, nowMs)
): StatsSnapshot {
  const { fromMs, toMs } = span;
  const buckets = statsBuckets(fromMs, toMs);
  const previous = previousRange(fromMs, toMs);
  const previousBuckets: PeriodBucket[] = [{ label: "", startMs: previous.fromMs, endMs: previous.toMs }];

  const inRange = filterBySlotRange(inputs.appointments, fromMs, toMs) as StatsAppointment[];
  const inPrevious = filterBySlotRange(inputs.appointments, previous.fromMs, previous.toMs);

  // --- Money: one moneyByBucketFor pass, exactly as the Summary screen. ---
  const { therapistSharePercent, patientHospitalSharePercent, hospitalReferredPatientIds } = inputs.rates;
  const homeShare = inputs.rates.therapistHomeVisitSharePercent ?? {};
  const money = moneyByBucketFor(inRange, buckets, therapistSharePercent, patientHospitalSharePercent, hospitalReferredPatientIds, homeShare);
  const previousMoney = moneyByBucketFor(
    inPrevious,
    previousBuckets,
    therapistSharePercent,
    patientHospitalSharePercent,
    hospitalReferredPatientIds,
    homeShare
  );
  const netPaise = sum(money.netRevenuePaise);
  const previousNetPaise = sum(previousMoney.netRevenuePaise);
  const clinicPaise = sum(money.clinicSharePaise);
  const gateway = gatewayFeePaise(inRange, inputs.gatewayFeePercent, fromMs, toMs);
  const expensesPaise = sumExpensesPaise(expensesInRange(inputs.expenses, fromMs, toMs));
  const operating = operatingResult({
    clinicSharePaise: clinicPaise,
    gatewayFeePaise: gateway,
    recordedExpensesPaise: expensesPaise,
    netRevenuePaise: netPaise,
  });

  // --- Sessions ---
  const completedInRange = inRange.filter((a) => a.status === "completed");
  const completedPrevious = inPrevious.filter((a) => a.status === "completed").length;
  const todayStart = istMidnight(nowMs);
  const todayEnd = todayStart + DAY_MS;
  let today = 0;
  let next7Days = 0;
  for (const a of inputs.appointments) {
    const ms = slotMs(a);
    if (ms === null || !isUpcomingSession(a as StatsAppointment)) continue;
    if (ms >= todayStart && ms < todayEnd) today += 1;
    if (ms >= nowMs && ms < nowMs + 7 * DAY_MS) next7Days += 1;
  }

  // --- New patients: accounts made in the range ---
  const created = inputs.patients.map(createdMs).filter((ms): ms is number => ms !== null);
  const newInRange = created.filter((ms) => ms >= fromMs && ms < toMs);
  const newPrevious = created.filter((ms) => ms >= previous.fromMs && ms < previous.toMs).length;

  // --- Rating: patients' stars on sessions completed in the range ---
  const ratings = completedInRange
    .filter((a) => typeof a.patient_rating === "number" && a.patient_rating > 0 && !a.patient_rating_excluded)
    .map((a) => a.patient_rating as number);

  const rangeInfo = STATS_RANGES.find((r) => r.key === range) ?? STATS_RANGES[1];

  return {
    range,
    rangeNoun: rangeInfo.noun,
    fromMs,
    toMs,
    buckets: buckets.map((b) => ({ startMs: b.startMs, endMs: b.endMs })),
    money: {
      netPaise,
      paidSessions: inRange.filter(
        (a) => a.payment_status === "paid" || (a.payment_terms === "pay_later" && a.status === "completed")
      ).length,
      previousNetPaise,
      change: statsChange(netPaise, previousNetPaise),
      grossPaise: sum(money.grossRevenuePaise),
      refundsPaise: sum(money.refundedPaise),
      therapistsPaise: sum(money.therapistCutPaise),
      hospitalsPaise: sum(money.hospitalCutPaise),
      clinicPaise,
      unsplitCount: money.excludedCount,
      unsplitPaise: money.excludedRevenuePaise,
      gatewayFeePaise: gateway,
      expensesPaise,
      afterCostsPaise: operating.operatingProfitPaise,
      marginPercent: operating.marginPercent,
      packagesPaise: packageRevenueInRange(inputs.packagePurchases, "all", fromMs, toMs),
      netByBucket: money.netRevenuePaise,
      clinicByBucket: money.clinicSharePaise,
    },
    sessions: {
      completed: completedInRange.length,
      previousCompleted: completedPrevious,
      change: statsChange(completedInRange.length, completedPrevious),
      completedByBucket: countByBucket(
        completedInRange.map(slotMs).filter((ms): ms is number => ms !== null),
        buckets
      ),
      today,
      next7Days,
      noShowRate: computeNoShowRate(completedInRange).rate,
      cancellationRate: computeCancellationRate(inRange).rate,
    },
    patients: {
      newCount: newInRange.length,
      previousNew: newPrevious,
      change: statsChange(newInRange.length, newPrevious),
      newByBucket: countByBucket(newInRange, buckets),
    },
    rating: {
      average: ratings.length > 0 ? sum(ratings) / ratings.length : null,
      count: ratings.length,
    },
  };
}

/**
 * What one bar is called, in the clinic's zone: "12 Sep" for a day,
 * "12-18 Sep" for a week, "Sep 2026" for a month. Bars are whole IST days, so
 * the last instant of a bucket is the day before its end.
 */
export function statsBucketLabel(bucket: { startMs: number; endMs: number }): string {
  const days = Math.round((bucket.endMs - bucket.startMs) / DAY_MS);
  if (days <= 1) return formatClinicDateShort(bucket.startMs);
  const lastDay = bucket.endMs - DAY_MS;
  if (days <= 7) {
    const start = clinicDayParts(bucket.startMs);
    const end = clinicDayParts(lastDay);
    return start.month === end.month
      ? `${start.day}–${end.day} ${end.month}`
      : `${start.day} ${start.month} – ${end.day} ${end.month}`;
  }
  return formatClinicMonthYear(bucket.startMs);
}

/**
 * A money figure short enough for an axis or a small tile, in the Indian
 * grouping a reader here counts in: ₹950, ₹12.5K, ₹4.2L, ₹1.3Cr. Whole
 * rupees; the exact figure is always one hover or one table away.
 */
export function formatInrCompact(paise: number): string {
  const rupees = Math.round((Number.isFinite(paise) ? paise : 0) / 100);
  const sign = rupees < 0 ? "-" : "";
  const n = Math.abs(rupees);
  const short = (value: number, unit: string) => {
    const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
    return `${sign}₹${rounded.toLocaleString("en-IN")}${unit}`;
  };
  if (n < 1_000) return `${sign}₹${n.toLocaleString("en-IN")}`;
  if (n < 1_00_000) return short(n / 1_000, "K");
  if (n < 1_00_00_000) return short(n / 1_00_000, "L");
  return short(n / 1_00_00_000, "Cr");
}

/** The top of a bar chart's scale: the tallest bar rounded up to a clean figure. */
export function niceCeiling(max: number): number {
  if (!(max > 0)) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (max <= step * magnitude) return step * magnitude;
  }
  return 10 * magnitude;
}
