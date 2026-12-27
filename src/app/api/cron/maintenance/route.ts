import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { refuseUnlessCron } from "@/lib/cronAuth";
import { runMaintenanceSweep } from "@/lib/maintenanceSweep";
import { checkInMaintenance, failedSteps, reportOpsFailure } from "@/lib/opsAlert";

// The scheduled half of the housekeeping (see src/lib/maintenanceSweep.ts),
// called every 30 minutes by pg_cron in the database (`maintenance-sweep` ->
// call_maintenance_sweep() in supabase/schema.sql) and, as a backup, by
// .github/workflows/maintenance.yml. Authenticated by a shared
// secret in `CRON_SECRET`, sent as a bearer token -- there is no user here.
// Unset, the route refuses with 503 so a missing configuration reads as "not
// set up" rather than as a working schedule. Responses name which steps
// ran and nothing else.
//
// Every run checks in with Sentry Crons (src/lib/opsAlert.ts), so the owner
// is emailed when the timer stops or a step fails. pg_cron alone cannot
// tell: it records the HTTP call as sent, not what the route answered.
export async function POST(request: NextRequest) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;

  const steps = await runMaintenanceSweep(createAdminClient());
  const failures = failedSteps(steps);
  const failed = failures.length > 0;
  for (const step of failures) await reportOpsFailure("maintenance", step);
  await checkInMaintenance(failed ? "error" : "ok");
  return NextResponse.json({ ok: !failed, steps }, { status: failed ? 500 : 200 });
}
