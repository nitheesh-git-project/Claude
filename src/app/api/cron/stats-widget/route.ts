import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { refuseUnlessCron } from "@/lib/cronAuth";
import { reportOpsFailure } from "@/lib/opsAlert";
import { writeStatsWidget } from "@/lib/statsWidgetServer";

// Refreshes the owner's phone widget: today's totals, written to their private
// Google Sheet (src/lib/statsWidgetServer.ts). Called every 5 minutes by
// pg_cron (`stats-widget` -> call_stats_widget() at the end of
// supabase/schema.sql) with the shared CRON_SECRET as a bearer token.
//
//   200 { ok: true, state: "written" | "not-set-up" }
//   403 no or a wrong secret   500 the sheet could not be written   503 no CRON_SECRET here
//
// The answer never carries a figure. A failed write leaves the last one in the
// sheet with its own time on it, and the next run is five minutes away.
export async function POST(request: NextRequest) {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  try {
    return NextResponse.json({ ok: true, state: await writeStatsWidget(createAdminClient()) });
  } catch (error) {
    console.error("stats widget: the sheet could not be written:", error instanceof Error ? error.message : error);
    await reportOpsFailure("maintenance", "statsWidget");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
