import { describe, expect, it } from "vitest";
import type { MetricsAppointment } from "./adminMetrics";
import { groupMoney, moneyMonth, programmesSold } from "./moneyMonth";
import { DEFAULT_FINANCE_SETTINGS, keptPaise, profitAndLoss, type FinanceExpenseRow } from "./financeMetrics";
import { periodMs } from "./moneyPeriod";

const dec = periodMs({ from: "2026-12-01", to: "2026-12-31" });
const rates = {
  therapistSharePercent: { t1: 60 },
  patientHospitalSharePercent: { p2: 10 },
  hospitalReferredPatientIds: { p2: true as const },
};

function session(over: Partial<MetricsAppointment>): MetricsAppointment {
  return {
    id: Math.random().toString(36),
    status: "completed",
    payment_status: "paid",
    amount_paid_paise: 100_000,
    category_id: "knee",
    therapist_id: "t1",
    patient_id: "p1",
    created_at: "2026-12-01T04:00:00Z",
    paid_at: "2026-12-01T04:00:00Z",
    slot_time: "2026-12-10T04:30:00Z",
    no_show: false,
    refund_status: null,
    refund_amount_paise: null,
    concern: null,
    razorpay_payment_id: null,
    ...over,
  } as MetricsAppointment;
}

const appointments = [
  session({}),
  session({ patient_id: "p2" }),
  session({ therapist_id: "t2", refund_status: "processed", refund_amount_paise: 25_000 }),
  session({ slot_time: "2026-11-10T04:30:00Z" }),
];
const expenses: FinanceExpenseRow[] = [
  { id: "e1", incurred_on: "2026-12-05", category: "Rent", description: null, amount_paise: 30_000, cost_class: "fixed" },
  { id: "e2", incurred_on: "2026-12-06", category: "Other", description: null, amount_paise: 5_000, cost_class: "depreciation" },
  { id: "e3", incurred_on: "2026-11-05", category: "Rent", description: null, amount_paise: 99_000, cost_class: "fixed" },
];

describe("moneyMonth", () => {
  const m = moneyMonth({ appointments, expenses, gatewayFeePercent: 2, rates, ...dec });

  it("adds up: every rupee that came in is somebody's", () => {
    expect(m.chargedPaise).toBe(300_000);
    expect(m.refundedPaise).toBe(25_000);
    expect(m.cameInPaise).toBe(275_000);
    expect(m.therapistPaise).toBe(120_000);
    expect(m.partnerPaise).toBe(10_000);
    // The therapist with no share set: what they brought in, after its refund.
    expect(m.unsplitPaise).toBe(75_000);
    expect(m.unsplitSessions).toBe(1);
    expect(m.costsPaise).toBe(35_000);
    expect(m.therapistPaise + m.partnerPaise + m.unsplitPaise + m.feesPaise + m.costsPaise + m.keptPaise).toBe(
      m.cameInPaise
    );
  });

  it("is the same 'kept' the accountant's page starts from", () => {
    const pl = profitAndLoss({
      netRevenuePaise: m.cameInPaise,
      therapistCutPaise: m.therapistPaise,
      partnerCutPaise: m.partnerPaise,
      unsplitPaise: m.unsplitPaise,
      gatewayFeePaise: m.feesPaise,
      expenses: expenses.slice(0, 2),
      investments: [],
      ...dec,
      settings: DEFAULT_FINANCE_SETTINGS,
    });
    expect(keptPaise(pl)).toBe(m.keptPaise);
  });

  it("draws the trend from the same sessions", () => {
    expect(m.cameInByBucket.reduce((a, b) => a + b, 0)).toBe(m.cameInPaise);
  });

  it("groups them without losing any", () => {
    const byTherapist = groupMoney(m.lines, (l) => l.therapistId);
    expect(byTherapist.map((g) => g.id)).toEqual(["t1", "t2"]);
    expect(byTherapist.reduce((s, g) => s + g.cameInPaise, 0)).toBe(m.cameInPaise);
    expect(byTherapist[0]).toMatchObject({ sessions: 2, therapistPaise: 120_000, leftPaise: 70_000 });
    // Nobody's share is known for t2, so their row says so rather than "kept".
    expect(byTherapist.map((g) => g.unsplitPaise)).toEqual([0, 75_000]);
  });
});

describe("programmesSold", () => {
  it("counts packs of both kinds by the day they were paid, less refunds", () => {
    const paidAt = "2026-12-10T04:30:00Z";
    expect(
      programmesSold(
        [
          { paymentStatus: "paid", paidPaise: 500_000, refundedPaise: 100_000, paidAt },
          { paymentStatus: "paid", paidPaise: 300_000, paidAt },
          { paymentStatus: "unpaid", paidPaise: 300_000, paidAt: null },
          { paymentStatus: "paid", paidPaise: 300_000, refundedPaise: 300_000, paidAt },
          { paymentStatus: "paid", paidPaise: 300_000, paidAt: "2026-11-10T04:30:00Z" },
        ],
        dec.fromMs,
        dec.toMs
      )
    ).toEqual({ count: 2, paise: 700_000 });
  });
});
