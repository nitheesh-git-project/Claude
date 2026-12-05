import { NextRequest, NextResponse } from "next/server";
import { checkTherapistAssignable, unassignableBody } from "@/lib/therapistAssignability";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { updateMeetEventForAppointment } from "@/lib/googleCalendarSync";
import { isWholeHourSlot, NOT_WHOLE_HOUR_ERROR } from "@/lib/bookingSlots";
import {
  claimTherapistSlot,
  describeClaimFailure,
} from "@/lib/claimTherapistSlot";
import { confirmsOnAssign } from "@/lib/sessionAssignQueue";
import { readPayLaterApproval } from "@/lib/payLaterSettingsServer";
import { announceConfirmedSession, VISIT_COLUMNS, type VisitRow } from "@/lib/announceConfirmedSession";
import { queueTherapistChangedNotices } from "@/lib/sessionChangeNoticesServer";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    therapistId?: string;
    slotDateTime?: string;
    // undefined = leave category unchanged, null = explicitly clear it,
    // a real id = change to that category.
    categoryId?: string | null;
  }>(request);
  if (parseError) return parseError;
  const { appointmentId, therapistId, slotDateTime, categoryId } = body;
  if (!appointmentId || !therapistId || !slotDateTime) {
    return NextResponse.json(
      { error: "Missing appointmentId, therapistId, or slotDateTime" },
      { status: 400 }
    );
  }

  const slotTimestamp = new Date(slotDateTime).getTime();
  if (Number.isNaN(slotTimestamp)) {
    return NextResponse.json({ error: "Invalid slotDateTime" }, { status: 400 });
  }
  if (slotTimestamp <= Date.now()) {
    return NextResponse.json(
      { error: "The new slot must be in the future" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: appointment } = await admin
    .from("appointments")
    .select(
      "patient_id, status, payment_status, slot_time, duration_minutes, timezone, category_id, therapist_id, therapist_payout_paid_at, google_event_id, visit_mode, session_code"
    )
    .eq("id", appointmentId)
    .single();

  if (!appointment) {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }
  // Slots start on the hour, everywhere. A reschedule may ignore the lead
  // time -- it is the admin override lane -- but never this: a session moved
  // to 6:52 is one no picker in the app can express. Judged against the
  // appointment's OWN recorded timezone rather than the clinic's, because
  // that is the zone its hour was chosen in -- and it has to be read after
  // the row is loaded, which is why this check sits below the fetch.
  if (!isWholeHourSlot(new Date(slotTimestamp).toISOString(), appointment.timezone)) {
    return NextResponse.json({ error: NOT_WHOLE_HOUR_ERROR }, { status: 400 });
  }
  if (appointment.status === "completed" || appointment.status === "cancelled") {
    return NextResponse.json(
      { error: "This session is already over and can't be modified" },
      { status: 400 }
    );
  }
  // Reassigning to a different therapist after this session's payout has
  // already been settled would silently orphan the payout record - the
  // original therapist's Payout History would lose a session they were
  // genuinely already paid for, and the new therapist's would show one
  // they never received. Time-only reschedules (same therapist) are fine.
  if (appointment.therapist_payout_paid_at && appointment.therapist_id !== therapistId) {
    return NextResponse.json(
      {
        error:
          "This session's payout has already been settled and can't be reassigned to a different therapist.",
      },
      { status: 400 }
    );
  }

  const { data: therapist } = await admin
    .from("profiles")
    .select("id, active")
    .eq("id", therapistId)
    .eq("role", "therapist")
    .eq("approved", true)
    .single();

  if (!therapist) {
    return NextResponse.json(
      { error: "That therapist is not an approved therapist" },
      { status: 400 }
    );
  }
  // Block reassigning TO a suspended therapist, but don't block re-saving
  // an appointment that's already assigned to one - e.g. rescheduling just
  // the time on a session whose therapist was suspended after the fact
  // must still work.
  if (!therapist.active && therapistId !== appointment.therapist_id) {
    return NextResponse.json(
      { error: "That therapist is suspended and can't be assigned to a different session." },
      { status: 400 }
    );
  }

  // Changing category re-labels the session and updates its duration (for
  // accurate conflict-checking / calendar blocking) - the amount already
  // charged is left untouched, since real money already moved via Razorpay
  // and retroactively adjusting it would need refund/upcharge handling
  // this route doesn't do.
  let durationMinutes = appointment.duration_minutes ?? BASE_DURATION_MINUTES;
  let resolvedCategoryId: string | null = appointment.category_id;
  if (categoryId === null) {
    resolvedCategoryId = null;
    durationMinutes = BASE_DURATION_MINUTES;
  } else if (categoryId && categoryId !== appointment.category_id) {
    const { data: category } = await admin
      .from("treatment_categories")
      .select("id, duration_minutes")
      .eq("id", categoryId)
      .single();
    if (!category) {
      return NextResponse.json({ error: "That category doesn't exist" }, { status: 400 });
    }
    resolvedCategoryId = category.id;
    durationMinutes = category.duration_minutes ?? durationMinutes;
  }

  const newSlotIso = new Date(slotDateTime).toISOString();

  // Moving the session and reserving the therapist for the time it is
  // moving TO, in one statement under a row lock on that therapist.
  //
  // This replaces a check, a write, a re-check and a revert. The re-check
  // narrowed the double-booking window without closing it -- two
  // reschedules onto overlapping times both passed the first check before
  // either write committed -- and the revert rewrote four columns with no
  // compare-and-set, so a third admin's change landing in between was
  // silently undone by a request that had already lost.
  //
  // The new slot is passed in rather than written first, because the
  // overlap test has to judge the time being moved to. Writing first and
  // testing afterwards is exactly the sequence this removes.
  // Checked only when who or when changes: re-saving a session as it is
  // (a category edit, say) must not be refused because the therapist has
  // since changed their hours.
  const movingWhoOrWhen =
    therapistId !== appointment.therapist_id ||
    !appointment.slot_time ||
    new Date(appointment.slot_time).getTime() !== new Date(newSlotIso).getTime();
  if (movingWhoOrWhen) {
    // Working that hour, not on leave, not already booked -- every reason at
    // once, for the "Unable to assign this therapist" dialog. A roster that
    // could not be read is "try again", never "free".
    const assignable = await checkTherapistAssignable(admin, therapistId, newSlotIso, durationMinutes, { excludeAppointmentId: appointmentId });
    if (assignable.ok === null) {
      return NextResponse.json(
        { error: "We couldn't check this therapist's schedule just now. Please try again." },
        { status: 503 }
      );
    }
    if (!assignable.ok) {
      return NextResponse.json(unassignableBody(assignable.reasons), { status: 409 });
    }
  }

  // "Change time & assign" used to assign without confirming, so a paid or
  // pay-later session left here `requested` with a therapist on it -- in no
  // admin queue at all. It now confirms by the same rule as Assign & Confirm
  // (confirmsOnAssign). Terms in their own read, as assign-appointment does:
  // the column is newer than this route.
  const { data: terms } = await admin
    .from("appointments")
    .select("payment_terms")
    .eq("id", appointmentId)
    .maybeSingle();
  const shouldConfirm =
    appointment.status === "requested" &&
    confirmsOnAssign({
      payment_status: appointment.payment_status,
      payment_terms: terms?.payment_terms ?? null,
      pay_later_approval:
        terms?.payment_terms === "pay_later" ? await readPayLaterApproval(admin, appointmentId) : null,
    });

  const claim = await claimTherapistSlot(admin, {
    appointmentId,
    therapistId,
    confirm: shouldConfirm,
    // A reschedule is applied only while the therapist this request was
    // read with is still the one on the session. `is not distinct from`
    // inside the function means an unassigned session is matched by a null
    // here, so an edit that assigns and reschedules at once still works.
    expectedTherapistId: appointment.therapist_id,
    newSlotTime: newSlotIso,
    newDurationMinutes: durationMinutes,
    newCategoryId: resolvedCategoryId,
    // The roster was checked for the time the editor loaded; refused if the
    // patient moved it first. The audit row is written in the claim's own
    // transaction, so there is no separate best-effort insert below.
    expectedSlotTime: appointment.slot_time,
    changedBy: adminUser.id,
    source: "admin",
  });

  if (!claim.ok) {
    const { status, error } = describeClaimFailure(claim);
    return NextResponse.json({ error }, { status });
  }

  // Who changed what is in appointment_reassignment_log, written by the
  // claim itself in the same transaction. These flags say what to announce.
  const therapistChanged = appointment.therapist_id !== therapistId;
  const slotChanged = appointment.slot_time !== newSlotIso;
  const categoryChanged = appointment.category_id !== resolvedCategoryId;

  // Past the post-write conflict re-check above -- the change is confirmed
  // to have actually stuck. Only patches the Calendar event (attendees +
  // time) if one already exists (i.e. this session was already confirmed
  // with a Meet event); no-ops otherwise, matching duration/category-only
  // edits too since those affect the event's end time.
  if (shouldConfirm) {
    // Newly confirmed: create the event and tell the patient, exactly as
    // Assign & Confirm does. There is no event to patch yet.
    const { data: visit } = await admin
      .from("appointments")
      .select(VISIT_COLUMNS)
      .eq("id", appointmentId)
      .maybeSingle();
    await announceConfirmedSession(admin, {
      appointmentId,
      patientId: appointment.patient_id,
      therapistId,
      slotTime: newSlotIso,
      durationMinutes,
      timezone: appointment.timezone,
      visit: (visit as VisitRow | null) ?? null,
    });
  } else if (therapistChanged || slotChanged || categoryChanged) {
    await updateMeetEventForAppointment(admin, {
      appointmentId,
      googleEventId: appointment.google_event_id,
      patientId: appointment.patient_id,
      therapistId,
      slotTime: newSlotIso,
      durationMinutes,
      timezone: appointment.timezone,
    });
  }

  if (claim.therapistChanged) {
    queueTherapistChangedNotices({
      appointmentId,
      patientId: appointment.patient_id,
      previousTherapistId: appointment.therapist_id,
      newTherapistId: therapistId,
      slotTime: newSlotIso,
      sessionRef: appointment.session_code ?? null,
      mode: appointment.visit_mode === "home_visit" ? "home_visit" : "online",
      notifyPatient: appointment.status === "confirmed" && appointment.therapist_id !== null,
    });
  }

  // appointment_reassignment_log already records the before/after of the
  // session itself; this records that an admin was the one who did it, in
  // the same place every other admin action is read from.
  await recordAdminActivity(admin, adminUser.id, {
    action: "session.update",
    targetId: appointmentId,
    details: { therapistChanged, slotChanged, categoryChanged, confirmed: shouldConfirm },
  });

  return NextResponse.json({ success: true });
}
