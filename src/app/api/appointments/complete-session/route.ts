import { NextRequest, NextResponse } from "next/server";
import { withRecipientScope } from "@/lib/careRecipient";
import { parseConditionSpecialty } from "@/lib/conditionSpecialty";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { scopeCanManage } from "@/lib/adminScope";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { optionalBoolean } from "@/lib/requestFields";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import {
  completionOpensAtMs,
  completionRefusal,
  missingSessionExam,
  requiredSessionExam,
  SESSION_EXAM_REFUSAL,
  sessionExamWindowStartMs,
} from "@/lib/sessionCompletion";
import { mirrorConsume } from "@/lib/sessionCreditMirror";
import { allocatePayLaterPayments } from "@/lib/payLaterSettlementServer";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { readSettlementRates } from "@/lib/settlementRates";
import { serverError } from "@/lib/apiError";
import { recordSessionSettlement } from "@/lib/sessionSettlement";
import { serverNowMs, serverNowOffsetMs } from "@/lib/debugClock";
import { recordUserActivity } from "@/lib/userActivityLog";
import { NO_SHOW_REASON_MAX, NO_SHOW_REASON_MIN } from "@/lib/noShowReason";
import { scaledNoShowSharePercent } from "@/lib/noShowPolicy";

// Marks a confirmed session as completed. Callable by the therapist who ran
// the session, or an admin correcting the record - nobody else.
//
// Two gates apply to the therapist's own path and to neither of the
// admin's, because `status = 'completed' && payment_status = 'paid'` is the
// exact and only condition that makes a therapist's revenue share payable
// (therapistEarnings, therapistPayouts, moneyByBucketFor and
// settle-therapist-payout all read that one pair). Completion is therefore
// a financial write with a clinical name, and it was previously
// unrestricted in both directions:
//
//   1. **Nothing may be completed unpaid.** A session with no payment, no
//      programme behind it and no cash collected is a session the clinic
//      has no record of being sold. A cash home visit must have its
//      collection recorded first, which is the correct order anyway.
//   2. **Nothing may be completed before it could have started.** The floor
//      is the same join window a therapist could have opened the call in,
//      so "I marked it done before it began" is not expressible.
//
// An admin keeps the unrestricted path for backfills and corrections -
// which is what the `early_completion` and `completion_without_entitlement`
// signals watch, rather than a rule that would block a legitimate fix.
export async function POST(request: NextRequest) {

  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    noShow?: boolean;
    noShowReason?: string;
  }>(request);
  if (parseError) return parseError;
  const { appointmentId } = body;
  if (!appointmentId) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  // A real yes or no. This was read with `!!`, so the text "false" -- or any
  // other truthy value a client sent -- recorded the patient as a no-show,
  // which decides what the therapist is paid and what the patient is told.
  const noShowFlag = optionalBoolean(body.noShow);
  if (noShowFlag === null) {
    return NextResponse.json({ error: "Say whether the patient was a no-show with true or false." }, { status: 400 });
  }
  const noShow = noShowFlag === true;
  // A no-show is a decision about the patient's money and the clinic's
  // record, so it carries the therapist's own words for it: that they waited
  // and tried to reach the patient. Read once, here, so a bad one stops the
  // request before anything is claimed (docs/rules/roster.md).
  let noShowReason: string | null = null;
  if (noShow) {
    const rawReason = (body as { noShowReason?: unknown }).noShowReason;
    noShowReason = typeof rawReason === "string" ? rawReason.trim() : "";
    if (noShowReason.length < NO_SHOW_REASON_MIN || noShowReason.length > NO_SHOW_REASON_MAX) {
      return NextResponse.json(
        {
          error: `Say briefly why this is a no-show (for example, that you waited and tried to call), ${NO_SHOW_REASON_MIN} to ${NO_SHOW_REASON_MAX} characters.`,
          code: "no_show_reason_required",
        },
        { status: 400 }
      );
    }
  }


  const admin = createAdminClient();
  const { data: appointment } = await admin
    .from("appointments")
    .select(
      "id, status, therapist_id, patient_id, package_purchase_id, home_visit_purchase_id, payment_status, payment_terms, cash_collected_at, slot_time, visit_mode, care_recipient_id"
    )
    .eq("id", appointmentId)
    .single();
  if (!appointment) {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }

  // `getAdminUser()` answered "is this anybody in the back office", which is
  // the wrong question for this route: completing a session is the exact and
  // only thing that makes a therapist's revenue share payable, so it is a
  // Sessions write and has to ask for `manage` on Sessions the way every
  // other one does. Finance holds Sessions at `view` on purpose -- they
  // reconcile sessions without being able to change one -- and this route
  // was letting them close a session, which creates the payout obligation
  // they would then be reconciling, and does it exempt from the payment and
  // join-window gates a therapist has to pass.
  //
  // Not `requireAdminScope("sessions")` itself, because this route is shared
  // with the therapist who ran the session: it needs to tell "an admin who
  // may not" apart from "not an admin at all", and only the second falls
  // through to the owning-therapist check below.
  const adminContext = await getAdminContext();
  const adminUser =
    adminContext && scopeCanManage(adminContext.scope, "sessions") ? adminContext : null;
  const isOwningTherapist = appointment.therapist_id === user.id;
  if (!adminUser && !isOwningTherapist) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Only gate the therapist's own path -- an admin correcting the record is
  // never subject to the patient/therapist suspension flag.
  if (!adminUser) {
    const standing = await isProfileActiveAndApproved(user.id);
    if (standing === null) return profileCheckUnavailable();
    if (!standing) {
      return NextResponse.json({ error: "Your account is not active - it is either awaiting admin approval or has been suspended." }, { status: 403 });
    }
  }

  if (appointment.status !== "confirmed") {
    return NextResponse.json(
      { error: "Only confirmed sessions can be marked completed." },
      { status: 400 }
    );
  }

  // A session on a programme that has been refunded is not deliverable. The
  // refund claims the purchase before it counts what was delivered, and this
  // is the other half of that: without it, a session completed while the
  // refund was in flight was both refunded and paid out. Applies to an admin
  // too -- completing it would book revenue against money already returned.
  if (appointment.package_purchase_id || appointment.home_visit_purchase_id) {
    const { data: programme, error: programmeError } = await admin
      .from(appointment.package_purchase_id ? "patient_package_purchases" : "home_visit_package_purchases")
      .select("status")
      .eq("id", (appointment.package_purchase_id ?? appointment.home_visit_purchase_id) as string)
      .maybeSingle();
    if (programmeError) {
      return NextResponse.json(
        { error: "We couldn't check this session's programme just now. Please try again." },
        { status: 503 }
      );
    }
    if (programme?.status === "refunded") {
      return NextResponse.json(
        { error: "This programme has been refunded, so its sessions can't be marked delivered." },
        { status: 409 }
      );
    }
  }

  // Started now and awaited just before the claim: it only needs the row we
  // already have, so it overlaps the clock and note checks below instead of
  // adding its own round trip after them. Never rejects (readSettlementRates
  // falls back), and an unawaited early return simply drops the result.
  const ratesRead = readSettlementRates(admin, {
    therapistId: appointment.therapist_id,
    patientId: appointment.patient_id,
    isHomeVisit: appointment.visit_mode === "home_visit",
  });

  // The clock gate binds everyone, an admin included. Only the payment and
  // note/exam checks below are the therapist's own: an admin correcting the
  // record is exempt from those, but a session that has not started cannot
  // be delivered by anybody -- an admin pressing Done on a 6 PM session at
  // noon made Therapist Home read "1 of 1 done" with the session still ahead.
  // Read in its own call, per the migration-dependent-column rule, and
  // defaulting to the same value adminSettings does so a database without
  // the column behaves as the settings page says it should.
  const { data: windowRow } = await admin
    .from("site_settings")
    .select("join_window_after_minutes")
    .maybeSingle();
  const lateGraceMinutes =
    typeof windowRow?.join_window_after_minutes === "number"
      ? windowRow.join_window_after_minutes
      : DEFAULT_ADMIN_SETTINGS.joinWindowAfterMinutes;

  // Done once the session has started; a no-show once the patient is past
  // the late-arrival grace. It used to open both at "slot minus join
  // window", so a no-show could forfeit a patient's credit before they
  // could possibly have been late. See sessionCompletion.ts.
  const kind = noShow ? "no_show" : "done";
  const opensAt = completionOpensAtMs(
    new Date(appointment.slot_time).getTime(),
    kind,
    lateGraceMinutes
  );
  // The debug bar's simulated clock moves this gate while the bar is on
  // (isDebugNavVisible); with the bar off it is the real clock.
  if (serverNowMs(request) < opensAt) {
    return NextResponse.json(
      { error: completionRefusal(kind, lateGraceMinutes), notYet: true },
      { status: 409 }
    );
  }


  if (!adminUser) {
    const coveredByProgramme =
      !!appointment.package_purchase_id || !!appointment.home_visit_purchase_id;
    const paid = appointment.payment_status === "paid";
    const cashInHand = !!appointment.cash_collected_at;
    // The fourth allowance. A trusted patient's session is unpaid by design
    // and stays that way until they settle -- completing it is precisely what
    // creates the debt, the revenue and this therapist's own share, all at
    // once. Refusing here would make the one session type that MUST be closed
    // the one that cannot be.
    const onTerms = appointment.payment_terms === "pay_later";
    if (!paid && !coveredByProgramme && !cashInHand && !onTerms) {
      return NextResponse.json(
        {
          error:
            "This session hasn't been paid for. If you collected cash at the door, record that first; otherwise ask an admin to sort the payment before closing it.",
        },
        { status: 409 }
      );
    }

    // Done means the clinical record is written: a session note for this
    // session, and this condition type's examination updated during it
    // (owner's rule): the Pain Map for an orthopaedic patient, the
    // neurological examination chart for a neurological one, the paediatric
    // examination for a paediatric one (PEDS_EXAM_REQUIRED_FOR_DONE, on since
    // its dialog step shipped in phase 5b) -- missingSessionExam
    // in sessionCompletion.ts. The therapist's Done opens the note first and calls this
    // only after it saved -- this is the copy that binds. "During it" is
    // from an hour before the slot, so an exam recorded while setting up
    // counts. An admin closing the record is exempt, as for the clock.
    // Not applied to a no-show: there was nobody to examine. The window
    // moves with the debug clock (sessionExamWindowStartMs): the exam's
    // created_at is real, so under a simulated clock it is translated
    // rather than compared with a simulated slot as though it were one.
    if (kind === "done") {
      const sinceIso = new Date(
        sessionExamWindowStartMs(new Date(appointment.slot_time).getTime(), serverNowOffsetMs(request))
      ).toISOString();
      // The exam must be this session's own PERSON's: a family booking is not
      // satisfied by an examination of the account holder in the same window
      // (QA-Session-Scenarios M10).
      const [
        { data: noteRow, error: noteError },
        { count: painCount, error: painError },
        { data: specialtyRow, error: specialtyError },
        { count: neuroCount, error: neuroError },
        { count: pedsCount, error: pedsError },
      ] = await Promise.all([
        admin.from("session_notes").select("id").eq("appointment_id", appointmentId).maybeSingle(),
        withRecipientScope(
          admin
            .from("pain_assessments")
            .select("id", { count: "exact", head: true })
            .eq("patient_id", appointment.patient_id)
            .eq("submitted_by", user.id)
            .gte("created_at", sinceIso),
          appointment.care_recipient_id
        ),
        // Only an orthopaedic chart has a Pain Map; neuro and paediatric
        // patients are charted in their own terms, so requiring pain scores
        // of them would have a therapist invent numbers nobody ever reads.
        admin.from("patient_condition_profiles").select("specialty").eq("patient_id", appointment.patient_id).maybeSingle(),
        // The neurological chart, by the same window and the same author
        // rule as the Pain Map above.
        withRecipientScope(
          admin
            .from("neuro_assessments")
            .select("id", { count: "exact", head: true })
            .eq("patient_id", appointment.patient_id)
            .eq("submitted_by", user.id)
            .gte("created_at", sinceIso),
          appointment.care_recipient_id
        ),
        // The paediatric examination, by the same window and author rule.
        withRecipientScope(
          admin
            .from("peds_assessments")
            .select("id", { count: "exact", head: true })
            .eq("patient_id", appointment.patient_id)
            .eq("submitted_by", user.id)
            .gte("created_at", sinceIso),
          appointment.care_recipient_id
        ),
      ]);
      const specialty = parseConditionSpecialty(specialtyRow?.specialty);
      // A failed exam read counts only for the layer this patient needs:
      // "we couldn't check" is a 503, never a silent pass -- but a neuro
      // read failing must not block an orthopaedic patient's Done.
      const required = requiredSessionExam(specialty);
      const examReadFailed =
        (required === "pain_map" && !!painError) ||
        (required === "neuro_exam" && !!neuroError) ||
        (required === "peds_exam" && !!pedsError);
      if (noteError || specialtyError || examReadFailed) {
        return NextResponse.json(
          { error: "We couldn't check this session's note just now. Please try again." },
          { status: 503 }
        );
      }
      if (!noteRow) {
        return NextResponse.json(
          { error: "Write the session note before marking this session done.", code: "note_required" },
          { status: 409 }
        );
      }
      const missing = missingSessionExam(specialty, {
        painMap: painCount ?? 0,
        neuroExam: neuroCount ?? 0,
        pedsExam: pedsCount ?? 0,
      });
      if (missing) {
        return NextResponse.json(SESSION_EXAM_REFUSAL[missing], { status: 409 });
      }
    }
  }

  // The rates in force on the day this session was delivered, read BEFORE
  // the claim so the claim stays one statement. Best-effort: a failure here
  // must never stop a therapist closing a session, because completion is
  // what creates the debt, the revenue and their own pay.
  const rates = await ratesRead;

  // A no-show pays the therapist their ordinary rate scaled by the clinic's
  // no-show policy (default 100 = unchanged). The scaled percentage is what
  // gets frozen below -- every money screen already reads that column -- and
  // the ordinary rate is kept beside it so an excuse can re-derive from it.
  // Read in its own call, per the migration-dependent-column rule: a database
  // without the column keeps paying the full rate, as before.
  let therapistSharePercent = rates.therapistSharePercent;
  let noShowBaseSharePercent: number | null = null;
  if (noShow) {
    const { data: policyRow } = await admin
      .from("site_settings")
      .select("no_show_therapist_share_percent")
      .maybeSingle();
    const policyPercent =
      typeof policyRow?.no_show_therapist_share_percent === "number"
        ? policyRow.no_show_therapist_share_percent
        : DEFAULT_ADMIN_SETTINGS.noShowTherapistSharePercent;
    noShowBaseSharePercent = rates.therapistSharePercent;
    therapistSharePercent = scaledNoShowSharePercent(rates.therapistSharePercent, policyPercent);
  }

  // Atomic claim, same pattern as cancelAppointmentAndRefund's - the plain
  // read-then-write this used to be let two concurrent requests (e.g. a
  // therapist clicking Done while an admin clicks No-Show, or a patient
  // cancelling - and getting refunded - at the same moment) both pass the
  // status check above and then unconditionally overwrite each other. Worse,
  // an unconditional write here could resurrect a just-cancelled-and-refunded
  // appointment back to "completed", making it look payout-eligible again.
  // Requiring status still be 'confirmed' at write time closes both cases.
  const { data: updated, error } = await admin
    .from("appointments")
    // completed_at is stamped here and nowhere else, so "when was this
    // closed" has an answer that does not depend on nothing else having
    // touched the row since.
    .update({
      status: "completed",
      no_show: !!noShow,
      no_show_reason: noShowReason,
      no_show_base_share_percent: noShowBaseSharePercent,
      completed_at: new Date().toISOString(),
      // The revenue-split rates as they stand today, frozen onto the row in
      // the same write that makes them payable. Read before the claim (see
      // above) so a failed lookup costs nothing here; a null simply falls
      // back to the live percentage, as every row predating these columns
      // does.
      therapist_share_percent_at_completion: therapistSharePercent,
      hospital_share_percent_at_completion: rates.hospitalSharePercent,
      hospital_id_at_completion: rates.hospitalId,
    })
    .eq("id", appointmentId)
    .eq("status", "confirmed")
    .select("id")
    .maybeSingle();
  if (error) {
    return serverError("appointments/complete-session", error);
  }
  if (!updated) {
    return NextResponse.json(
      { error: "This session was already updated - please refresh and try again." },
      { status: 409 }
    );
  }

  // The canonical settlement record, written in the same request that makes
  // this session payable -- what it was worth, split, on the day it was
  // delivered. It is written **alongside** the derivation every money figure
  // still reads, exactly as the credit ledger was: nothing reads these rows to
  // decide what anybody is paid, and `verify_settlement_agreement()` reports
  // any disagreement. It never throws; completion is what creates the debt,
  // the revenue and the therapist's pay, and a shadow record must not be the
  // thing that stops a clinic closing a session.
  //
  // After the CAS claim, so a request that lost the race records nothing.
  // Everything from here is independent of the others and happens after the
  // claim, so it goes together: a Done used to wait for five round trips in a
  // row, and "Save note & finish" waited for all of them.
  const afterClaim: Promise<unknown>[] = [];
  afterClaim.push(recordSessionSettlement(admin, {
    appointmentId,
    therapistId: appointment.therapist_id ?? null,
    hospitalId: rates.hospitalId,
    therapistSharePercent,
    hospitalSharePercent: rates.hospitalSharePercent,
  }));

  // Spend the credit this session was booked against. A no-show consumes it
  // too: forfeiting is the same rule a late cancellation already follows,
  // and the therapist's time was reserved either way. A session paid for
  // directly rather than out of a package has no credit, which the mirror
  // treats as the ordinary case rather than an error.
  //
  // Placed after the CAS claim, so a request that lost the race to another
  // completion cannot also spend the credit.
  afterClaim.push(mirrorConsume(admin, {
    appointmentId,
    actorId: user.id,
    actorRole: adminUser ? "admin" : "therapist",
  }));

  // Completion is the moment a pay-later session becomes owed, so it is also
  // the moment money already sitting in this patient's pool might cover it.
  // Allocation therefore runs at two moments -- a payment being confirmed and
  // a session being completed -- which is what picks up a remainder an earlier
  // payment left over without anything having to remember it. Someone who
  // handed over 2,000 against one 1,200 session has 800 waiting; the next
  // session they have closes against it the moment a further 400 arrives.
  //
  // Best-effort and after the claim, like the mirror above: the debt, the
  // revenue and the therapist's pay all appear at completion and matter more
  // than which payment is recorded against the session, and the next
  // confirmation or completion picks up whatever this one missed.
  if (appointment.payment_terms === "pay_later" && appointment.patient_id) {
    afterClaim.push(allocatePayLaterPayments(admin, appointment.patient_id));
  }

  // The other half of what completion never recorded. `session_completed`
  // and `visit_completed` have been declared event types since packages
  // were built and nothing has ever emitted them, so a programme's timeline
  // showed sessions being scheduled and then simply stopping. Best-effort,
  // like every other purchase event.
  const purchaseEvent = appointment.package_purchase_id
    ? {
        table: "package_purchase_events" as const,
        purchaseId: appointment.package_purchase_id,
        eventType: "session_completed" as const,
      }
    : appointment.home_visit_purchase_id
      ? {
          table: "home_visit_purchase_events" as const,
          purchaseId: appointment.home_visit_purchase_id,
          eventType: "visit_completed" as const,
        }
      : null;

  if (purchaseEvent) {
    afterClaim.push(
      Promise.resolve(
        admin.from(purchaseEvent.table).insert({
          purchase_id: purchaseEvent.purchaseId,
          event_type: purchaseEvent.eventType,
          actor_id: user.id,
          appointment_id: appointmentId,
          detail: { noShow: !!noShow, ...(noShow ? { noShowReason } : {}) },
        })
      ).then(({ error: eventError }) => {
        if (eventError) {
          console.error("Failed to log a completion event for appointment", appointmentId, eventError.message);
        }
      })
    );
  }

  // All Logs: the therapist closing their own session. An admin completing
  // one on a therapist's behalf is recorded as that admin elsewhere.
  if (!adminUser) {
    afterClaim.push(recordUserActivity(admin, {
      action: "session.completed",
      actor: { id: user.id, role: "therapist" },
      appointmentId,
      therapistId: user.id,
      note: noShow ? `marked as a no-show: ${noShowReason}` : null,
      details: { noShow: !!noShow, ...(noShow ? { noShowReason } : {}) },
      dedupeKey: `completed:${appointmentId}`,
    }));
  }

  await Promise.all(afterClaim);

  return NextResponse.json({ success: true });
}
