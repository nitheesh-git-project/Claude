import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { overdueCutoffIso } from "@/lib/healthProfileReviews";
import { deliverEmail } from "@/lib/emailServer";
import { healthProfileReviewReminderEmail } from "@/lib/staffEmails";

// The maintenance sweep's Health Profile step (maintenanceSweep.ts): the first
// time a pending change or access request waits longer than the clinic's own
// limit (site_settings.health_profile_review_wait_days), it is stamped and the
// clinic's contact address gets ONE email for the whole batch.
//
// Once: the claim is a single conditional UPDATE ("escalated_at is null"), so
// the dashboard's run racing the schedule cannot both announce the same row --
// only the run whose UPDATE returned the row counts it. A skipped or failed
// email keeps the stamp, the same choice appointment_emails makes: switching
// emails on later does not mail old rows. The overdue colour, the count on
// admin Home and the review queue itself do not depend on the email.

type AdminClient = ReturnType<typeof createAdminClient>;

export async function escalateStaleHealthProfileReviews(
  admin: AdminClient,
  nowMs: number = Date.now()
): Promise<{ changes: number; accessRequests: number }> {
  const { data, error: readError } = await admin
    .from("site_settings")
    .select(SITE_SETTINGS_SELECT)
    .maybeSingle();
  // An unreadable setting is "we couldn't check": do nothing this run rather
  // than escalate against the default.
  if (readError || !data) throw readError ?? new Error("site_settings unreadable");
  const settings = parseAdminSettings(data);
  const cutoff = overdueCutoffIso(nowMs, settings.healthProfileReviewWaitDays);
  const stamp = new Date(nowMs).toISOString();

  const { data: changes, error: changesError } = await admin
    .from("condition_change_requests")
    .update({ escalated_at: stamp })
    .eq("status", "pending")
    .is("escalated_at", null)
    .lte("created_at", cutoff)
    .select("id");
  if (changesError) throw changesError;

  const { data: access, error: accessError } = await admin
    .from("condition_access_grants")
    .update({ escalated_at: stamp })
    .eq("status", "requested")
    .is("escalated_at", null)
    .lte("requested_at", cutoff)
    .select("id");
  if (accessError) throw accessError;

  const counts = { changes: changes?.length ?? 0, accessRequests: access?.length ?? 0 };
  if (counts.changes + counts.accessRequests === 0) return counts;

  const to = settings.contactEmail.trim();
  if (to) {
    await deliverEmail(
      to,
      healthProfileReviewReminderEmail(
        { siteName: settings.siteName, siteUrl: "" },
        { ...counts, waitDays: settings.healthProfileReviewWaitDays }
      ),
      { kind: "staff" }
    );
  }
  return counts;
}
