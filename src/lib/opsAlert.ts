// Tells the owner when something nobody is watching has failed.
//
// Two kinds of failure have no screen and no person on the other end: a
// Razorpay webhook the app could not apply (Razorpay retries, then gives up
// quietly), and a maintenance sweep step that threw (the route answers 500 to
// pg_cron, which records the HTTP call as "succeeded" because it was sent).
// Neither throws out of its route, so Sentry's automatic capture never sees
// them. These helpers report them explicitly.
//
// Privacy (docs/rules/ops-security.md, "Error monitoring"): only fixed area and
// step names are sent. Never an id, an amount, an email or an error message
// from the database -- those can carry a patient's details. The person who
// gets the alert looks up the detail in the app or the Vercel log.
import * as Sentry from "@sentry/nextjs";

/** The Sentry Crons monitor for the 30-minute maintenance sweep. */
export const MAINTENANCE_MONITOR_SLUG = "maintenance-sweep";

/** Matches pg_cron's `maintenance-sweep` schedule in supabase/schema.sql. */
export const MAINTENANCE_MONITOR_CONFIG = {
  schedule: { type: "crontab" as const, value: "*/30 * * * *" },
  // Alert once a run is 15 minutes late, i.e. one run missed outright.
  checkinMargin: 15,
  maxRuntime: 5,
  timezone: "Etc/UTC",
};

/** The names of the steps that failed, in their original order. */
export function failedSteps(steps: Record<string, "ok" | "failed">): string[] {
  return Object.entries(steps)
    .filter(([, outcome]) => outcome === "failed")
    .map(([name]) => name);
}

/**
 * One Sentry issue per area and step: the fingerprint groups repeats, so a
 * webhook failing on every retry is one issue with a count, not one email per
 * attempt. Awaits the flush so the event leaves before a serverless function
 * is frozen; only called on a failure path, so the wait is never on a happy
 * request.
 */
export async function reportOpsFailure(area: "razorpay-webhook" | "maintenance", step: string): Promise<void> {
  try {
    Sentry.captureMessage(`${area}: ${step} failed`, {
      level: "error",
      tags: { area, step },
      fingerprint: ["ops-failure", area, step],
    });
    await Sentry.flush(2000);
  } catch {
    // Monitoring must never turn a handled failure into an unhandled one.
  }
}

/**
 * A check-in for the maintenance sweep. Sentry raises an alert when a
 * check-in is missed (the timer stopped) or reports an error (a step failed).
 * Both pg_cron and the GitHub backup timer call the route; an extra check-in
 * is harmless, a missing one is the point.
 */
export async function checkInMaintenance(status: "ok" | "error"): Promise<void> {
  try {
    Sentry.captureCheckIn(
      { monitorSlug: MAINTENANCE_MONITOR_SLUG, status },
      MAINTENANCE_MONITOR_CONFIG
    );
    await Sentry.flush(2000);
  } catch {
    // Same as above: never let monitoring break the sweep's own response.
  }
}
