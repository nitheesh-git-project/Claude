import { NextRequest, NextResponse } from "next/server";
import { decideGoodwillOnPayLater } from "@/lib/payLaterDue";
import { formatRupees } from "@/lib/formatMoney";
import { releasePromoCode } from "@/lib/promoCodesServer";
import {
  applyGoodwillDiscount,
  decideGoodwillOnPrepaid,
  describeDiscount,
  GOODWILL_REASON_MAX_LENGTH,
  type DiscountSource,
} from "@/lib/discounts";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, numberFromRequest, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";

const MIN_REASON_LENGTH = 10;

// Taking an amount off one booking, for one patient, because a person
// decided to.
//
// This is not a campaign and is deliberately not built like one: a session
// dropped out, a therapist ran late, a patient is in genuine hardship. The
// alternative to having this lane is doing it by hand outside the system,
// where nobody can see it and the books never learn it happened.
//
// `money` scope, not `sessions`. The capability decides the section, not
// where the button sits -- this changes what somebody is charged, which is
// the money question however clinical the reason for it.
//
// Three rules it shares with every other override lane in this app:
//
// 1. **A mandatory reason**, ten characters, enforced by the route and by a
//    CHECK on the column. Discretion nobody can explain a month later is
//    indistinguishable from a mistake.
// 2. **Only before payment.** A discount on something already paid for is a
//    refund, and refunds have their own route, their own Razorpay call and
//    their own audit. Quietly rewriting the price of a settled booking
//    would leave `amount_paid_paise` disagreeing with the money that moved.
// 3. **Never below the floor.** The maths lives in `discounts.ts` with the
//    offer's, so an admin cannot reach zero here by a route the standing
//    offer is guarded against.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    amountPaise?: number;
    reason?: string;
  }>(request);
  if (parseError) return parseError;

  // Text where text is read: a number reached `.trim()` and answered 500.
  if (firstNonTextField(body, ["appointmentId", "reason"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const appointmentId = body.appointmentId?.trim();
  const reason = (body.reason ?? "").trim();
  // A number or its text, nothing else: Number(true) is 1, so `true` took
  // one paisa off the booking.
  const asked = numberFromRequest(body.amountPaise);
  const amountPaise = asked === null ? Number.NaN : Math.floor(asked);

  if (!appointmentId) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  // A malformed id made the read fail, which was then answered "that
  // session no longer exists".
  if (!isUuid(appointmentId)) {
    return NextResponse.json({ error: "That appointmentId isn't a valid id." }, { status: 400 });
  }
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return NextResponse.json(
      { error: "Enter how much to take off, in rupees." },
      { status: 400 }
    );
  }
  if (reason.length < MIN_REASON_LENGTH) {
    return NextResponse.json(
      {
        error: `Say why, in at least ${MIN_REASON_LENGTH} characters. A discount nobody can explain later is indistinguishable from a mistake.`,
      },
      { status: 400 }
    );
  }

  if (reason.length > GOODWILL_REASON_MAX_LENGTH) {
    return NextResponse.json(
      { error: `Keep the reason to ${GOODWILL_REASON_MAX_LENGTH} characters or fewer.` },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: appointment, error: readError } = await admin
    .from("appointments")
    .select(
      "id, patient_id, category_id, payment_status, status, session_code, payment_terms, list_price_paise, amount_due_paise, discount_paise, discount_source, promo_code_id"
    )
    .eq("id", appointmentId)
    .maybeSingle();

  // A read that failed is "we couldn't check", not "that session is gone".
  if (readError) {
    return NextResponse.json(
      { error: "We couldn't load that session just now. Please try again." },
      { status: 503 }
    );
  }
  if (!appointment) {
    return NextResponse.json({ error: "That session no longer exists." }, { status: 404 });
  }
  if (appointment.payment_status === "paid") {
    return NextResponse.json(
      {
        error:
          "This session is already paid for. Refund it instead - a discount after the money has moved would leave the record disagreeing with the payment.",
      },
      { status: 409 }
    );
  }
  if (appointment.status === "cancelled") {
    return NextResponse.json(
      { error: "This session is cancelled - there is nothing to discount." },
      { status: 409 }
    );
  }
  // On pay-later terms what the patient owes is `amount_due_paise`, so the
  // discount has to reach it -- it used to change the discount columns only,
  // and the patient still owed the full price. A delivered pay-later
  // session's amount is fixed (its settlement row is append-only), so there
  // the answer is a write-off, said in words.
  const onPayLater = appointment.payment_terms === "pay_later";
  if (onPayLater && appointment.status === "completed") {
    return NextResponse.json(
      {
        error:
          "This session was delivered on pay-later terms, so what it costs is already fixed. Write it off if the patient shouldn't pay for it.",
      },
      { status: 409 }
    );
  }

  // The list price, re-derived here rather than trusted, so the admin is
  // told what the discount actually leaves to pay before they commit to it.
  // Checkout resolves it again at order time, which is what governs.
  // The booking's own list price first: a session priced for another country
  // carries its converted price, and re-pricing it from the rupee category
  // price here overwrote that.
  let listPricePaise = (appointment.list_price_paise as number | null) ?? 0;
  if (listPricePaise <= 0 && appointment.category_id) {
    const { data: category } = await admin
      .from("treatment_categories")
      .select("price_paise")
      .eq("id", appointment.category_id)
      .maybeSingle();
    listPricePaise = category?.price_paise ?? 0;
  }

  const outcome = applyGoodwillDiscount(listPricePaise, amountPaise);
  if (!outcome.source) {
    return NextResponse.json(
      {
        error:
          listPricePaise <= 0
            ? "This session has no price on it to discount."
            : "That takes off nothing, or more than the session costs.",
      },
      { status: 400 }
    );
  }

  // CAS on the payment status, so a discount cannot land on a booking the
  // patient paid for in the same moment.
  // On terms the price is already frozen, maybe with another discount off
  // it. Goodwill either lowers what is owed -- and becomes the discount -- or
  // is refused: writing "₹50 goodwill" on a booking still owing the ₹200-off
  // promo price left list minus discount disagreeing with the due.
  let payLaterDue: number | null = null;
  if (onPayLater) {
    const decision = decideGoodwillOnPayLater({
      goodwillPayablePaise: outcome.payablePaise,
      currentDuePaise: (appointment.amount_due_paise as number | null) ?? null,
    });
    if (!decision.ok) {
      const already = describeDiscount(
        (appointment.discount_source ?? null) as DiscountSource | null,
        (appointment.discount_paise as number | null) ?? 0
      );
      return NextResponse.json(
        {
          error: `This booking already owes ₹${formatRupees(decision.currentDuePaise)}${
            already ? ` (${already})` : ""
          }. Goodwill on a pay-later booking can only lower that - discounts don't stack, so take off more than it already has.`,
        },
        { status: 409 }
      );
    }
    payLaterDue = decision.amountDuePaise;
  }

  // On a booking paid for at checkout, a second goodwill must take off more
  // than the goodwill already there (as it must on terms, above).
  if (!onPayLater) {
    const decision = decideGoodwillOnPrepaid({
      currentSource: (appointment.discount_source ?? null) as string | null,
      currentDiscountPaise: (appointment.discount_paise as number | null) ?? null,
      newDiscountPaise: outcome.discountPaise,
    });
    if (!decision.ok) {
      return NextResponse.json(
        {
          error: `This booking already has ₹${formatRupees(decision.currentDiscountPaise)} of goodwill taken off. A second goodwill can only take off more than that - enter an amount above ₹${formatRupees(decision.currentDiscountPaise)}.`,
          code: "goodwill_not_higher",
        },
        { status: 409 }
      );
    }
  }

  let claimQuery = admin
    .from("appointments")
    .update({
      list_price_paise: outcome.listPricePaise,
      discount_paise: outcome.discountPaise,
      discount_source: "goodwill",
      discount_reason: reason,
      // Never up: a due already lower (an earlier code) stays where it is.
      ...(onPayLater && payLaterDue !== null ? { amount_due_paise: payLaterDue } : {}),
    })
    .eq("id", appointmentId)
    .neq("payment_status", "paid")
    // A pay-later session delivered in the meantime keeps its fixed amount.
    .in("status", onPayLater ? ["requested", "confirmed"] : ["requested", "confirmed", "completed"]);
  // The decision above compared against the due as read; a second goodwill
  // landing in between must not be overwritten by a larger figure.
  if (onPayLater && appointment.amount_due_paise !== null && appointment.amount_due_paise !== undefined) {
    claimQuery = claimQuery.eq("amount_due_paise", appointment.amount_due_paise);
  }
  // The same for a booking paid at checkout: the decision compared against
  // the discount as read, so a goodwill (or a code) landing in between makes
  // this one lose cleanly instead of overwriting a larger figure. This is the
  // column's own value -- not null, default 0 -- so it is always comparable.
  if (!onPayLater) {
    claimQuery = claimQuery.eq("discount_paise", (appointment.discount_paise as number | null) ?? 0);
  }
  const { data: claimed, error } = await claimQuery.select("id").maybeSingle();

  if (error) {
    return serverError("admin/apply-goodwill-discount", error);
  }
  if (!claimed) {
    // Which of the two it was decides what the admin should do next.
    let paidNow = false;
    if (!onPayLater) {
      const { data: again } = await admin.from("appointments").select("payment_status").eq("id", appointmentId).maybeSingle();
      paidNow = again?.payment_status === "paid";
    }
    return NextResponse.json(
      {
        error: paidNow
          ? "This session was paid for a moment ago. Refund it instead."
          : "This booking changed a moment ago. Reload it and try again.",
      },
      { status: 409 }
    );
  }

  // On terms the booking holds whatever discount it was priced with for
  // good (a pay-later claim never times out), so the one goodwill just beat
  // has to be handed back here or it is lost: a promo code would go on
  // counting against its cap, an invite half would stay spent on a booking
  // that did not use it. A prepaid booking needs nothing -- create-order
  // re-resolves and releases the loser itself.
  if (onPayLater) {
    const prior = appointment.discount_source as string | null;
    if (appointment.promo_code_id) {
      await releasePromoCode(admin, appointmentId, appointment.patient_id as string);
    }
    if (prior === "invite_welcome" || prior === "invite_reward") {
      const half = prior === "invite_welcome" ? "welcome" : "reward";
      const { error: inviteError } = await admin
        .from("patient_invites")
        .update({ [`${half}_spent_on`]: null })
        .eq(`${half}_spent_on`, appointmentId)
        .is(`${half}_settled_at`, null);
      if (inviteError) console.error("goodwill: could not release invite half", appointmentId, inviteError.message);
    }
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "payment.goodwill_discount",
    targetId: appointmentId,
    targetLabel: `Session ${appointment.session_code ?? appointmentId.slice(0, 8)}`,
    amountPaise: outcome.discountPaise,
    details: {
      reason,
      discountPaise: outcome.discountPaise,
      listPricePaise: outcome.listPricePaise,
      payablePaise: outcome.payablePaise,
    },
  });

  return NextResponse.json({
    success: true,
    listPricePaise: outcome.listPricePaise,
    discountPaise: outcome.discountPaise,
    payablePaise: outcome.payablePaise,
  });
}
