import type { SupabaseClient } from "@supabase/supabase-js";
import { createRazorpayClient } from "@/lib/razorpayClient";
import { mirrorVoid } from "@/lib/sessionCreditMirror";
import {
  openRefundAttempt,
  succeedRefundAttempt,
  failRefundAttempt,
  refundRefusalForAdmin,
} from "@/lib/refundAttempt";

export type SingleVisitRefund =
  | { kind: "refunded"; refundId: string; amountPaise: number }
  /** Nothing went back. The purchase is as it was, so the clinic can refund
   *  it from its own screen. */
  | { kind: "failed"; amountPaise: number | null; forAdmin: string }
  /** Somebody else's refund of this purchase got there first. */
  | { kind: "already" };

/**
 * Refunds the whole of a one-visit purchase whose visit has just been
 * cancelled in time (`visitRefundsOnCancel`). The automatic twin of
 * /api/admin/refund-home-visit-package, in the same order: claim the
 * purchase, record the attempt, call the gateway, put the claim back if it
 * refuses.
 *
 * It never throws and never undoes the cancellation: by now that is
 * committed and the slot is free, so every failure is a refund for a person
 * to finish.
 */
export async function refundSingleVisitPurchase(
  admin: SupabaseClient,
  {
    purchase,
    appointmentId,
    requestedBy,
    reason,
  }: {
    purchase: {
      id: string;
      status: string;
      razorpay_payment_id: string | null;
      razorpay_order_id: string | null;
    };
    appointmentId: string;
    requestedBy: string;
    reason: string | null;
  }
): Promise<SingleVisitRefund> {
  if (!purchase.razorpay_payment_id || !purchase.razorpay_order_id) {
    return {
      kind: "failed",
      amountPaise: null,
      forAdmin: "This visit has no Razorpay payment recorded against it, so nothing was sent. Check the payment in Razorpay.",
    };
  }

  // What was really charged. The purchase keeps travel out of
  // `amount_paid_paise` and does not record whether the price absorbed it, so
  // only the order knows the total.
  let amountPaise: number;
  let razorpay: ReturnType<typeof createRazorpayClient>;
  try {
    razorpay = createRazorpayClient();
    const order = await razorpay.orders.fetch(purchase.razorpay_order_id);
    amountPaise = Number(order.amount);
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error("The order has no amount");
  } catch (err) {
    console.error("Could not read the order to refund home visit purchase", purchase.id, err);
    return {
      kind: "failed",
      amountPaise: null,
      forAdmin: "We could not check the original payment with Razorpay, so nothing was sent. Open the session and send the refund again.",
    };
  }

  const { data: claimed, error: claimError } = await admin
    .from("home_visit_package_purchases")
    .update({ status: "refunded", refunded_at: new Date().toISOString(), refund_amount_paise: amountPaise })
    .eq("id", purchase.id)
    .eq("status", purchase.status)
    .select("id")
    .maybeSingle();
  if (claimError) {
    console.error("Could not claim home visit purchase for its refund", purchase.id, claimError);
    return {
      kind: "failed",
      amountPaise,
      forAdmin: "The refund could not be recorded, so it was not sent to Razorpay. Open the session and send the refund again.",
    };
  }
  if (!claimed) {
    const { data: now } = await admin
      .from("home_visit_package_purchases")
      .select("status")
      .eq("id", purchase.id)
      .maybeSingle();
    if (now?.status === "refunded") return { kind: "already" };
    return {
      kind: "failed",
      amountPaise,
      forAdmin: "The visit's purchase changed at the same moment, so nothing was sent. Open the session and send the refund again.",
    };
  }

  const releaseClaim = async () => {
    const { error } = await admin
      .from("home_visit_package_purchases")
      .update({ status: purchase.status, refund_amount_paise: null, refunded_at: null })
      .eq("id", purchase.id)
      .eq("status", "refunded")
      .is("refund_id", null);
    if (error) console.error("Could not put a home visit purchase back after a refused refund", purchase.id, error);
  };

  const attemptId = await openRefundAttempt(admin, {
    purpose: "home_visit_purchase",
    subjectId: purchase.id,
    razorpayPaymentId: purchase.razorpay_payment_id,
    amountPaise,
    reason,
    requestedBy,
  });
  if (!attemptId) {
    await releaseClaim();
    return {
      kind: "failed",
      amountPaise,
      forAdmin: "The refund could not be recorded, so it was not sent to Razorpay. Open the session and send the refund again.",
    };
  }

  let refundId: string;
  try {
    const refund = await razorpay.payments.refund(purchase.razorpay_payment_id, { amount: amountPaise });
    refundId = refund.id;
  } catch (err) {
    console.error("Refund failed for home visit purchase", purchase.id, err);
    await failRefundAttempt(admin, attemptId, err);
    await releaseClaim();
    return { kind: "failed", amountPaise, forAdmin: refundRefusalForAdmin(err) };
  }

  // The money has moved. Nothing below may turn that into a failure; a write
  // that misses is what System Health -> Refunds reports.
  await succeedRefundAttempt(admin, attemptId, refundId);
  const { error: recordError } = await admin
    .from("home_visit_package_purchases")
    .update({ refund_id: refundId })
    .eq("id", purchase.id);
  if (recordError) console.error("Refunded but could not record it on home visit purchase", purchase.id, recordError);
  const { error: eventError } = await admin.from("home_visit_purchase_events").insert({
    purchase_id: purchase.id,
    event_type: "refunded",
    actor_id: requestedBy,
    appointment_id: appointmentId,
    detail: { refundId, refundAmountPaise: amountPaise, refundableCount: 1, reason, onCancellation: true },
  });
  if (eventError) console.error("Failed to log refunded event for home visit purchase", purchase.id, eventError);
  await mirrorVoid(admin, {
    homeVisitPurchaseId: purchase.id,
    kind: "refund",
    actorId: requestedBy,
    reason: reason ?? "Cancelled in time",
  });
  return { kind: "refunded", refundId, amountPaise };
}
