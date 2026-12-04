import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { listPaidUnservableVisits } from "@/lib/paidUnservableVisitServer";
import { queueVisitNeedsNewTimeNotice } from "@/lib/sessionChangeNoticesServer";
import { serverError } from "@/lib/apiError";

// "Tell the patient": a paid home visit the clinic cannot serve as booked
// (switch off, area gone, slot taken or passed) gets a message and a window to
// choose a new time. Re-derives the reasons here rather than trusting the
// client, so a visit that has since become servable is refused instead of
// alarming the patient. Stamps `new_time_offered_at`, which opens the patient's
// reschedule-or-refund choice (see unassignedRescueState). Idempotent: telling
// twice does not restart the window.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ appointmentId?: string }>(request);
  if (parseError) return parseError;
  if (firstNonTextField(body, ["appointmentId"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const appointmentId = body.appointmentId?.trim();
  if (!appointmentId) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nowMs = Date.now();
  const list = await listPaidUnservableVisits(admin, nowMs);
  if (!list) {
    // Could not read -- not the same as "not unservable".
    return NextResponse.json({ error: "Could not check this visit right now. Try again." }, { status: 503 });
  }
  const visit = list.find((v) => v.id === appointmentId);
  if (!visit) {
    return NextResponse.json(
      { error: "That visit is not waiting on a new time. It may already be served, assigned or cancelled." },
      { status: 409 }
    );
  }
  if (visit.offeredAt) {
    return NextResponse.json({ success: true, alreadyTold: true, offeredAt: visit.offeredAt });
  }

  const { data: settingsRow } = await admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle();
  const { paidVisitResponseHours } = parseAdminSettings(settingsRow as never);

  const offeredAt = new Date(nowMs).toISOString();
  // Claim: only the first request stamps it.
  const { data: claimed, error: updateError } = await admin
    .from("appointments")
    .update({ new_time_offered_at: offeredAt })
    .eq("id", appointmentId)
    .is("new_time_offered_at", null)
    .eq("status", "requested")
    .is("therapist_id", null)
    .select("id")
    .maybeSingle();
  if (updateError) return serverError("offer-new-time", updateError);
  if (!claimed) {
    return NextResponse.json({ success: true, alreadyTold: true });
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "session.offer_new_time",
    targetId: appointmentId,
    details: { reasons: visit.reasons, responseHours: paidVisitResponseHours },
  });

  queueVisitNeedsNewTimeNotice({
    patientId: visit.patientId,
    slotTime: visit.slotTime,
    reasons: visit.reasons,
    responseHours: paidVisitResponseHours,
  });

  return NextResponse.json({ success: true, offeredAt, reasons: visit.reasons });
}
