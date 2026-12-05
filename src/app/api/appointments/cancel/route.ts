import { NextRequest, NextResponse } from "next/server";
import { queueAppointmentEmail } from "@/lib/appointmentEmailServer";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordUserActivity } from "@/lib/userActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { cancelAppointmentAndRefund } from "@/lib/cancelAppointment";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { patientCancelClosed } from "@/lib/patientCancelCutoff";
import { serverNowMs } from "@/lib/debugClock";
import { readUnassignedRescueHours } from "@/lib/rescueHoursServer";
import { unassignedRescueState } from "@/lib/sessionPatientActions";
import { clinicAskedForNewTime } from "@/lib/affectedSessions";
import { queueSessionCancelledStaffNotices } from "@/lib/sessionChangeNoticesServer";

const MAX_REASON_LENGTH = 500;
const NO_THERAPIST_CANCEL_REASON = "No physiotherapist was confirmed in time - refunded in full";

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
    reason?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read: a number here reached `.trim()` and answered 500.
  if (firstNonTextField(body, ["appointmentId", "reason"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const { appointmentId, reason } = body;
  if (!appointmentId) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  if (reason && reason.length > MAX_REASON_LENGTH) {
    return NextResponse.json(
      { error: `Reason must be ${MAX_REASON_LENGTH} characters or less.` },
      { status: 400 }
    );
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json({ error: "Your account is not active - it is either awaiting admin approval or has been suspended." }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: appointment } = await admin
    .from("appointments")
    .select("id, patient_id, slot_time, visit_mode, therapist_id, status, no_show, session_code")
    .eq("id", appointmentId)
    .single();
  if (!appointment || appointment.patient_id !== user.id) {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }
  // The state first, as cancelAppointmentAndRefund decides it. A session
  // already held or cancelled used to reach the cut-off check below and be
  // told it "starts too soon to cancel online" -- true of its start time,
  // and the wrong reason.
  if (appointment.status !== "requested" && appointment.status !== "confirmed") {
    return NextResponse.json({ error: "Only upcoming sessions can be cancelled." }, { status: 400 });
  }

  // Nobody was confirmed close to its start (owner's rule, default 4 hours):
  // the patient may cancel it with a full refund right up to -- and past --
  // its time. The refund itself is decided in cancelAppointmentAndRefund,
  // which applies the same rule for whoever cancels.
  const rescue = unassignedRescueState(appointment, serverNowMs(request), await readUnassignedRescueHours(admin));
  // Or the clinic asked them to pick a new time because the therapist on it
  // can no longer take it: the same missed side, the same full refund.
  const clinicAsked = appointment.therapist_id ? await clinicAskedForNewTime(admin, appointmentId) : false;
  const noTherapistInTime = rescue !== "none" || clinicAsked;

  // The clinic's cut-off: an online session can't be cancelled by the
  // patient in its last N minutes. An unreadable setting is "we couldn't
  // check", not a green light or a refusal.
  if (appointment.visit_mode !== "home_visit" && !noTherapistInTime) {
    const { data: settingsRow, error: settingsError } = await admin
      .from("site_settings")
      .select(SITE_SETTINGS_SELECT)
      .maybeSingle();
    if (settingsError) {
      return NextResponse.json(
        { error: "We couldn't check whether this session can still be cancelled. Please try again." },
        { status: 503 }
      );
    }
    const cutoffMinutes = parseAdminSettings(settingsRow).patientCancelCutoffMinutes;
    if (patientCancelClosed({ slotTime: appointment.slot_time, nowMs: serverNowMs(request), cutoffMinutes })) {
      return NextResponse.json(
        {
          error: `This session starts too soon to cancel online (within ${cutoffMinutes} minutes). Please contact the clinic.`,
          code: "cancel_cutoff",
        },
        { status: 409 }
      );
    }
  }

  const result = await cancelAppointmentAndRefund(admin, {
    appointmentId,
    cancelledBy: user.id,
    nowMs: serverNowMs(request),
    reason: reason?.trim() ? reason : noTherapistInTime ? NO_THERAPIST_CANCEL_REASON : reason,
  });
  if ("error" in result) {
    // Patients never see the internal "payout settled" reasoning - it's
    // meaningless to them and this is a genuine dead end for a patient to
    // resolve on their own.
    const error = result.payoutSettled
      ? "This session can't be cancelled online - please contact the clinic."
      : result.error;
    return NextResponse.json({ error }, { status: result.status });
  }
  // All Logs: the patient's cancellation, and whether it was refunded -- the
  // refund is requested by the cancelling itself, so it is one entry.
  await recordUserActivity(admin, {
    action: "appointment.cancelled",
    actor: { id: user.id, role: "patient" },
    appointmentId,
    patientId: user.id,
    amountPaise: result.refunded ? result.refundPaise ?? null : null,
    note: result.refunded
      ? "refund issued"
      : result.refundFailed
        ? "refund could not be issued automatically"
        : null,
    details: {
      reason: reason?.trim() ? reason.trim().slice(0, 200) : null,
      noTherapistInTime,
      refunded: result.refunded,
      refundFailed: result.refundFailed ?? false,
    },
    dedupeKey: `cancelled:${appointmentId}`,
  });
  queueAppointmentEmail(appointmentId, "cancelled", { byClinic: false });
  if (appointment.slot_time) {
    queueSessionCancelledStaffNotices({
      appointmentId,
      patientId: user.id,
      previousTherapistId: appointment.therapist_id ?? null,
      sessionRef: appointment.session_code ?? null,
      mode: appointment.visit_mode === "home_visit" ? "home_visit" : "online",
      oldSlotTime: appointment.slot_time,
      noTherapistInTime,
    });
  }
  return NextResponse.json({
    success: true,
    refunded: result.refunded,
    refundFailed: result.refundFailed ?? false,
    // The figure only. Razorpay's reason is for the clinic, not the patient.
    refundPaise: result.refundFailed ? result.refundPaise ?? null : null,
  });
}
