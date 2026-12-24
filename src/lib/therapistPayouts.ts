// What a therapist is owed, and what one delivered session pays them -- the
// one implementation. Money -> Pay therapists, the therapist's admin profile, the
// therapist's own Earnings and Overview, the payout request route and the
// settle route all read it, so the figure a therapist is shown, the figure
// they can request and the figure the Pay button transfers cannot disagree.
// Dependency-free, so the arithmetic is unit-tested without rendering.
//
// (This header used to say the therapist profile kept "its own inline,
// already-verified version of this same math". It did, and it was wrong: no
// home-visit branch, no travel. The therapist's own Earnings screen kept a
// second copy with a different fallback for a session carrying no amount,
// and quoted a pending payout the Pay button would never transfer -- QA F-21.)

import { sessionAmountPaise } from "@/lib/sessionAmount";
import { shareBasePaise, type ShareBaseFacts } from "@/lib/shareBase";
import { refundedPaiseOf } from "@/lib/refundState";

export type PayoutAppointment = {
  id: string;
  status: string;
  payment_status: string;
  amount_paid_paise: number | null;
  // Pay later, optional for the usual migration-tolerance reason.
  payment_terms?: string | null;
  amount_due_paise?: number | null;
  therapist_id: string | null;
  patient_id: string;
  category_id: string | null;
  slot_time: string | null;
  paid_at: string | null;
  therapist_payout_paid_at: string | null;
  therapist_payout_amount_paise: number | null;
  therapist_payout_method: string | null;
  therapist_payout_note: string | null;
  patient_rating: number | null;
  patient_feedback: string | null;
  therapist_rating: number | null;
  therapist_feedback: string | null;
  // Home-visit fields, all optional so every existing online-only caller of
  // this type is unaffected. When visit_mode is 'home_visit', travel_fee is
  // owed to the therapist in full on top of their share (see
  // homeVisitPricing.ts), and cash_collected_*/cash_remitted_at are what the
  // net-off below reads to find money the therapist is already holding.
  visit_mode?: string | null;
  travel_fee_paise?: number | null;
  cash_collected_at?: string | null;
  cash_collected_amount_paise?: number | null;
  cash_remitted_at?: string | null;
  // The rate frozen at completion -- see PayoutCutInput.
  therapist_share_percent_at_completion?: number | null;
};

/**
 * What `sessionTherapistCutPaise` reads off a session -- narrower than
 * `PayoutAppointment` so a screen that loads less than the Payouts tab (the
 * therapist's own dashboard) still goes through the one implementation
 * rather than growing its own.
 */
export type PayoutCutInput = ShareBaseFacts & {
  /** The therapist's rate frozen at completion (`complete-session`), already
   *  resolved for a home visit. Migration-dependent and optional: absent or
   *  null, the live rate applies, as it did for every row before the freeze. */
  therapist_share_percent_at_completion?: number | null;
  amount_paid_paise: number | null;
  amount_due_paise?: number | null;
  therapist_payout_paid_at: string | null;
  therapist_payout_amount_paise?: number | null;
  visit_mode?: string | null;
  travel_fee_paise?: number | null;
};

/** What `computeTherapistPayoutSummary` reads off a session. */
export type PayoutSummaryInput = PayoutCutInput & {
  status: string;
  payment_status: string;
  payment_terms?: string | null;
  slot_time: string | null;
  cash_collected_at?: string | null;
  cash_collected_amount_paise?: number | null;
  cash_remitted_at?: string | null;
  /** What went back to the patient comes off the revenue, never off the
   *  therapist's share: the work was done. */
  refund_status?: string | null;
  refund_amount_paise?: number | null;
};

export type TherapistPayoutSummary = {
  therapistId: string;
  sharePercent: number | null;
  completedCount: number;
  upcomingCount: number;
  revenuePaise: number;
  cutPaise: number;
  paidOutPaise: number;
  owedPaise: number;
  profitPaise: number;
  // Cash currently sitting with the therapist, uncollected by the business
  // (any un-remitted collection, regardless of that visit's own settlement
  // state) -- see therapistCashLedger.ts.
  cashHeldPaise: number;
  // What settling right now would actually transfer: owedPaise net of
  // cashHeldPaise, floored at zero. This is the number the Pay button
  // should show; owedPaise alone overstates it by whatever the therapist
  // is already holding.
  netOwedPaise: number;
};

// One row's worth of numbers for the Payouts table. `sharePercent === null`
// means the therapist's revenue share isn't set yet -- cutPaise/owedPaise/
// profitPaise are meaningless in that case (0, not "nothing owed") and the
// UI must check sharePercent itself before trusting them, same guard the
// existing therapist detail page already uses.
//
// homeVisitSharePercent is profiles.home_visit_revenue_share_percent,
// nullable -- when unset, a home-visit session falls back to `sharePercent`
// (the same "no separate rate configured" rule the column itself documents).
/**
 * What one delivered session pays its therapist.
 *
 * Exported because two screens outside this module were computing it inline,
 * and both had the same two holes -- `amount_paid_paise * revenue_share_percent`
 * with **no home-visit branch and no travel fee**, so a therapist who does
 * visits was quoted a figure that disagreed with Money -> Pay therapists and with
 * what the Pay button transfers. It is the therapist's *own* profile bug
 * (fixed before this audit) surviving on a second screen, which is exactly
 * what happens to arithmetic that lives in more than one place.
 *
 * A **settled** session reads back the figure that was actually transferred
 * rather than recomputing it: the rates can be renegotiated after a payout,
 * and recomputing would silently rewrite what somebody was already paid.
 */
