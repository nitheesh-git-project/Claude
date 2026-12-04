import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { scopeCanManage, scopeCanOpen } from "@/lib/adminScope";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/uuid";
import { excuseKindFor } from "@/lib/noShowPolicy";
import { serverError } from "@/lib/apiError";

// What the admin drawer's no-show panel shows: the therapist's reason, any
// dispute, any excuse -- and which lane an excuse would take, so the button
// can say what it will do. Read here rather than carried on the drawer's
// shared appointment type because these columns are the newest on the table:
// a database that has not been migrated answers "unavailable" for this panel
// alone instead of breaking every list that renders a session.
export async function GET(request: NextRequest) {
  const context = await getAdminContext();
  if (!context || !scopeCanOpen(context.scope, "sessions")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const id = request.nextUrl.searchParams.get("appointmentId")?.trim() ?? "";
  if (!id || !isUuid(id)) return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });

  const admin = createAdminClient();
  const { data: a, error } = await admin
    .from("appointments")
    .select(
      "id, status, no_show, no_show_reason, no_show_excused_at, no_show_excuse_reason, no_show_excuse_outcome, no_show_disputed_at, no_show_dispute_reason, no_show_dispute_resolved_at, package_purchase_id, home_visit_purchase_id, payment_terms, payment_status, amount_paid_paise, amount_due_paise, therapist_payout_paid_at"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) return serverError("admin/no-show-state", error);
  if (!a) return NextResponse.json({ error: "Session not found." }, { status: 404 });

  const lane = excuseKindFor(a);
  // Whether THIS admin may act, decided here from their scope so the panel
  // renders a control only for someone who can use it: excusing needs Sessions
  // plus whatever the lane moves (a credit is Programmes, a refund or a
  // write-off is Money).
  const canManageSessions = scopeCanManage(context.scope, "sessions");
  const laneAllowed =
    lane.kind === "package" || lane.kind === "home_visit"
      ? scopeCanManage(context.scope, "programmes")
      : lane.kind === "paid" || lane.kind === "pay_later"
        ? scopeCanManage(context.scope, "money")
        : true;
  return NextResponse.json({
    isNoShow: a.status === "completed" && a.no_show === true,
    reason: a.no_show_reason,
    excusedAt: a.no_show_excused_at,
    excuseReason: a.no_show_excuse_reason,
    excuseOutcome: a.no_show_excuse_outcome,
    disputedAt: a.no_show_disputed_at,
    disputeReason: a.no_show_dispute_reason,
    disputeResolvedAt: a.no_show_dispute_resolved_at,
    lane: lane.kind,
    payoutSettled: !!a.therapist_payout_paid_at,
    canExcuse: canManageSessions && laneAllowed && a.status === "completed" && a.no_show === true && !a.no_show_excused_at,
    canAnswerDispute: canManageSessions,
  });
}
