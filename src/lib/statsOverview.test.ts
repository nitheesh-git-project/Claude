import { describe, expect, it } from "vitest";
import { moneyByBucketFor } from "@/lib/adminMetrics";
import {
  buildStatsSnapshot,
  istMidnight,
  parseStatsRange,
  parseStatsTab,
  statsBucketLabel,
  statsBuckets,
  statsChange,
  statsRangeBounds,
  type StatsAppointment,
  type StatsInputs,
} from "@/lib/statsOverview";

const NOW = new Date("2026-12-10T12:00:00+05:30").getTime();
const ist = (s: string) => new Date(`${s}+05:30`).getTime();

function appt(over: Partial<StatsAppointment>): StatsAppointment {
  return {
    id: Math.random().toString(36).slice(2),
    status: "completed",
    payment_status: "paid",
    amount_paid_paise: 100_000,
    category_id: "c1",
    therapist_id: "t1",
    patient_id: "p1",
    created_at: "2026-11-01T00:00:00Z",
    paid_at: null,
    slot_time: "2026-12-01T10:00:00+05:30",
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
  };
}

function inputs(over: Partial<StatsInputs> = {}): StatsInputs {
  return {
    appointments: [],
    patients: [],
    packagePurchases: [],
    expenses: [],
    rates: { therapistSharePercent: { t1: 60 }, patientHospitalSharePercent: {}, hospitalReferredPatientIds: {} },
    gatewayFeePercent: 2,
    ...over,
  };
}

describe("ranges", () => {
  it("parses only known ranges and tabs", () => {
    expect(parseStatsRange("7d")).toBe("7d");
    expect(parseStatsRange("12m")).toBe("12m");
    expect(parseStatsRange("1y")).toBe("30d");
    expect(parseStatsRange(undefined)).toBe("30d");
    expect(parseStatsTab("money")).toBe("money");
    expect(parseStatsTab("people")).toBe("people");
    expect(parseStatsTab("live")).toBe("live");
    expect(parseStatsTab("catalog")).toBe("catalog");
    expect(parseStatsTab("trust")).toBe("trust");
    expect(parseStatsTab("health")).toBe("health");
    expect(parseStatsTab("nope")).toBe("overview");
  });

  it("runs from IST midnight N days ago to the end of today, like Money -> This month", () => {
    const { fromMs, toMs } = statsRangeBounds("30d", NOW);
    expect(fromMs).toBe(ist("2026-11-10T00:00:00"));
    expect(toMs).toBe(ist("2026-12-11T00:00:00"));
    // Just after IST midnight is still the new day, not the UTC one.
    expect(istMidnight(ist("2026-12-10T00:10:00"))).toBe(ist("2026-12-10T00:00:00"));
  });

  it("draws days, then weeks, then months, covering the range exactly", () => {
    for (const key of ["7d", "30d", "90d", "12m"] as const) {
      const { fromMs, toMs } = statsRangeBounds(key, NOW);
      const buckets = statsBuckets(fromMs, toMs);
      expect(buckets[0].startMs).toBe(fromMs);
      expect(buckets[buckets.length - 1].endMs).toBe(toMs);
      for (let i = 1; i < buckets.length; i++) expect(buckets[i].startMs).toBe(buckets[i - 1].endMs);
    }
    const days = statsBuckets(...Object.values(statsRangeBounds("30d", NOW)) as [number, number]);
    expect(days).toHaveLength(31);
    const weeks = statsBuckets(...Object.values(statsRangeBounds("90d", NOW)) as [number, number]);
    expect(weeks).toHaveLength(13);
    const months = statsBuckets(...Object.values(statsRangeBounds("12m", NOW)) as [number, number]);
    expect(months).toHaveLength(13);
    expect(months[1].startMs).toBe(ist("2026-01-01T00:00:00"));
  });

  it("names each bar in the clinic's zone", () => {
    expect(statsBucketLabel({ startMs: ist("2026-12-01T00:00:00"), endMs: ist("2026-12-02T00:00:00") })).toBe("1 Dec");
    expect(statsBucketLabel({ startMs: ist("2026-12-01T00:00:00"), endMs: ist("2026-12-08T00:00:00") })).toBe("1–7 Dec");
    expect(statsBucketLabel({ startMs: ist("2026-11-28T00:00:00"), endMs: ist("2026-12-05T00:00:00") })).toBe(
      "28 Nov – 4 Dec"
    );
    expect(statsBucketLabel({ startMs: ist("2026-11-01T00:00:00"), endMs: ist("2026-12-01T00:00:00") })).toBe("Nov 2026");
  });
});

describe("statsChange", () => {
  it("gives no percentage when there was nothing before", () => {
    expect(statsChange(5, 0)).toEqual({ percent: null, direction: "up" });
    expect(statsChange(0, 0)).toEqual({ percent: null, direction: "flat" });
    expect(statsChange(150, 100)).toEqual({ percent: 50, direction: "up" });
    expect(statsChange(50, 100)).toEqual({ percent: -50, direction: "down" });
  });
});

