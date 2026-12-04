import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { disputeReasonProblem, disputeState } from "@/lib/noShowPolicy";
import { serverNowMs } from "@/lib/debugClock";
import { serverError } from "@/lib/apiError";
import { recordUserActivity } from "@/lib/userActivityLog";

// A patient telling the clinic a no-show was marked in error ("I was there",
// "the link would not open"). It reverses nothing: it puts the session in
// front of an admin with the patient's own words, and the admin decides
// (Excuse, or keep it). One dispute per no-show, and only inside the window
// the clinic set (no_show_dispute_hours) counted from the moment it was marked.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { data: body, error: parseError } = await parseJsonBody<{ appointmentId?: string; reason?: string }>(request);
  if (parseError) return parseError;
  if (firstNonTextField(body, ["appointmentId", "reason"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const appointmentId = body.appointmentId?.trim();
  if (!appointmentId || !isUuid(appointmentId)) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  const problem = disputeReasonProblem(body.reason);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const reason = (body.reason as string).trim();

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });

  const admin = createAdminClient();
  const { data: a, error: readError } = await admin
    .from("appointments")
    .select("id, patient_id, status, no_show, completed_at, no_show_excused_at, no_show_disputed_at")
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) return serverError("patient/dispute-no-show", readError);
  if (!a || a.patient_id !== user.id) {
    // Someone else's session reads exactly like one that does not exist.
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }

  const { data: policyRow, error: policyError } = await admin
    .from("site_settings")
    .select("no_show_dispute_hours")
    .maybeSingle();
  // "We couldn't check the window" is a 503, never a quiet "closed".
  if (policyError) {
    return NextResponse.json({ error: "We couldn't check that just now. Please try again." }, { status: 503 });
  }
  const windowHours =
    typeof policyRow?.no_show_dispute_hours === "number"
      ? policyRow.no_show_dispute_hours
      : DEFAULT_ADMIN_SETTINGS.noShowDisputeHours;

  const state = disputeState({
    noShow: a.status === "completed" && a.no_show === true,
    excused: !!a.no_show_excused_at,
    disputed: !!a.no_show_disputed_at,
    completedAtMs: a.completed_at ? new Date(a.completed_at).getTime() : null,
    nowMs: serverNowMs(request),
    windowHours,
  });
  if (!state.open) {
    const messages = {
      off: "Disputes are not open for this clinic. Please contact us instead.",
      not_a_no_show: "This session isn't marked as missed.",
      excused: "The clinic has already excused this session.",
      already_disputed: "You've already told us about this one - the clinic will review it.",
      closed: "The time to dispute this has passed. Please contact the clinic.",
      unknown_time: "We couldn't check when this was marked. Please contact the clinic.",
    } as const;
    return NextResponse.json({ error: messages[state.reason], code: state.reason }, { status: 409 });
  }

  const now = new Date().toISOString();
  const { data: claimed, error: claimError } = await admin
    .from("appointments")
    .update({ no_show_disputed_at: now, no_show_dispute_reason: reason, no_show_dispute_resolved_at: null })
    .eq("id", appointmentId)
    .eq("patient_id", user.id)
    .eq("no_show", true)
    .is("no_show_disputed_at", null)
    .is("no_show_excused_at", null)
    .select("id")
    .maybeSingle();
  if (claimError) return serverError("patient/dispute-no-show", claimError);
  if (!claimed) {
    return NextResponse.json({ error: "This was already updated - please refresh." }, { status: 409 });
  }

  await recordUserActivity(admin, {
    action: "no_show.disputed",
    actor: { id: user.id, role: "patient" },
    appointmentId,
    patientId: user.id,
    note: reason,
    dedupeKey: `no-show-disputed:${appointmentId}`,
  });

  return NextResponse.json({ success: true });
}
