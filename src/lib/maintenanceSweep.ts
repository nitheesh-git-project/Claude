import type { createAdminClient } from "@/lib/supabase/admin";
import { retryDueMeetAccess, retryDueMeetSyncs } from "@/lib/retryDueMeetSyncs";
import { runRiskSweep } from "@/lib/riskDetectors";
import { TEMP_PASSWORD_VISIBLE_DAYS } from "@/lib/tempPassword";
import { expireDuePackagePurchases } from "@/lib/expirePackagePurchases";
import { expireDueHomeVisitPurchases } from "@/lib/expireHomeVisitPurchases";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { sendDueBookingReminders } from "@/lib/bookingReminders";
import { refreshExchangeRatesIfDue } from "@/lib/exchangeRateRefresh";
import { sendPartnerReferralUpdates, sendPartnerStatements } from "@/lib/partnerUpdatesServer";
import { sendWeeklyStatsSummary } from "@/lib/statsWeeklyServer";

/**
 * The housekeeping this deployment runs: programme expiry, Calendar/Meet retries, opening
 * Meet waiting rooms, the risk scan, the credential purge, old website visits, removing abandoned
 * booking accounts, the session reminder emails, the partner-hospital
 * updates and monthly statement, and the daily exchange-rate refresh.
 *
 * It used to run only from the admin dashboard's `after()`, so a failed
 * Meet link waited for somebody to open the back office -- overnight, at a
 * weekend, never. It now also runs from `/api/cron/maintenance` on a
 * schedule (pg_cron's `maintenance-sweep` job at the end of
 * supabase/schema.sql, with `.github/workflows/maintenance.yml` as a backup),
 * and the dashboard keeps
 * calling it too. Every step is idempotent and bounded, so the two meeting
 * costs nothing; each step's failure is contained so the next still runs.
 */
export async function runMaintenanceSweep(
  admin: ReturnType<typeof createAdminClient>
): Promise<Record<string, "ok" | "failed">> {
  const steps: [string, () => Promise<unknown>][] = [
    // Programme expiry runs on every dashboard read too; here it also runs
    // when nobody is looking, so a lapsed programme stops reading active.
    ["packageExpiry", () => expireDuePackagePurchases(admin)],
    ["homeVisitExpiry", () => expireDueHomeVisitPurchases(admin)],
    ["meetSync", () => retryDueMeetSyncs(admin)],
    ["meetAccess", () => retryDueMeetAccess(admin)],
    ["riskSweep", () => runRiskSweep(admin)],
    [
      "tempPasswordPurge",
      async () => {
        const { error } = await admin.rpc("purge_expired_temp_passwords", {
          p_older_than_days: TEMP_PASSWORD_VISIBLE_DAYS,
        });
        if (error) throw error;
      },
    ],
    [
      // Website visits are kept 90 days, as the Cookie policy says.
      "oldVisits",
      async () => {
        const { error } = await admin.rpc("purge_old_site_visits");
        if (error) throw error;
      },
    ],
    [
      // A booking-wizard account that never paid and never used up its
      // payment tries, older than the admin's window, is deleted with its
      // unpaid draft. The function re-checks every condition itself and
      // never touches a /patient/register signup (see schema.sql).
      "abandonedBookingAccounts",
      async () => {
        const { data, error: readError } = await admin
          .from("site_settings")
          .select(SITE_SETTINGS_SELECT)
          .maybeSingle();
        // A setting that could not be read is not a reason to delete with
        // the defaults: skip this run.
        if (readError || !data) throw readError ?? new Error("site_settings unreadable");
        const settings = parseAdminSettings(data);
        const { error } = await admin.rpc("purge_abandoned_booking_accounts", {
          p_days: settings.abandonedBookingAccountDays,
          p_try_limit: settings.paymentTriesBeforeAccess,
        });
        if (error) throw error;
      },
    ],
    // The day-before and hour-before reminder emails, once each per session
    // (bookingReminders.ts); the switches on Settings -> Emails decide
    // whether they actually go out.
    ["bookingReminders", () => sendDueBookingReminders(admin)],
    // Partner hospitals hear when a referral moves on, and get last month's
    // counts once (partnerUpdatesServer.ts); "Hospital partner updates" on
    // Settings -> Emails switches both off.
    ["partnerReferralUpdates", () => sendPartnerReferralUpdates(admin)],
    ["partnerStatements", () => sendPartnerStatements(admin)],
    // The stats page's weekly summary, once a week from Monday 8 AM IST, to
    // the admins chosen for it (statsWeeklyServer.ts).
    ["weeklyStatsSummary", () => sendWeeklyStatsSummary(admin)],
    // Exchange rates, once a day (exchangeRatePlan.ts): a switched-on
    // country whose rate moved more than 10% keeps its current rate and the
    // new one waits on admin Home, so nothing here can move a charge far
    // without a person looking.
    ["exchangeRates", () => refreshExchangeRatesIfDue(admin, Date.now())],
  ];
  const result: Record<string, "ok" | "failed"> = {};
  for (const [name, run] of steps) {
    try {
      await run();
      result[name] = "ok";
    } catch (err) {
      console.error(`maintenance sweep: ${name} failed`, err);
      result[name] = "failed";
    }
  }
  return result;
}