describe("buildStatsSnapshot", () => {
  it("money is moneyByBucketFor over the same rows and dates, to the paisa", () => {
    const appointments = [
      appt({ slot_time: "2026-12-01T10:00:00+05:30", amount_paid_paise: 100_000 }),
      appt({ slot_time: "2026-12-05T10:00:00+05:30", amount_paid_paise: 80_000, refund_status: "processed", refund_amount_paise: 20_000 }),
      // Before the range: in the comparison, not the figure.
      appt({ slot_time: "2026-10-20T10:00:00+05:30", amount_paid_paise: 50_000 }),
      // Unpaid: counts for nothing.
      appt({ status: "confirmed", payment_status: "pending", slot_time: "2026-12-03T10:00:00+05:30" }),
      // No rate set for this therapist: revenue, but left out of the split.
      appt({ therapist_id: "t9", slot_time: "2026-12-06T10:00:00+05:30", amount_paid_paise: 40_000 }),
    ];
    const input = inputs({ appointments });
    const snap = buildStatsSnapshot(input, "30d", NOW);
    const { fromMs, toMs } = statsRangeBounds("30d", NOW);
    const direct = moneyByBucketFor(
      appointments.filter((a) => {
        const ms = new Date(a.slot_time as string).getTime();
        return ms >= fromMs && ms < toMs;
      }),
      [{ label: "", startMs: fromMs, endMs: toMs }],
      input.rates.therapistSharePercent,
      {},
      {}
    );
    expect(snap.money.netPaise).toBe(direct.netRevenuePaise[0]);
    expect(snap.money.netPaise).toBe(200_000);
    expect(snap.money.paidSessions).toBe(3);
    expect(snap.money.refundsPaise).toBe(20_000);
    expect(snap.money.therapistsPaise).toBe(direct.therapistCutPaise[0]);
    expect(snap.money.clinicPaise).toBe(direct.clinicSharePaise[0]);
    expect(snap.money.unsplitCount).toBe(1);
    expect(snap.money.unsplitPaise).toBe(40_000);
    expect(snap.money.netByBucket.reduce((s, v) => s + v, 0)).toBe(snap.money.netPaise);
    expect(snap.money.previousNetPaise).toBe(50_000);
    expect(snap.money.change.direction).toBe("up");
    // Gateway fee on gross paid online (2% of 2,20,000 paise).
    expect(snap.money.gatewayFeePaise).toBe(4_400);
  });

  it("takes costs off what the clinic keeps", () => {
    const snap = buildStatsSnapshot(
      inputs({
        appointments: [appt({ amount_paid_paise: 100_000 })],
        expenses: [
          { id: "e1", incurred_on: "2026-12-02", category: "rent", description: null, amount_paise: 10_000 },
          { id: "e2", incurred_on: "2026-01-02", category: "rent", description: null, amount_paise: 99_000 },
        ],
      }),
      "30d",
      NOW
    );
    // 40% of 1,000 = 400; less 2% fee (20) and expenses (100) = 280.
    expect(snap.money.clinicPaise).toBe(40_000);
    expect(snap.money.expensesPaise).toBe(10_000);
    expect(snap.money.afterCostsPaise).toBe(40_000 - 2_000 - 10_000);
  });

  it("counts sessions, patients, ratings and what is coming up", () => {
    const snap = buildStatsSnapshot(
      inputs({
        appointments: [
          appt({ patient_rating: 5 }),
          appt({ patient_rating: 3 }),
          appt({ patient_rating: 1, patient_rating_excluded: true }),
          appt({ no_show: true }),
          appt({ status: "cancelled", payment_status: "paid", slot_time: "2026-12-02T10:00:00+05:30" }),
          // Later today and in three days: coming up.
          appt({ status: "confirmed", slot_time: "2026-12-10T17:00:00+05:30" }),
          appt({ status: "confirmed", slot_time: "2026-12-13T17:00:00+05:30" }),
          // Unpaid request: not coming up.
          appt({ status: "requested", payment_status: "pending", slot_time: "2026-12-11T17:00:00+05:30" }),
        ],
        patients: [
          { id: "a", created_at: "2026-12-01T05:00:00Z" },
          { id: "b", created_at: "2026-11-20T05:00:00Z" },
          { id: "c", created_at: "2026-10-20T05:00:00Z" },
        ],
      }),
      "30d",
      NOW
    );
    expect(snap.sessions.completed).toBe(4);
    expect(snap.sessions.completedByBucket.reduce((s, v) => s + v, 0)).toBe(4);
    expect(snap.sessions.noShowRate).toBe(25);
    expect(snap.sessions.cancellationRate).toBe(20);
    expect(snap.sessions.today).toBe(1);
    expect(snap.sessions.next7Days).toBe(2);
    expect(snap.patients.newCount).toBe(2);
    expect(snap.patients.previousNew).toBe(1);
    expect(snap.rating).toEqual({ average: 4, count: 2 });
  });

  it("has nothing to say about an empty clinic, and says so", () => {
    const snap = buildStatsSnapshot(inputs(), "7d", NOW);
    expect(snap.money.netPaise).toBe(0);
    expect(snap.money.change.percent).toBeNull();
    expect(snap.money.marginPercent).toBeNull();
    expect(snap.sessions.noShowRate).toBeNull();
    expect(snap.rating.average).toBeNull();
    expect(snap.buckets).toHaveLength(8);
  });
});

describe("chart helpers", () => {
  it("shortens rupees the Indian way", async () => {
    const { formatInrCompact } = await import("@/lib/statsOverview");
    expect(formatInrCompact(95_000)).toBe("₹950");
    expect(formatInrCompact(1_250_000)).toBe("₹12.5K");
    expect(formatInrCompact(42_000_000)).toBe("₹4.2L");
    expect(formatInrCompact(1_300_000_000)).toBe("₹1.3Cr");
    expect(formatInrCompact(-250_000)).toBe("-₹2.5K");
  });

  it("rounds a scale up to a clean figure", async () => {
    const { niceCeiling } = await import("@/lib/statsOverview");
    expect(niceCeiling(0)).toBe(0);
    expect(niceCeiling(7)).toBe(10);
    expect(niceCeiling(13)).toBe(20);
    expect(niceCeiling(230)).toBe(250);
    expect(niceCeiling(4_100)).toBe(5_000);
  });
});
