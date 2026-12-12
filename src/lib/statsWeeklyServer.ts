import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { deliverEmail } from "@/lib/emailServer";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { parseAdminSettings } from "@/lib/adminSettings";
import { siteOrigin } from "@/lib/appointmentEmailServer";
import { loadBentoInputs } from "@/lib/statsBentoServer";
import { parseStatsGoalsRow } from "@/lib/statsGoals";
import { weeklyFigures, weeklySummaryDue, weeklySummaryEmail, weekToSummarise } from "@/lib/statsWeekly";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * The maintenance sweep's weekly step (maintenanceSweep.ts): from Monday
 * 8 AM IST, once per week, the stats summary to the admins chosen on
 * Settings -> Sign-in & security. In order, so a failure never loses a week
 * and a race never sends two:
 *
 * 1. Nothing to do when nobody is chosen or the week was already sent.
 * 2. Read the figures. A source that could not be read throws, the step
 *    reads "failed", and the next run (30 minutes on) tries again.
 * 3. Find which chosen ids are still active, undeleted admins with an
 *    email; none means nothing is claimed or sent.
 * 4. Claim the week with a conditional update; a sweep that loses the claim
 *    sends nothing. Then send. "Weekly stats summary" on Settings -> Emails
 *    switches it off.
 *
 * Returns how many emails were handed to the sender.
 */
export async function sendWeeklyStatsSummary(admin: Admin, nowMs: number = Date.now()): Promise<number> {
  const { data: row, error } = await admin
    .from("stats_door_controls")
    .select("goal_money_paise, goal_sessions, weekly_summary_admin_ids, weekly_summary_last_week")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  if (!row) return 0;
  const settings = parseStatsGoalsRow(row);
  if (settings.summaryAdminIds.length === 0) return 0;
  const last = typeof row.weekly_summary_last_week === "string" ? row.weekly_summary_last_week : null;
  if (!weeklySummaryDue(nowMs, last)) return 0;

  const inputs = await loadBentoInputs(admin, nowMs);
  const figures = weeklyFigures(inputs, { moneyPaise: settings.moneyPaise, sessions: settings.sessions }, nowMs);
  if (!figures) throw new Error("weekly stats summary: a source could not be read");

  const { data: people, error: peopleError } = await admin
    .from("profiles")
    .select("email")
    .in("id", settings.summaryAdminIds)
    .eq("role", "admin")
    .eq("active", true)
    .is("deleted_at", null);
  if (peopleError) throw peopleError;

  const recipients = (people ?? []).map((p) => p.email).filter((e): e is string => typeof e === "string" && e.length > 0);
  if (recipients.length === 0) return 0;

  const week = weekToSummarise(nowMs);
  let claim = admin.from("stats_door_controls").update({ weekly_summary_last_week: week.key }).eq("id", 1);
  claim = last === null ? claim.is("weekly_summary_last_week", null) : claim.eq("weekly_summary_last_week", last);
  const { data: won, error: claimError } = await claim.select("id");
  if (claimError) throw claimError;
  if (!won || won.length === 0) return 0;

  const { brand } = await getLayoutSettings();
  const email = weeklySummaryEmail({ siteName: parseAdminSettings(brand).siteName, siteUrl: await siteOrigin() }, figures);
  let sent = 0;
  for (const to of recipients) {
    await deliverEmail(to, email, { kind: "summary" });
    sent += 1;
  }
  return sent;
}
