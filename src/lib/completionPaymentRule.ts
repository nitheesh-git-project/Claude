// Whether a therapist may close a session as far as its payment goes.
//
// Completing a session with `payment_status = 'paid'` is what makes a
// therapist's share payable, so a therapist's own Done needs one of four
// things behind it (an admin correcting the record needs none):
//
//   - the session is paid;
//   - it is drawn from a programme the patient already paid for (package
//     credits, or a prepaid home-visit programme);
//   - cash was recorded at the door;
//   - it is on pay-later terms.
//
// A cash home visit is the exception to the second line. It is booked on a
// home-visit purchase row too, but that row is `unpaid` by design -- the
// money is the cash at the door, not a programme. Counting the purchase as
// "a programme behind it" let a therapist close such a visit, and so book
// their share of it, without ever recording that cash was collected.

export type CompletionPaymentFacts = {
  payment_status?: string | null;
  payment_method?: string | null;
  payment_terms?: string | null;
  cash_collected_at?: string | null;
  package_purchase_id?: string | null;
  home_visit_purchase_id?: string | null;
};

/** A visit the patient pays for in cash at the door. */
export function isCashAtTheDoor(a: Pick<CompletionPaymentFacts, "payment_method" | "home_visit_purchase_id">): boolean {
  return a.payment_method === "cash" && !!a.home_visit_purchase_id;
}

export function paymentAllowsTherapistCompletion(a: CompletionPaymentFacts): boolean {
  if (a.payment_status === "paid") return true;
  if (a.cash_collected_at) return true;
  if (a.payment_terms === "pay_later") return true;
  if (a.package_purchase_id) return true;
  // A home-visit purchase is a programme the patient paid for, unless this
  // visit is the cash one: its purchase is unpaid and the door is the payment.
  return !!a.home_visit_purchase_id && !isCashAtTheDoor(a);
}
