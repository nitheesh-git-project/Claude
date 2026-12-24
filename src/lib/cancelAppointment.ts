import { createRazorpayClient } from "@/lib/razorpayClient";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CANCELLATION_FULL_REFUND_HOURS } from "@/lib/pricing";
import { deleteMeetEventForAppointment } from "@/lib/googleCalendarSync";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { mirrorRelease, mirrorConsume } from "@/lib/sessionCreditMirror";
import {
  openRefundAttempt,
  succeedRefundAttempt,
  failRefundAttempt,
  refundRefusalForAdmin,
} from "@/lib/refundAttempt";
import { visitRefundsOnCancel } from "@/lib/homeVisitRefund";
import { refundSingleVisitPurchase } from "@/lib/homeVisitRefundServer";
import { countDeliveredSessions } from "@/lib/packageRefundServer";
import { decrementUsedCounter } from "@/lib/purchaseCounter";
import { describeRefundPosition } from "@/lib/refundState";
import {
  DEFAULT_UNASSIGNED_RESCUE_HOURS,
  normaliseRescueHours,
  unassignedRescueState,
} from "@/lib/sessionPatientActions";

type CancelResult =
  | { error: string; status: number; payoutSettled?: boolean }
  | {
      success: true;
      refunded: boolean;
      refundFailed?: boolean;
      /** What was owed back, so the patient can be told the figure. */
      refundPaise?: number | null;
      /** Razorpay's own reason, worded for an admin. Never sent to a patient. */
      refundFailureForAdmin?: string;
    };

/**
 * Cancels an upcoming appointment and, if it was paid, refunds the exact
 * amount charged via Razorpay (or gives a package-booked session back to
 * the patient's balance) - used by both the patient-facing and
 * admin-facing cancel routes so this logic only lives in one place.
 * Takes a service-role client since it writes fields (status, refund_*)
 * that have no client-side update policy.
 */
