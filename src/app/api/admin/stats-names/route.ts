import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { STATS_DOOR_COOKIE, STATS_NAMES_COOKIE, STATS_NAMES_MINUTES } from "@/lib/statsDoor";
import { signStatsNamesPass, statsDoorPassValid } from "@/lib/statsDoorSecret";
import { loadStatsDoorControls } from "@/lib/statsDoorServer";
import { isBentoWidgetId } from "@/lib/statsBento";

// "Show names" on the stats page (/stats). "people" scope: the names are
// the people's. The stats page shows initials until this has been called.
//
// POST { from?: <widget id> } ->
//   200 { ok: true, until }          names shown to this admin, in this browser, until `until`
//   403                              not an admin who can manage People, or no door pass
//   503                              the door's settings or the log could not be read or
//                                    written: names stay hidden
// DELETE -> 200, hides them again.
//
// Every reveal is written to admin_activity_log (append-only by trigger)
// BEFORE the pass is given, and a reveal that cannot be written is refused:
// a name shown with no record of who asked is the one outcome this must not
// produce. The pass names the admin and is signed with the door's own key,
// so changing the door's identity also ends every reveal, and the page shows
// names only while that same admin is still signed in.

const COOKIE = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;

  const admin = createAdminClient();
  const read = await loadStatsDoorControls(admin);
  if (read.status !== "ok") {
    return NextResponse.json({ error: "We couldn't check that just now. Names stay hidden - please try again." }, { status: 503 });
  }
  const nowMs = Date.now();
  if (!statsDoorPassValid(request.cookies.get(STATS_DOOR_COOKIE)?.value, read.controls.cookieKey, nowMs)) {
    return NextResponse.json({ error: "Open the stats page first." }, { status: 403 });
  }

  const from = isBentoWidgetId(body.from) ? body.from : "page";
  const logged = await recordAdminActivity(admin, adminUser.id, {
    action: "stats.names_revealed",
    targetLabel: "Stats page",
    details: { minutes: STATS_NAMES_MINUTES, from },
  });
  if (!logged) {
    return NextResponse.json({ error: "We couldn't record this, so names stay hidden. Please try again." }, { status: 503 });
  }

  const expiresAtMs = nowMs + STATS_NAMES_MINUTES * 60_000;
  const response = NextResponse.json({ ok: true, until: new Date(expiresAtMs).toISOString() });
  response.cookies.set(STATS_NAMES_COOKIE, signStatsNamesPass(adminUser.id, expiresAtMs, read.controls.cookieKey), {
    ...COOKIE,
    maxAge: STATS_NAMES_MINUTES * 60,
  });
  return response;
}

// Hiding needs no permission: it only takes the pass away.
export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(STATS_NAMES_COOKIE, "", { ...COOKIE, maxAge: 0 });
  return response;
}
