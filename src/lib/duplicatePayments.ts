// A second payment for something already paid for.
//
// `record_payment_capture` is keyed on the order: one `payments` row per
// order, and a capture for an order that is already captured answers "already
// captured" and changes nothing. That is exactly right for a retried webhook
// and for the browser callback arriving after the webhook -- and exactly
// wrong for a *different* payment landing on the same order (two tabs, a
// sheet that stayed open, an order the patient paid twice before the first
// capture settled). The gateway has taken the money twice; the app records
// the first and answers the second "already captured". Nothing in the app
// then knows the second payment exists except the raw webhook event.
//
// QA Payment E6 asks for it to be "detected and surfaced for refund, not
// silently kept". The evidence is already stored -- every webhook is kept in
// `payment_webhook_events` and never deleted -- so this works it out from
// there rather than adding a second ledger: a captured payment the gateway
// told us about whose id has no `payments` row is a payment nothing recorded.
//
// Dependency-free so the rule is unit-tested (duplicatePayments.test.ts).

export type CaptureEventRow = {
  paymentId: string | null;
  orderId: string | null;
  /** The gateway's own figure, in paise, when the event carried one. */
  amountPaise: number | null;
  receivedAt: string;
};

export type RefundMirrorRow = {
  paymentId: string;
  amountPaise: number;
  status: string;
};

export type DuplicatePayment = {
  razorpayPaymentId: string;
  razorpayOrderId: string | null;
  amountPaise: number | null;
  receivedAt: string;
};

/**
 * The captured payments the gateway reported that the app never recorded,
 * newest first, that nobody has refunded yet.
 *
 * - A payment with a `payments` row is recorded: not a finding.
 * - A payment refunded in full on the gateway (a processed refund covering
 *   what it took) is resolved: the finding clears itself once somebody has
 *   done what it asked.
 * - An amount the event did not carry cannot be compared with a refund, so a
 *   refund of any size does not clear it -- a person looks.
 * - One payment reported by several events is one finding.
 */
export function findSurplusCaptures(
  events: CaptureEventRow[],
  recordedPaymentIds: ReadonlySet<string>,
  refunds: RefundMirrorRow[]
): DuplicatePayment[] {
  const refundedByPayment = new Map<string, number>();
  for (const r of refunds) {
    if (r.status !== "processed") continue;
    refundedByPayment.set(r.paymentId, (refundedByPayment.get(r.paymentId) ?? 0) + r.amountPaise);
  }

  const seen = new Set<string>();
  const out: DuplicatePayment[] = [];
  const newestFirst = [...events].sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
  for (const ev of newestFirst) {
    const id = ev.paymentId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (recordedPaymentIds.has(id)) continue;
    const refunded = refundedByPayment.get(id) ?? 0;
    if (ev.amountPaise !== null && ev.amountPaise > 0 && refunded >= ev.amountPaise) continue;
    out.push({
      razorpayPaymentId: id,
      razorpayOrderId: ev.orderId,
      amountPaise: ev.amountPaise,
      receivedAt: ev.receivedAt,
    });
  }
  return out;
}
