import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { serverNowMs } from "@/lib/debugClock";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { refreshAffectedSessions } from "@/lib/affectedSessions";
import { sendNewTimeNotice } from "@/lib/sessionChangeNoticesServer";
import { sessionModeOf } from "@/lib/bookingEmails";

/**
 * "Ask patient to pick a new time" (QA Therapist Assign L3): the admin's answer
 * to a session whose physiotherapist can no longer take it. Marks the session
 * `new_time_requested_at` -- which lets the patient move it past the usual
 * cut-off and without spending their one free move -- and emails the patient.
 *
 * Only for a session that really is affected right now (re-judged here, never
 * trusted from the client): asking a patient to move a session that is fine
 * would be an unforced disruption. Idempotent: a second press neither mails
 * again nor moves the stamp. Body: { appointmentId }.
 */
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data: body, error: parseError } = await parseJsonBody<{ appointmentId?: unknown }>(request);
  if (parseError) return parseError;
  const appointmentId = typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
  if (!isUuid(appointmentId)) {
    return NextResponse.json({ error: "That isn't a session we can find." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: row, error: readError } = await admin
    .from("appointments")
    .select("id, patient_id, therapist_id, status, slot_time, visit_mode, session_code, new_time_requested_at")
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "We couldn't load this session just now. Please try again." }, { status: 503 });
  }
  if (!row) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  if (!row.therapist_id || (row.status !== "requested" && row.status !== "confirmed")) {
    return NextResponse.json({ error: "This session isn't waiting on a physiotherapist who can't take it." }, { status: 409 });
  }

  const nowMs = serverNowMs(request);
  const judged = await refreshAffectedSessions(admin, row.therapist_id as string, nowMs);
  if (!judged.ok) {
    return NextResponse.json({ error: "We couldn't check this session just now. Please try again." }, { status: 503 });
  }
  if (!judged.affected.some((a) => a.appointmentId === appointmentId)) {
    return NextResponse.json(
      { error: "This session isn't affected: its physiotherapist can still take it.", code: "not_affected" },
      { status: 409 }
    );
  }

  const { data: stamped, error: stampError } = await admin
    .from("appointments")
    .update({ new_time_requested_at: new Date(nowMs).toISOString() })
    .eq("id", appointmentId)
    .is("new_time_requested_at", null)
    .select("id")
    .maybeSingle();
  if (stampError) {
    return NextResponse.json({ error: "Could not record the request. Please try again." }, { status: 500 });
  }
  if (!stamped) return NextResponse.json({ success: true, alreadyAsked: true });

  await recordAdminActivity(admin, adminUser.id, {
    action: "session.ask_new_time",
    targetId: appointmentId,
    targetLabel: (row.session_code as string | null) ?? "Session",
    details: { therapistId: row.therapist_id, slotTime: row.slot_time },
  });
  const emailed = await sendNewTimeNotice({
    appointmentId,
    patientId: row.patient_id as string,
    slotTime: row.slot_time as string,
    mode: sessionModeOf(row as { visit_mode?: string | null }),
    askedByClinic: true,
  });
  return NextResponse.json({ success: true, alreadyAsked: false, emailed });
}
