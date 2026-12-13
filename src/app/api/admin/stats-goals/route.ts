import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { parseStatsGoalsRow, parseStatsGoalsSettings } from "@/lib/statsGoals";

// Settings -> Sign-in & security -> Stats page door -> "Goals and weekly
// summary". "settings" scope, like the door itself.
//
// Request:  { goalMoneyRupees: number | null, goalSessions: number | null,
//             summaryAdminIds: string[] }
// Response: 200 { success: true }, 400, 403, 503 (nothing changed).
//
// Every id must be an active, undeleted admin now: the weekly summary holds
// the clinic's figures, so it is never addressed to anyone outside the back
// office. The sender checks again before each email.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;
  const parsed = parseStatsGoalsSettings(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;

  const admin = createAdminClient();
  const { data: row, error: readError } = await admin
    .from("stats_door_controls")
    .select("goal_money_paise, goal_sessions, weekly_summary_admin_ids")
    .eq("id", 1)
    .maybeSingle();
  if (readError || !row) {
    return NextResponse.json({ error: "We couldn't read the current settings. Nothing was changed - please try again." }, { status: 503 });
  }
  const before = parseStatsGoalsRow(row);

  if (input.summaryAdminIds.length > 0) {
    const { data: admins, error: adminsError } = await admin
      .from("profiles")
      .select("id")
      .in("id", input.summaryAdminIds)
      .eq("role", "admin")
      .eq("active", true)
      .is("deleted_at", null);
    if (adminsError) {
      return NextResponse.json({ error: "We couldn't check who the summary goes to. Nothing was changed - please try again." }, { status: 503 });
    }
    const found = new Set((admins ?? []).map((a) => String(a.id).toLowerCase()));
    if (input.summaryAdminIds.some((id) => !found.has(id))) {
      return NextResponse.json({ error: "The weekly summary only goes to active admins. Pick from the list again." }, { status: 400 });
    }
  }

  const { error } = await admin
    .from("stats_door_controls")
    .update({
      goal_money_paise: input.moneyPaise,
      goal_sessions: input.sessions,
      weekly_summary_admin_ids: input.summaryAdminIds,
      updated_by: adminUser.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) return serverError("admin/stats-goals", error);

  const changed: string[] = [];
  if (before.moneyPaise !== input.moneyPaise) changed.push("money goal");
  if (before.sessions !== input.sessions) changed.push("sessions goal");
  const sameRecipients =
    before.summaryAdminIds.length === input.summaryAdminIds.length &&
    before.summaryAdminIds.every((id) => input.summaryAdminIds.includes(id.toLowerCase()));
  if (!sameRecipients) changed.push("weekly summary recipients");
  if (changed.length > 0) {
    await recordAdminActivity(admin, adminUser.id, {
      action: "stats_goals.set",
      targetLabel: "Stats page goals",
      details: {
        changed,
        goalMoneyPaise: input.moneyPaise,
        goalSessions: input.sessions,
        summaryRecipients: input.summaryAdminIds.length,
      },
    });
  }
  return NextResponse.json({ success: true });
}