export async function cancelAppointmentAndRefund(
  admin: SupabaseClient,
  {
    appointmentId,
    cancelledBy,
    reason,
    overridePayoutSettled,
    nowMs,
  }: {
    /** The request's clock (debug-aware) for the no-physiotherapist rule. */
    nowMs?: number;
    appointmentId: string;
    cancelledBy: string;
    reason?: string | null;
    // Admin-only escape hatch (see /api/admin/cancel-appointment) for the
    // rare case where a session was marked completed, its cash payout was
    // settled, and then it was reopened by mistake - cancelling it can't
    // touch cash that's already left the building, so this doesn't attempt
    // to reconcile therapist_payout_*; it just lets the admin free the slot
    // and record the cancellation, on the understanding that recovering the
    // payout (if warranted) is a manual, out-of-band step.
    overridePayoutSettled?: boolean;
  }
): Promise<CancelResult> {
  const { data: appointment } = await admin
    .from("appointments")
    .select(
      "id, status, slot_time, therapist_id, payment_status, amount_paid_paise, travel_fee_paise, razorpay_payment_id, therapist_payout_paid_at, package_purchase_id, google_event_id, visit_mode, home_visit_purchase_id, payment_method, cash_collected_at, cash_collected_amount_paise, refund_status, refund_amount_paise"
    )
    .eq("id", appointmentId)
    .single();

  if (!appointment) {
    return { error: "Appointment not found", status: 404 };
  }
  if (appointment.status !== "requested" && appointment.status !== "confirmed") {
    return { error: "Only upcoming sessions can be cancelled.", status: 400 };
  }
  // Same reasoning as update-appointment's reassignment guard: refunding a
  // session whose payout to the therapist was already settled would leave
  // the books inconsistent with no automated way to reconcile it. Blocked
  // by default; the admin route can pass overridePayoutSettled after an
  // explicit confirmation, since only a human can decide whether the cash
  // payout needs manual recovery.
  if (appointment.therapist_payout_paid_at && !overridePayoutSettled) {
    return {
      error: "This session's payout has already been settled - please contact the clinic to cancel it.",
      status: 400,
      payoutSettled: true,
    };
  }

  // A directly-paid session has a razorpay_payment_id on the appointment
  // itself. A package-booked session has payment_status 'paid' too, but the
  // money moved on the *package purchase*, not this appointment - there's
  // nothing here for Razorpay to refund; instead the session gets given
  // back to the package's balance (unless it's a late cancellation, same
  // forfeit rule as money).
  const isDirectPayment = appointment.payment_status === "paid" && !!appointment.razorpay_payment_id;
  const isPackagePayment = appointment.payment_status === "paid" && !!appointment.package_purchase_id;

  // Home visits, both payment modes. A prepaid home visit is paid on the
  // *purchase* (like a package), never on the appointment itself, so it can
  // never be isDirectPayment. A cash-on-visit appointment is purchase-backed
  // too, and legitimately sits at payment_status 'unpaid' until the
  // therapist actually collects -- see bookHomeVisitSession's own comment.
  const isHomeVisit = appointment.visit_mode === "home_visit";
  const isHomeVisitPurchaseBacked = isHomeVisit && !!appointment.home_visit_purchase_id;
  const isPrepaidHomeVisit = isHomeVisit && appointment.payment_status === "paid";
  const isCashHomeVisit = isHomeVisit && appointment.payment_method === "cash";
  const cashAlreadyCollected = isCashHomeVisit && !!appointment.cash_collected_at;
  // A video session an admin marked paid by cash. No gateway payment, no
  // programme to give it back to: the money is in the clinic's hands, so it
  // is handed back the same way a visit's cash is. It used to be cancelled
  // with only a line of small print asking for that, and nothing recorded.
  const paidByHand =
    !isHomeVisit &&
    appointment.payment_status === "paid" &&
    appointment.payment_method === "cash" &&
    !appointment.razorpay_payment_id &&
    !appointment.package_purchase_id &&
    (appointment.amount_paid_paise ?? 0) > 0;

  // A visit bought on its own is refunded when it is cancelled in time, like a
  // video session (homeVisitRefund.ts); a visit from a pack goes back on the
  // pack. Read before anything is claimed: "we couldn't check" must not
  // cancel the visit and then guess at the money.
  let visitPurchaseToRefund: {
    id: string;
    status: string;
    razorpay_payment_id: string | null;
    razorpay_order_id: string | null;
  } | null = null;
  if (isHomeVisitPurchaseBacked && isPrepaidHomeVisit) {
    const purchaseId = appointment.home_visit_purchase_id as string;
    const [{ data: purchase, error: purchaseError }, delivered] = await Promise.all([
      admin
        .from("home_visit_package_purchases")
        .select(
          "id, status, visit_count, payment_mode, payment_status, amount_paid_paise, razorpay_payment_id, razorpay_order_id"
        )
        .eq("id", purchaseId)
        .maybeSingle(),
      countDeliveredSessions(admin, "home_visit_purchase_id", purchaseId),
    ]);
    if (purchaseError || !purchase || delivered === null) {
      return {
        error: "We couldn't check the payment for this visit just now, so nothing was cancelled. Please try again.",
        status: 503,
      };
    }
    if (visitRefundsOnCancel(purchase, delivered)) visitPurchaseToRefund = purchase;
  }

  // Both windows are admin-configurable now, and they are separate on
  // purpose: a therapist has to physically travel to a home visit, so the
  // business may reasonably want a longer notice period than a video call
  // needs. The online window used to be the fixed constant
  // CANCELLATION_FULL_REFUND_HOURS; that constant is still the fallback
  // here for a database whose settings row (or column) isn't there yet.
  //
  // Read as one isolated query per column set rather than folded into any
  // shared select, same migration-dependent-column rule the rest of this
  // codebase follows.
  let refundWindowHours = CANCELLATION_FULL_REFUND_HOURS;
  if (isHomeVisit) {
    const { data: hvSettings } = await admin
      .from("site_settings")
      .select("home_visit_cancellation_refund_hours")
      .maybeSingle();
    refundWindowHours =
      hvSettings?.home_visit_cancellation_refund_hours ??
      DEFAULT_ADMIN_SETTINGS.homeVisitCancellationRefundHours;
  } else {
    const { data: onlineSettings } = await admin
      .from("site_settings")
      .select("online_cancellation_refund_hours")
      .maybeSingle();
    refundWindowHours =
      onlineSettings?.online_cancellation_refund_hours ?? CANCELLATION_FULL_REFUND_HOURS;
  }

  // Missing slot_time shouldn't happen for a real, paid booking, but if it
  // ever does there's no way to judge lateness - don't penalize for a data
  // gap that isn't the patient's fault.
  const hoursUntilSlot = appointment.slot_time
    ? (new Date(appointment.slot_time).getTime() - Date.now()) / (1000 * 60 * 60)
    : null;
  // Home-visit purchase-backed appointments are late-checked regardless of
  // payment mode: the operational problem ("the therapist's slot is
  // essentially unfillable") is about the slot being claimed, not about
  // whether money has changed hands yet.
  // Owner's rule: nobody was put on it and it is inside the rescue window
  // (or its time has passed). The clinic missed its side, so the refund
  // window does not apply -- a full refund, or the session back on the
  // programme, whoever cancels it (sessionPatientActions.ts).
  let rescueHours = DEFAULT_UNASSIGNED_RESCUE_HOURS;
  if (!appointment.therapist_id) {
    const { data: rescueRow, error: rescueError } = await admin
      .from("site_settings")
      .select("unassigned_rescue_hours")
      .maybeSingle();
    if (!rescueError) {
      rescueHours = normaliseRescueHours((rescueRow as { unassigned_rescue_hours?: unknown } | null)?.unassigned_rescue_hours);
    }
  }
  const clinicMissedIt = unassignedRescueState(appointment, nowMs ?? Date.now(), rescueHours) !== "none";
  const isLateCancellation =
    !clinicMissedIt &&
    (isDirectPayment || isPackagePayment || isHomeVisitPurchaseBacked || paidByHand) &&
    hoursUntilSlot !== null &&
    hoursUntilSlot < refundWindowHours;

  const willRefund = isDirectPayment && !isLateCancellation;
  const willRestorePackageSession = isPackagePayment && !isLateCancellation;
  // Covers both payment modes: a prepaid visit gives its slot back to the
  // purchase balance (no money moves, same as a package session), and a
  // cash visit gives its slot back regardless of whether cash was ever
  // collected -- the counter tracks claimed visits, not paid ones.
  // A single visit that is being refunded is not also given back.
  const willRefundVisit = !!visitPurchaseToRefund && !isLateCancellation;
  const willRestoreHomeVisit = isHomeVisitPurchaseBacked && !isLateCancellation && !willRefundVisit;
  // Cash has no Razorpay payment to reverse. If it was already collected
  // and the cancellation isn't late, the business owes that cash back --
  // flagged for a human to actually hand over, via refund_status
  // 'manual_pending' surfaced on the admin Pay therapists screen. Without this a
  // cancelled cash booking with money already collected would silently
  // strand: no refund record, no reminder, no trace.
  const willRefundCashManually = (cashAlreadyCollected || paidByHand) && !isLateCancellation;

  // Atomically claim the cancellation - only succeeds if the appointment is
  // still in an upcoming state. Closes the race where two concurrent cancel
  // requests (double-click past the button's disabled guard, two open
  // tabs, or a patient and admin cancelling the same session around the
  // same time) could otherwise both pass the checks above and both trigger
  // a Razorpay refund for the same payment before either one writes
  // status: 'cancelled'.
  const { data: claimed, error: claimError } = await admin
    .from("appointments")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: cancelledBy,
      cancellation_reason: reason?.trim() ? reason.trim() : null,
    })
    .eq("id", appointmentId)
    .in("status", ["requested", "confirmed"])
    .select("id")
    .maybeSingle();

  if (claimError) {
    return { error: claimError.message, status: 500 };
  }
  if (!claimed) {
    return { error: "This session has already been cancelled.", status: 409 };
  }

  // Delete the Calendar event, if this session had one -- Google emails all
  // attendees the cancellation automatically. No-ops if the session was
  // only ever "requested" and never got a Meet event created.
  await deleteMeetEventForAppointment(admin, {
    appointmentId,
    googleEventId: appointment.google_event_id,
  });

  // Give the package session back. The appointment's own cancellation above
  // is claimed exactly once, so this restore runs exactly once per
  // cancellation -- and it is retried until it lands. It used to make one
  // compare-and-swap attempt and give up on losing a race against another
  // cancellation on the same package, so two cancellations at once returned
  // one credit and the counter disagreed with the ledger for good.
  if (willRestorePackageSession && appointment.package_purchase_id) {
    const restored = await decrementUsedCounter(
      admin,
      "patient_package_purchases",
      "sessions_used",
      appointment.package_purchase_id
    );
    if (!restored.ok) {
      console.error("Failed to restore package session for appointment", appointmentId, restored.error);
    }
    // Dual-write the same restore into the ledger, keyed on the appointment,
    // so a concurrent cancellation cannot make it release twice or skip it.
    await mirrorRelease(admin, {
      appointmentId,
      actorId: cancelledBy,
      actorRole: "system",
      reason: reason?.trim() || "Cancelled in time",
    });
  }

  // The home-visit twin of the package restore above, against its own
  // purchases table, with the same retry-until-it-lands restore.
  if (willRestoreHomeVisit && appointment.home_visit_purchase_id) {
    const restored = await decrementUsedCounter(
      admin,
      "home_visit_package_purchases",
      "visits_used",
      appointment.home_visit_purchase_id
    );
    if (!restored.ok) {
      console.error("Failed to restore home visit for appointment", appointmentId, restored.error);
    }
    await mirrorRelease(admin, {
      appointmentId,
      actorId: cancelledBy,
      actorRole: "system",
      reason: reason?.trim() || "Cancelled in time",
    });
  }

  // A late cancellation forfeits its session: the counter deliberately
  // stays where it is, which is why neither restore block above ran.
  //
  // In the ledger that has to be an explicit consume rather than nothing.
  // Leaving the reserve outstanding would keep the balance correct --
  // available is granted minus reserved minus consumed either way -- while
  // saying something false: that a cancelled session is still pending.
  // Consume is the honest word, and it is the same word a no-show gets,
  // which is the same rule.
  const forfeited =
    isLateCancellation &&
    (appointment.package_purchase_id || appointment.home_visit_purchase_id);
  if (forfeited) {
    await mirrorConsume(admin, {
      appointmentId,
      actorId: cancelledBy,
      actorRole: "system",
    });
  }

  // What Razorpay actually took, which is not what `amount_paid_paise`
  // holds. Travel is deliberately kept out of that column (see
  // bookHomeVisitSession) because it is a pass-through to the therapist
  // rather than revenue -- but `/api/razorpay/create-order` charges the
  // service line *plus* travel, so refunding the column alone leaves a
  // patient paying the travel on a visit nobody travelled to. The only
  // appointment this can be true of is a home visit paid on the appointment
  // itself, which is the hospital home-visit referral; every other home
  // visit is paid on its purchase and can never be `isDirectPayment`.
  const travelChargedPaise =
    isHomeVisit ? Math.max(0, appointment.travel_fee_paise ?? 0) : 0;
  // What is still the patient's to get back: the charge less whatever
  // earlier (partial) refunds already returned -- the same position the
  // admin drawer and refund-session-partial read (refundState.ts). This used
  // to be the whole charge, so a ₹1,999 session already refunded ₹200 and
  // ₹100 asked the gateway for ₹1,999 on cancellation: more than was left on
  // the payment, refused, and recorded as a failed refund (QA F-22). Had it
  // been accepted it would have returned ₹300 twice.
  const alreadyRefundedPaise = Math.max(0, appointment.refund_amount_paise ?? 0);
  const refundablePaise =
    appointment.amount_paid_paise === null || appointment.amount_paid_paise === undefined
      ? alreadyRefundedPaise > 0
        ? 0
        : null
      : describeRefundPosition(appointment, appointment.amount_paid_paise + travelChargedPaise)
          .refundablePaise;
  // Partial refunds already returned everything: nothing to send, and the
  // refund record stays exactly as those refunds left it.
  const nothingLeftToRefund = willRefund && refundablePaise !== null && refundablePaise <= 0;
  const sendsRefund = willRefund && !nothingLeftToRefund;

  let refundId: string | null = null;
  let refundFailed = false;
  let refundFailureForAdmin: string | undefined;

  if (sendsRefund) {
    // Recorded before the gateway is called, so a refund that went through
    // and could not be written back is a row somebody can find rather than a
    // console line -- see src/lib/refundAttempt.ts. Where the other three
    // refund writers refuse outright when the record cannot be written, this
    // one cannot: the cancellation is already committed and the slot is
    // legitimately freed either way. So the refund is *not attempted* and the
    // session is recorded as a failed refund, which is already a counted item
    // on Money's alert strip and a pinned item on the patient's own feed --
    // the one refund state nothing in the clinic's screens moves without a
    // person, which is exactly what this outcome needs.
    const attemptId = await openRefundAttempt(admin, {
      purpose: "appointment",
      subjectId: appointmentId,
      razorpayPaymentId: appointment.razorpay_payment_id!,
      amountPaise: refundablePaise ?? 0,
      reason: reason?.trim() || null,
      requestedBy: cancelledBy,
    });
    if (!attemptId) {
      refundFailed = true;
      refundFailureForAdmin =
        "The refund could not be recorded, so it was not sent to Razorpay. Refund it from this session.";
    } else {
      try {
        const razorpay = createRazorpayClient();
        const refund = await razorpay.payments.refund(appointment.razorpay_payment_id!, {
          amount: refundablePaise ?? undefined,
        });
        refundId = refund.id;
        await succeedRefundAttempt(admin, attemptId, refund.id);
      } catch (err) {
        // The cancellation itself is already committed (claimed above) - a
        // refund failure here doesn't roll that back, since the slot is
        // legitimately freed either way. It just needs manual follow-up.
        console.error("Refund failed for appointment", appointmentId, err);
        await failRefundAttempt(admin, attemptId, err);
        refundFailed = true;
        refundFailureForAdmin = refundRefusalForAdmin(err);
      }
    }
  }

  // The visit bought on its own. A refusal leaves the purchase active and the
  // visit used, so it cannot be booked again while the clinic is sending the
  // money back; the clinic finishes it from the purchase
  // (refund-home-visit-package), which also settles this session's record.
  let visitRefundPaise: number | null = null;
  let visitRefunded = false;
  if (willRefundVisit && visitPurchaseToRefund) {
    const outcome = await refundSingleVisitPurchase(admin, {
      purchase: visitPurchaseToRefund,
      appointmentId,
      requestedBy: cancelledBy,
      reason: reason?.trim() || null,
    });
    if (outcome.kind === "refunded") {
      visitRefunded = true;
      refundId = outcome.refundId;
      visitRefundPaise = outcome.amountPaise;
    } else if (outcome.kind === "failed") {
      refundFailed = true;
      refundFailureForAdmin = outcome.forAdmin;
      visitRefundPaise = outcome.amountPaise;
    }
  }

  // The isLateCancellation check above was broadened to cover any
  // home-visit purchase-backed appointment regardless of payment mode, so
  // it can be true for a cash visit that never collected anything -- that
  // case has no money to be "not eligible" for, so this final write only
  // records a forfeiture where money was actually on the line.
  const isLateWithMoneyAtStake =
    isLateCancellation && (isDirectPayment || isPackagePayment || isPrepaidHomeVisit || cashAlreadyCollected || paidByHand);

  // Stamped on every outcome that records one, including the two that are
  // not a payout -- a failure and a forfeiture are both decisions, and "when
  // did we decide this" is the question a money record gets asked months
  // later. Left null only where nothing is recorded at all.
  const decidedAt = new Date().toISOString();

  // Why this refund happened, in words a patient reads on their own
  // Payments screen and an admin reads in the session drawer months later.
  // Only the partial-refund route recorded one before, so the commonest
  // refund in the app -- a cancellation outside the window -- arrived with
  // that line blank. The cancellation's own reason is the honest answer
  // where there is one; where there is not, each outcome states the rule
  // that produced it rather than leaving the reader to work it out. These
  // are the same sentences the credit ledger already writes for the same
  // events (see the mirror calls above), so the two records agree.
  const givenReason = reason?.trim() || null;
  const refundReasonFor = (fallback: string) => givenReason ?? fallback;

  const { error: recordError } = await admin
    .from("appointments")
    .update(
      refundFailed
        ? {
            refund_status: "failed",
            refunded_at: decidedAt,
            refund_reason: refundReasonFor("Cancelled in time"),
          }
        : visitRefunded
        ? {
            refund_id: refundId,
            refund_status: "processed",
            refund_amount_paise: visitRefundPaise,
            refunded_at: decidedAt,
            refund_reason: refundReasonFor("Cancelled in time"),
          }
        : sendsRefund
        ? {
            refund_id: refundId,
            refund_status: "processed",
            // The running total: what earlier refunds returned plus this one.
            // A null figure is the whole charge, refunded with no amount named.
            refund_amount_paise:
              refundablePaise === null ? null : alreadyRefundedPaise + refundablePaise,
            refunded_at: decidedAt,
            refund_reason: refundReasonFor("Cancelled in time"),
          }
        : willRefundCashManually
        ? {
            refund_status: "manual_pending",
            refund_amount_paise: paidByHand
              ? appointment.amount_paid_paise ?? 0
              : appointment.cash_collected_amount_paise ?? 0,
            refunded_at: decidedAt,
            refund_reason: refundReasonFor(
              paidByHand
                ? "Cancelled in time - it was paid in cash, so there is no card payment to reverse"
                : "Cancelled in time - cash was collected at the visit, so there is no card payment to reverse"
            ),
          }
        : isLateWithMoneyAtStake
        ? {
            refund_status: "not_eligible",
            // What earlier refunds already returned (0 where there were none),
            // never reset: zeroing it erased money that really went back.
            refund_amount_paise: alreadyRefundedPaise,
            refunded_at: decidedAt,
            // Never the cancellation's own reason: this line is read as
            // "why this money moved", and no money moved. The rule that
            // withheld it is the answer, and it is the one a patient
            // disputes.
            refund_reason: `Cancelled within ${refundWindowHours} hours of the slot, so no refund was due`,
          }
        : {}
    )
    .eq("id", appointmentId);

  if (recordError) {
    console.error(
      "Cancelled but failed to record refund outcome for appointment",
      appointmentId,
      recordError
    );
  }

  if (refundFailed) {
    return {
      success: true,
      refunded: false,
      refundFailed: true,
      refundPaise: willRefundVisit ? visitRefundPaise : refundablePaise,
      refundFailureForAdmin,
    };
  }

  return {
    success: true,
    refunded: sendsRefund || visitRefunded,
    refundPaise: visitRefunded ? visitRefundPaise : sendsRefund ? refundablePaise : null,
  };
}
