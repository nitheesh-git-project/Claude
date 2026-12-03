import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { beyondBookingHorizon, bookingHorizonError } from "@/lib/bookingHorizon";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { serverNowMs } from "@/lib/debugClock";
import { isWholeHourSlot, NOT_WHOLE_HOUR_ERROR } from "@/lib/bookingSlots";
import {
  homeVisitTimeRequestBlock,
  normaliseRequestNote,
  readHomeVisitTimeRequest,
  validateRequestedSlots,
} from "@/lib/homeVisitTimeRequest";
import { recordUserActivity } from "@/lib/userActivityLog";
import { enforceRateLimit } from "@/lib/rateLimitServer";

/**
 * A patient asks the clinic to move their home visit (homeVisitTimeRequest.ts),
 * or withdraws that request. Nothing is moved here: the visit keeps its time
 * and therapist until the clinic moves it (which clears the request, by
 * trigger) or replies.
 *
 * Body: { appointmentId: string, action: "request" | "withdraw",
 *         slots?: string[] (ISO, 1-3), note?: string, timezone?: string }
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const limited = await enforceRateLimit(request, "checkout", { identifier: user.id });
  if (limited) return limited;

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: unknown;
    action?: unknown;
    slots?: unknown;
    note?: unknown;
    timezone?: unknown;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["appointmentId", "note", "timezone", "action"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.appointmentId === "string" && body.appointmentId.trim() && !isUuid(body.appointmentId.trim())) {
    return NextResponse.json({ error: "That appointmentId isn't a valid id." }, { status: 400 });
  }
  const appointmentId = typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
  const action = body.action === "withdraw" ? "withdraw" : body.action === "request" ? "request" : null;
  if (!appointmentId || !action) {
    return NextResponse.json({ error: "Something was missing from that request." }, { status: 400 });
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });

  const admin = createAdminClient();
  const { data: appointment, error: readError } = await admin
    .from("appointments")
    .select(
      "id, patient_id, status, slot_time, timezone, visit_mode, no_show, home_visit_time_request_slots, home_visit_time_request_note, home_visit_time_requested_at, home_visit_time_request_reply, home_visit_time_request_replied_at"
    )
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "We couldn't load this visit just now. Please try again." }, { status: 503 });
  }
  if (!appointment || appointment.patient_id !== user.id) {
    return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  }
  const current = readHomeVisitTimeRequest(appointment);

  if (action === "withdraw") {
    if (current?.kind !== "pending") {
      return NextResponse.json({ error: "There's no request on this visit to withdraw." }, { status: 409 });
    }
    const { data: cleared, error: clearError } = await admin
      .from("appointments")
      .update({
        home_visit_time_request_slots: null,
        home_visit_time_request_note: null,
        home_visit_time_requested_at: null,
      })
      .eq("id", appointmentId)
      .eq("home_visit_time_requested_at", current.requestedAt)
      .select("id")
      .maybeSingle();
    if (clearError) {
      console.error("home-visit-time-request: withdraw failed", appointmentId, clearError.message);
      return NextResponse.json({ error: "Could not withdraw the request. Please try again." }, { status: 500 });
    }
    if (!cleared) {
      return NextResponse.json({ error: "This visit changed a moment ago. Refresh to see the latest." }, { status: 409 });
    }
    await recordUserActivity(admin, {
      action: "home_visit.time_request_withdrawn",
      actor: { id: user.id, role: "patient" },
      appointmentId,
      patientId: user.id,
    });
    return NextResponse.json({ success: true });
  }

  const nowMs = serverNowMs(request);
  const blocked = homeVisitTimeRequestBlock({
    status: appointment.status,
    visitMode: appointment.visit_mode,
    slotTime: appointment.slot_time,
    nowMs,
    noShow: appointment.no_show,
  });
  if (blocked) return NextResponse.json({ error: blocked, code: "time_request_not_allowed" }, { status: 409 });
  if (current?.kind === "pending") {
    return NextResponse.json(
      { error: "You've already asked for a new time. Withdraw that request to send a different one." },
      { status: 409 }
    );
  }

  const { data: settingsRow, error: settingsError } = await admin
    .from("site_settings")
    .select(SITE_SETTINGS_SELECT)
    .maybeSingle();
  if (settingsError) {
    return NextResponse.json(
      { error: "We couldn't check the booking rules just now. Please try again." },
      { status: 503 }
    );
  }
  const settings = parseAdminSettings(settingsRow);
  const checked = validateRequestedSlots(body.slots, {
    nowMs,
    leadTimeHours: settings.homeVisitLeadTimeHours,
    currentSlotTime: appointment.slot_time,
  });
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  if (checked.slots.some((slot) => beyondBookingHorizon(Date.parse(slot), nowMs, settings.bookingHorizonDays))) {
    return NextResponse.json({ error: bookingHorizonError(settings.bookingHorizonDays) }, { status: 400 });
  }
  const timezone =
    typeof body.timezone === "string" && body.timezone.trim() ? body.timezone.trim() : appointment.timezone;
  if (checked.slots.some((s) => !isWholeHourSlot(s, timezone))) {
    return NextResponse.json({ error: NOT_WHOLE_HOUR_ERROR }, { status: 400 });
  }
  const noteResult = normaliseRequestNote(body.note);
  if ("error" in noteResult) return NextResponse.json({ error: noteResult.error }, { status: 400 });

  // Compare-and-set on the visit as it was read: a request racing the
  // clinic moving or cancelling it loses cleanly instead of landing on a
  // visit that no longer has that time.
  const { data: saved, error: saveError } = await admin
    .from("appointments")
    .update({
      home_visit_time_request_slots: checked.slots,
      home_visit_time_request_note: noteResult.note,
      home_visit_time_requested_at: new Date().toISOString(),
      // A new request replaces the clinic's last reply.
      home_visit_time_request_reply: null,
      home_visit_time_request_replied_at: null,
    })
    .eq("id", appointmentId)
    .eq("status", appointment.status)
    .eq("slot_time", appointment.slot_time)
    .is("home_visit_time_requested_at", null)
    .select("id")
    .maybeSingle();
  if (saveError) {
    console.error("home-visit-time-request: save failed", appointmentId, saveError.message);
    return NextResponse.json({ error: "Could not send your request. Please try again." }, { status: 500 });
  }
  if (!saved) {
    return NextResponse.json({ error: "This visit changed a moment ago. Refresh to see the latest." }, { status: 409 });
  }

  await recordUserActivity(admin, {
    action: "home_visit.time_requested",
    actor: { id: user.id, role: "patient" },
    appointmentId,
    patientId: user.id,
    note: noteResult.note,
    details: { from: appointment.slot_time, preferred: checked.slots },
  });

  return NextResponse.json({ success: true, slots: checked.slots });
}
