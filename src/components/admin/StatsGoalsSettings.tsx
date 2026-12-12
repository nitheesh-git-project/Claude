import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured } from "@/lib/emailServer";
import { parseStatsGoalsRow } from "@/lib/statsGoals";
import StatsGoalsForm, { type StatsGoalsAdmin } from "@/components/admin/StatsGoalsForm";

// Settings -> Sign-in & security -> Stats page goals and weekly summary.
// Self-fetching like StatsDoorSettings; its route is requireAdminScope("settings").
// Reads only the goal columns of the door's row, never its secrets.
export default async function StatsGoalsSettings() {
  const admin = createAdminClient();
  const [row, admins] = await Promise.all([
    admin.from("stats_door_controls").select("goal_money_paise, goal_sessions, weekly_summary_admin_ids, weekly_summary_last_week").eq("id", 1).maybeSingle(),
    admin.from("profiles").select("id, full_name, email").eq("role", "admin").eq("active", true).is("deleted_at", null).order("full_name", { ascending: true }).limit(100),
  ]);
  const unreadable = !!row.error || !row.data || !!admins.error;
  const goals = parseStatsGoalsRow(row.data);
  const list: StatsGoalsAdmin[] = (admins.data ?? [])
    .filter((a) => a.email)
    .map((a) => ({ id: String(a.id).toLowerCase(), name: String(a.full_name ?? "").trim() || "Admin", email: String(a.email) }));
  return (
    <div className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-6" data-testid="stats-goals-settings">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-1">Stats page goals and weekly summary</h2>
      <p className="text-sm text-slate-600 mb-4">What the month is aiming for, and who hears how last week went.</p>
      {unreadable ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          We couldn&apos;t read these settings just now. Refresh to try again.
        </p>
      ) : (
        <StatsGoalsForm
          goalMoneyRupees={goals.moneyPaise === null ? null : Math.round(goals.moneyPaise / 100)}
          goalSessions={goals.sessions}
          summaryAdminIds={goals.summaryAdminIds.map((id) => id.toLowerCase())}
          admins={list}
          lastWeek={typeof row.data?.weekly_summary_last_week === "string" ? row.data.weekly_summary_last_week : null}
          emailConfigured={emailConfigured()}
        />
      )}
    </div>
  );
}
