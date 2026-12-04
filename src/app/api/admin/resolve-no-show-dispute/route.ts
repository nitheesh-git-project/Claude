import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { isUuid } from "@/lib/uuid";
import { excuseReasonProblem } from "@/lib/noShowPolicy";

// The other answer to a disputed no-show: keep it, and say why. (Agreeing is
// "Excuse this no-show", /api/admin/excuse-no-show, which also closes the
// dispute.) Nothing about the money changes here; it only takes the dispute
// out of the queue with a recorded reason, so the patient is not left waiting.
export async function POST(request: NextRequest) {
  const context = await requireAdminScope("sessions");
  if (!context) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = await parseJsonBody<{ appointmentId?: unknown; reason?: unknown }>(request);
  if (parsed.error) return parsed.error;
  const appointmentId = typeof parsed.data.appointmentId === "string" ? parsed.data.appointmentId.trim() : "";
  if (!appointmentId || !isUuid(appointmentId)) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  const problem = excuseReasonProblem(parsed.data.reason);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const reason = (parsed.data.reason as string).trim();

  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("appointments")
    .update({ no_show_dispute_resolved_at: new Date().toISOString() })
    .eq("id", appointmentId)
    .not("no_show_disputed_at", "is", null)
    .is("no_show_dispute_resolved_at", null)
    .select("id, session_code")
    .maybeSingle();
  if (error) return serverError("admin/resolve-no-show-dispute", error);
  if (!updated) {
    return NextResponse.json({ error: "There is no open dispute on this session." }, { status: 409 });
  }
  await recordAdminActivity(admin, context.id, {
    action: "session.no_show_dispute_upheld",
    targetId: appointmentId,
    targetLabel: updated.session_code ?? null,
    details: { reason },
  });
  return NextResponse.json({ success: true });
}
