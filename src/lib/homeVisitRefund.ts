// Whether cancelling a home visit in time sends the money back by itself.
//
// Owner's rule: a visit somebody bought on its own is refunded like a video
// session is. A pack of several visits keeps the visit on the purchase to
// book again, the same as a session from an online programme, and stopping a
// pack early stays the clinic's pro-rata refund (refund-home-visit-package).
//
// One reading, used by the route that moves the money and by both Cancel
// dialogs, so what a person is told and what happens cannot disagree.
// Dependency-free.

export type VisitPurchaseForRefund = {
  visit_count: number | null;
  payment_mode: string | null;
  payment_status: string | null;
  amount_paid_paise: number | null;
  status: string | null;
};

export function visitRefundsOnCancel(
  purchase: VisitPurchaseForRefund | null | undefined,
  /** Visits on this purchase already delivered. One that was delivered and
   *  then given back as goodwill has been earned, so it is not refunded. */
  deliveredCount: number
): boolean {
  if (!purchase) return false;
  return (
    purchase.visit_count === 1 &&
    purchase.payment_mode === "prepaid" &&
    purchase.payment_status === "paid" &&
    (purchase.amount_paid_paise ?? 0) > 0 &&
    purchase.status !== "refunded" &&
    purchase.status !== "cancelled" &&
    deliveredCount === 0
  );
}
