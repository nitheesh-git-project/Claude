import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/uuid";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { disputeState } from "@/lib/noShowPolicy";
import { serverNowMs } from "@/lib/debugClock";
import { serverError } from "@/lib/apiError";

// What the patient's card needs to know about a missed session: whether they
// can still dispute it, and what became of a dispute or an excuse. Own read,
// so the card's page does not depend on the newest columns being present.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const id = request.nextUrl.searchParams.get("appointmentId")?.trim() ?? "";
  if (!id || !isUuid(id)) return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: a, error }, { data: policyRow, error: policyError }] = await Promise.all([
    admin
      .from("appointments")
      .select("id, patient_id, status, no_show, completed_at, no_show_excused_at, no_show_excuse_outcome, no_show_disputed_at, no_show_dispute_resolved_at")
      .eq("id", id)
      .maybeSingle(),
    admin.from("site_settings").select("no_show_dispute_hours").maybeSingle(),
  ]);
  if (error || policyError) return serverError("patient/no-show-state", error ?? policyError);
  if (!a || a.patient_id !== user.id) return NextResponse.json({ error: "Session not found." }, { status: 404 });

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
  return NextResponse.json({
    canDispute: state.open,
    closesAt: state.open ? new Date(state.closesAtMs).toISOString() : null,
    windowHours,
    disputed: !!a.no_show_disputed_at,
    resolved: !!a.no_show_dispute_resolved_at,
    excused: !!a.no_show_excused_at,
    excuseOutcome: a.no_show_excuse_outcome,
  });
}
