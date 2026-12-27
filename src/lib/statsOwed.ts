// What the clinic still owes, and what it has paid out, for the stats page.
//
// Nothing here is a second sum. Therapists go through
// `computeTherapistPayoutSummary` (net of cash they are holding), hospitals
// through `hospitalSessionLine` and `hospitalBalance`: the three functions
// Admin -> Money -> Who to pay and the admin's Home read, so the stats page
// and the back office say the same amount. The widget used to add up a ledger
// of its own and disagreed with both.
//
// Dependency-free: the rows come in, amounts come out.

import { hospitalSessionLine, type HospitalSessionInput, type HospitalSessionLine } from "./hospitalEarnings";
import { hospitalBalance, type HospitalPaidLine } from "./hospitalPayouts";
import { computeTherapistPayoutSummary, sessionTherapistCutPaise, type PayoutSummaryInput } from "./therapistPayouts";

/** One session, with everything both payout readings look at. */
export type OwedSession = PayoutSummaryInput &
  Omit<HospitalSessionInput, "timezone" | "refund_status" | "refund_amount_paise"> & {
    refund_status: string | null;
    refund_amount_paise: number | null;
    therapist_id: string | null;
  };

export type OwedProfile = {
  id: string;
  role: string;
  revenue_share_percent: number | null;
  home_visit_revenue_share_percent: number | null;
  referred_by_hospital_id: string | null;
};

export type HospitalPaid = {
  batches: { hospital_id: string; amount_paise: number; created_at: string }[];
  lines: (HospitalPaidLine & { hospital_id: string })[];
};

/** Somebody the clinic owes, or has paid, and how much. */
export type OwedTo = { id: string; paise: number };
export type PaidOut = { id: string; paise: number; at: string };

/** The columns a payout is worked out from, as the admin page merges them:
 *  travel and cash belong to a home visit, the Indian list price to a
 *  delivered session. */
function forPayout(s: OwedSession): PayoutSummaryInput {
  const home = s.visit_mode === "home_visit";
  return {
    ...s,
    visit_mode: home ? "home_visit" : "online",
    travel_fee_paise: home ? s.travel_fee_paise : null,
    cash_collected_at: home ? s.cash_collected_at : null,
    cash_collected_amount_paise: home ? s.cash_collected_amount_paise : null,
    cash_remitted_at: home ? s.cash_remitted_at : null,
    home_list_price_paise: s.status === "completed" ? s.home_list_price_paise : null,
  };
}

function byTherapist(sessions: readonly OwedSession[]): Map<string, PayoutSummaryInput[]> {
  const out = new Map<string, PayoutSummaryInput[]>();
  for (const s of sessions) {
    if (!s.therapist_id) continue;
    const list = out.get(s.therapist_id);
    if (list) list.push(forPayout(s));
    else out.set(s.therapist_id, [forPayout(s)]);
  }
  return out;
}

/** What each therapist is owed now, all time, net of cash they hold. A
 *  therapist with no share set has no amount to work out and is left out. */
export function owedToTherapists(sessions: readonly OwedSession[], profiles: readonly OwedProfile[], nowMs: number): OwedTo[] {
  const theirs = byTherapist(sessions);
  const out: OwedTo[] = [];
  for (const p of profiles) {
    if (p.role !== "therapist" || p.revenue_share_percent === null || p.revenue_share_percent === undefined) continue;
    const list = theirs.get(p.id);
    if (!list) continue;
    const { netOwedPaise } = computeTherapistPayoutSummary(p.id, p.revenue_share_percent, list, nowMs, p.home_visit_revenue_share_percent ?? null);
    if (netOwedPaise > 0) out.push({ id: p.id, paise: netOwedPaise });
  }
  return out.sort((a, b) => b.paise - a.paise);
}

/** What each hospital is owed now for the patients it sent. */
export function owedToHospitals(sessions: readonly OwedSession[], profiles: readonly OwedProfile[], paid: HospitalPaid): OwedTo[] {
  const sentBy = new Map(profiles.filter((p) => p.referred_by_hospital_id).map((p) => [p.id, p.referred_by_hospital_id as string]));
  const shareOf = new Map(profiles.filter((p) => p.role === "hospital").map((p) => [p.id, p.revenue_share_percent ?? 0]));
  const lines = new Map<string, HospitalSessionLine[]>();
  for (const s of sessions) {
    const hospital = sentBy.get(s.patient_id);
    if (!hospital) continue;
    const line = hospitalSessionLine({ ...s, timezone: null }, hospital, shareOf.get(hospital) ?? 0);
    if (line) lines.set(hospital, [...(lines.get(hospital) ?? []), line]);
  }
  const out: OwedTo[] = [];
  for (const id of shareOf.keys()) {
    const { toPayPaise } = hospitalBalance(lines.get(id) ?? [], paid.lines.filter((l) => l.hospital_id === id));
    if (toPayPaise > 0) out.push({ id, paise: toPayPaise });
  }
  return out.sort((a, b) => b.paise - a.paise);
}

/** Each session's share that has been paid to its therapist, and when. */
export function paidToTherapists(sessions: readonly OwedSession[], profiles: readonly OwedProfile[]): PaidOut[] {
  const rates = new Map(profiles.filter((p) => p.role === "therapist").map((p) => [p.id, p]));
  const out: PaidOut[] = [];
  for (const s of sessions) {
    if (!s.therapist_id || !s.therapist_payout_paid_at) continue;
    const p = rates.get(s.therapist_id);
    out.push({
      id: s.therapist_id,
      paise: sessionTherapistCutPaise(forPayout(s), p?.revenue_share_percent ?? 0, p?.home_visit_revenue_share_percent ?? null),
      at: s.therapist_payout_paid_at,
    });
  }
  return out;
}

export function paidToHospitals(paid: HospitalPaid): PaidOut[] {
  return paid.batches.map((b) => ({ id: b.hospital_id, paise: b.amount_paise, at: b.created_at }));
}

export function totalPaise(list: readonly { paise: number }[]): number {
  return list.reduce((s, x) => s + x.paise, 0);
}