export function sessionTherapistCutPaise(
  a: PayoutCutInput,
  sharePercent: number,
  homeVisitSharePercent: number | null
): number {
  const isHomeVisit = a.visit_mode === "home_visit";
  // The rate frozen onto the session when it was delivered, where there is
  // one; the therapist's live rate only for rows that predate the freeze.
  // Renegotiating a rate must not rewrite what a session already earned --
  // the same rule `moneyLineFor` and `session_settlements` already follow,
  // so Money's split, the settlement record, every payout screen and the
  // Pay button now read one rate. The frozen figure was resolved at
  // completion by `readSettlementRates` with the home-visit rule already
  // applied, so it is not re-resolved against the live home-visit rate.
  // `!= null` rather than truthiness: a frozen 0% is a real rate.
  const frozen = a.therapist_share_percent_at_completion;
  const effectiveShare =
    frozen !== null && frozen !== undefined
      ? frozen
      : isHomeVisit
        ? homeVisitSharePercent ?? sharePercent
        : sharePercent;
  // The rupee list price's part of the fee: a session sold abroad pays the
  // share on the Indian price, never on the country markup (shareBase.ts).
  const feePaise = shareBasePaise(sessionAmountPaise(a, 0), a);
  // Travel is a pass-through reimbursement paid to the therapist in full and
  // never revenue, so it is added on top of the share rather than inside it.
  const travelPaise = isHomeVisit ? Math.max(0, a.travel_fee_paise ?? 0) : 0;
  const computed = Math.round((feePaise * effectiveShare) / 100) + travelPaise;
  return a.therapist_payout_paid_at
    ? a.therapist_payout_amount_paise ?? computed
    : computed;
}

/**
 * Whether a session's therapist share is earned: delivered, and either paid
 * or on pay-later terms (earned at completion -- see moneyLineFor). The one
 * predicate the summary, the request route and the settle route all use, so
 * a therapist can never request an amount the admin cannot then settle.
 */
export function isTherapistShareEarned(
  a: Pick<PayoutAppointment, "status" | "payment_status" | "payment_terms">
): boolean {
  return a.status === "completed" && (a.payment_status === "paid" || a.payment_terms === "pay_later");
}

export function computeTherapistPayoutSummary(
  therapistId: string,
  sharePercent: number | null,
  therapistAppointments: PayoutSummaryInput[],
  nowMs: number,
  homeVisitSharePercent: number | null = null
): TherapistPayoutSummary {
  const completed = therapistAppointments.filter((a) => a.status === "completed");
  const upcoming = therapistAppointments.filter(
    (a) => a.status === "confirmed" && a.slot_time && new Date(a.slot_time).getTime() >= nowMs
  );

  // Revenue counts every paid session regardless of completion (money
  // already collected from the patient), matching "Revenue (range)" on the
  // Metrics tab. Cut/payout only ever apply to completed sessions -- same
  // "the work has to actually be delivered before it's earned" rule the
  // existing settle-therapist-payout route already enforces server-side.
  //
  // Deliberately does NOT add travel_fee_paise here: it is a reimbursement
  // passed straight through to the therapist, never the business's money
  // (see the column's own comment in schema.sql) -- so it belongs in cut/
  // owed but not in revenue. That has a side effect worth naming: profit
  // for a home visit is revenue minus (share + travel), so it comes out
  // correctly lower by exactly the travel amount without any special case
  // for profitPaise below.
  // Pay later: a delivered session counts even though the patient has not paid
  // yet. The clinic recognises that revenue at completion (see moneyLineFor)
  // and the therapist's share is earned with it, so both halves move together
  // and profitPaise below stays the truth rather than showing a loss in the
  // month the work was done and a windfall in the month it was collected.
  const earned = (a: PayoutSummaryInput) =>
    a.payment_status === "paid" || a.payment_terms === "pay_later";
  // (isTherapistShareEarned is this plus `status === "completed"`.)

  const paidAppointments = therapistAppointments.filter(earned);
  // Fallback stays 0, exactly as it was -- see sessionAmount.ts. Raising it to
  // the standard fee here would start paying a share on already-paid sessions
  // that carry no amount, which contribute nothing today.
  // Less what went back to the patient, as the Money screens count it.
  const revenuePaise = paidAppointments.reduce((sum, a) => {
    const paid = sessionAmountPaise(a, 0);
    return sum + paid - Math.min(paid, refundedPaiseOf(a));
  }, 0);

  const completedPaid = completed.filter(earned);
  let cutPaise = 0;
  let paidOutPaise = 0;
  if (sharePercent !== null) {
    for (const a of completedPaid) {
      const thisCutPaise = sessionTherapistCutPaise(a, sharePercent, homeVisitSharePercent);
      cutPaise += thisCutPaise;
      if (a.therapist_payout_paid_at) paidOutPaise += thisCutPaise;
    }
  }
  const owedPaise = cutPaise - paidOutPaise;
  const profitPaise = revenuePaise - cutPaise;

  // Cash held is a live figure, not scoped to completed/settled sessions --
  // a therapist can be holding cash for a visit that hasn't even happened
  // yet (collected in advance) or one still working through the pipeline,
  // and that money reduces what the business owes them right now regardless
  // of where any single visit's own status sits.
  const cashHeldPaise = therapistAppointments
    .filter((a) => a.cash_collected_at && !a.cash_remitted_at)
    .reduce((sum, a) => sum + (a.cash_collected_amount_paise ?? 0), 0);
  const netOwedPaise = Math.max(0, owedPaise - cashHeldPaise);

  return {
    therapistId,
    sharePercent,
    completedCount: completed.length,
    upcomingCount: upcoming.length,
    revenuePaise,
    cutPaise,
    paidOutPaise,
    owedPaise,
    profitPaise,
    cashHeldPaise,
    netOwedPaise,
  };
}
