import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { serverNowMs } from "@/lib/debugClock";
import { recordUserActivity } from "@/lib/userActivityLog";
import { queueDifferentTherapistRequest } from "@/lib/sessionChangeNoticesServer";
import { sessionModeOf } from "@/lib/bookingEmails";

/**
 * A patient asks the clinic for a different physiotherapist on an upcoming
 * session (QA Therapist Assign L7). It changes nothing by itself: it stamps
 * `therapist_change_requested_at` so the admin sees it on the session and in
 * the "different therapist" view, and tells the clinic inbox. The patient never
 * picks who -- the clinic decides, as everywhere. Idempotent per session.
 *
 * Body: { appointmentId }.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const limited = await enforceRateLimit(request, "checkout", { identifier: user.id });
  if (limited) return limited;

  const { data: body, error: parseError } = await parseJsonBody<{ appointmentId?: unknown }>(request);
  if (parseError) return parseError;
  const appointmentId = typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
  if (!isUuid(appointmentId)) {
    return NextResponse.json({ error: "That isn't a session we can find." }, { status: 400 });
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });

  const admin = createAdminClient();
  const { data: row, error: readError } = await admin
    .from("appointments")
    .select("id, patient_id, therapist_id, status, slot_time, visit_mode, session_code, therapist_change_requested_at")
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "We couldn't load this session just now. Please try again." }, { status: 503 });
  }
  if (!row || row.patient_id !== user.id) {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }
  const upcoming =
    (row.status === "requested" || row.status === "confirmed") &&
    row.slot_time &&
    Date.parse(row.slot_time as string) > serverNowMs(request);
  if (!upcoming) {
    return NextResponse.json({ error: "Only an upcoming session can ask for a different physiotherapist." }, { status: 409 });
  }
  if (!row.therapist_id) {
    return NextResponse.json({ error: "This session doesn't have a physiotherapist yet - the clinic is still choosing one." }, { status: 409 });
  }
  if (row.therapist_change_requested_at) return NextResponse.json({ success: true, alreadyRequested: true });

  const { data: stamped, error: stampError } = await admin
    .from("appointments")
    .update({ therapist_change_requested_at: new Date(serverNowMs(request)).toISOString() })
    .eq("id", appointmentId)
    .eq("patient_id", user.id)
    .is("therapist_change_requested_at", null)
    .select("id")
    .maybeSingle();
  if (stampError) {
    return NextResponse.json({ error: "Could not send your request. Please try again." }, { status: 500 });
  }
  if (!stamped) return NextResponse.json({ success: true, alreadyRequested: true });

  await recordUserActivity(admin, {
    action: "appointment.different_therapist_requested",
    actor: { id: user.id, role: "patient" },
    appointmentId,
    patientId: user.id,
    note: null,
    details: { slotTime: row.slot_time },
  });
  queueDifferentTherapistRequest({
    appointmentId,
    sessionRef: (row.session_code as string | null) ?? null,
    slotTime: row.slot_time as string,
    mode: sessionModeOf(row as { visit_mode?: string | null }),
  });
  return NextResponse.json({ success: true, alreadyRequested: false });
}
