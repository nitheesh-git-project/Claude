import { describe, expect, it } from "vitest";
import { patientProfit } from "@/lib/patientProfit";
import type { MetricsAppointment } from "@/lib/adminMetrics";

const rates = {
  therapistSharePercent: { t1: 60 },
  patientHospitalSharePercent: {},
  hospitalReferredPatientIds: {},
};

const session = (over: Partial<MetricsAppointment>): MetricsAppointment => ({
  id: "a",
  status: "completed",
  payment_status: "paid",
  amount_paid_paise: 100_000,
  category_id: null,
  therapist_id: "t1",
  patient_id: "p1",
  created_at: "2026-12-01T00:00:00Z",
  paid_at: "2026-12-01T00:00:00Z",
  slot_time: "2026-12-02T00:00:00Z",
  no_show: false,
  refund_status: null,
  refund_amount_paise: null,
  concern: null,
  razorpay_payment_id: null,
  therapist_payout_paid_at: null,
  therapist_payout_amount_paise: null,
  therapist_payout_method: null,
  therapist_payout_note: null,
  patient_rating: null,
  patient_feedback: null,
  therapist_rating: null,
  therapist_feedback: null,
  ...over,
});

describe("patientProfit", () => {
  it("keeps what is left after the therapist's share", () => {
    const p = patientProfit([session({})], rates);
    expect(p).toMatchObject({ paidPaise: 100_000, payoutPaise: 60_000, keptPaise: 40_000 });
  });

  it("takes a refund off", () => {
    const p = patientProfit([session({ refund_status: "processed", refund_amount_paise: 25_000 })], rates);
    expect(p).toMatchObject({ paidPaise: 75_000, payoutPaise: 60_000, keptPaise: 15_000 });
  });

  it("leaves out a cancelled session that was refunded in full", () => {
    const p = patientProfit(
      [session({ status: "cancelled", refund_status: "processed", refund_amount_paise: 100_000 })],
      rates
    );
    expect(p).toMatchObject({ sessions: [], paidPaise: 0, payoutPaise: 0, keptPaise: 0 });
  });

  it("pays no therapist for a late cancellation the clinic kept the money for", () => {
    const p = patientProfit([session({ status: "cancelled", refund_status: "not_eligible" })], rates);
    expect(p).toMatchObject({ paidPaise: 100_000, payoutPaise: 0, keptPaise: 100_000 });
  });

  it("keeps a session still to come out of the sums", () => {
    const p = patientProfit([session({ status: "confirmed" })], rates);
    expect(p).toMatchObject({ sessions: [], keptPaise: 0, upcomingPaise: 100_000 });
  });

  it("counts a session with no share set instead of guessing", () => {
    const p = patientProfit([session({ therapist_id: "t2" })], rates);
    expect(p).toMatchObject({ sessions: [], unsplitCount: 1 });
  });
});
