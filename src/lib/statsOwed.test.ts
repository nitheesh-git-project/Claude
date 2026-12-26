import { describe, expect, it } from "vitest";
import { computeTherapistPayoutSummary } from "./therapistPayouts";
import { owedToHospitals, owedToTherapists, paidToHospitals, paidToTherapists, totalPaise, type HospitalPaid, type OwedProfile, type OwedSession } from "./statsOwed";

const NOW = Date.parse("2026-12-10T09:16:00Z");

const profile = (over: Partial<OwedProfile> & { id: string; role: string }): OwedProfile => ({
  revenue_share_percent: null,
  home_visit_revenue_share_percent: null,
  referred_by_hospital_id: null,
  ...over,
});
const people = [
  profile({ id: "t1", role: "therapist", revenue_share_percent: 50 }),
  profile({ id: "t2", role: "therapist" }),
  profile({ id: "h1", role: "hospital", revenue_share_percent: 10 }),
  profile({ id: "p1", role: "patient", referred_by_hospital_id: "h1" }),
  profile({ id: "p2", role: "patient" }),
];
const session = (over: Partial<OwedSession> = {}): OwedSession =>
  ({
    id: "a1",
    patient_id: "p2",
    therapist_id: "t1",
    status: "completed",
    payment_status: "paid",
    payment_terms: null,
    slot_time: "2026-12-01T10:00:00Z",
    visit_mode: "online",
    amount_paid_paise: 100000,
    amount_due_paise: null,
    refund_status: null,
    refund_amount_paise: null,
    therapist_payout_paid_at: null,
    therapist_payout_amount_paise: null,
    therapist_share_percent_at_completion: 50,
    hospital_share_percent_at_completion: null,
    hospital_id_at_completion: null,
    discount_source: null,
    discount_paise: null,
    list_price_paise: null,
    home_list_price_paise: null,
    travel_fee_paise: null,
    cash_collected_at: null,
    cash_collected_amount_paise: null,
    cash_remitted_at: null,
    ...over,
  }) as OwedSession;
const nothingPaid: HospitalPaid = { batches: [], lines: [] };

describe("what the clinic owes therapists", () => {
  it("is the admin's own sum, therapist by therapist", () => {
    const rows = [session(), session({ id: "a2", amount_paid_paise: 200000 })];
    const admin = computeTherapistPayoutSummary("t1", 50, rows, NOW, null);
    expect(owedToTherapists(rows, people, NOW)).toEqual([{ id: "t1", paise: admin.netOwedPaise }]);
    expect(admin.netOwedPaise).toBe(150000);
  });

  it("takes off the cash a therapist is holding, and never goes below nothing", () => {
    const visit = session({ id: "v1", visit_mode: "home_visit", cash_collected_at: "2026-12-01T11:00:00Z", cash_collected_amount_paise: 30000 });
    expect(owedToTherapists([visit], people, NOW)).toEqual([{ id: "t1", paise: 20000 }]);
    expect(owedToTherapists([{ ...visit, cash_collected_amount_paise: 100000 }], people, NOW)).toEqual([]);
    // Cash on a video session is not a thing: it is ignored, as the admin page ignores it.
    expect(owedToTherapists([{ ...visit, visit_mode: "online" }], people, NOW)).toEqual([{ id: "t1", paise: 50000 }]);
  });

  it("leaves out what is paid already, and a therapist with no share set", () => {
    const paid = session({ therapist_payout_paid_at: "2026-12-02T10:00:00Z", therapist_payout_amount_paise: 50000 });
    expect(owedToTherapists([paid, session({ id: "a3", therapist_id: "t2" })], people, NOW)).toEqual([]);
    expect(paidToTherapists([paid], people)).toEqual([{ id: "t1", paise: 50000, at: "2026-12-02T10:00:00Z" }]);
  });
});

describe("what the clinic owes hospitals", () => {
  const sent = session({ patient_id: "p1", hospital_id_at_completion: "h1", hospital_share_percent_at_completion: 10 });

  it("is their share of the patients they sent, less what is paid", () => {
    expect(owedToHospitals([sent, session({ id: "a2" })], people, nothingPaid)).toEqual([{ id: "h1", paise: 10000 }]);
    const paid: HospitalPaid = { batches: [{ hospital_id: "h1", amount_paise: 10000, created_at: "2026-12-05T10:00:00Z" }], lines: [{ hospital_id: "h1", appointment_id: "a1", amount_paise: 10000 }] };
    expect(owedToHospitals([sent], people, paid)).toEqual([]);
    expect(paidToHospitals(paid)).toEqual([{ id: "h1", paise: 10000, at: "2026-12-05T10:00:00Z" }]);
  });

  it("adds up", () => {
    expect(totalPaise([{ paise: 10 }, { paise: 5 }])).toBe(15);
    expect(totalPaise([])).toBe(0);
  });
});
