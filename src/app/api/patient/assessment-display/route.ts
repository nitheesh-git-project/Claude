import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isPatientProfile, isProfileActive, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { loadLiveDisplay, recordCompanionSeen } from "@/lib/assessmentRunServer";
import { createAdminClient } from "@/lib/supabase/admin";

// The patient's companion screen asking for what to show (Health Profile
// redesign, phase 7b): the fallback the screen polls every three seconds when
// the realtime socket is not reaching it. It is the same read the page makes
// on load (`loadLiveDisplay`), with the patient's OWN row-level-scoped client:
// `assessment_live_display_select_own` is the gate, so this can only ever
// answer with the signed-in patient's own display row, and that row passed the
// patient-safe whitelist (`validateLiveDisplay`) on the way out. No run, no
// event and no result is reachable from here. A row that fails the whitelist
// is "unreadable" (503), never a partial screen.
//
// It is also the screen's heartbeat (E12): while a run is live, a successful
// read records `assessment_companion_seen.last_seen_at` for that run with the
// service role (after the checks above, for the patient's own row only,
// written about once in ten seconds), so the cockpit can say "Open on
// <name>'s side" honestly. Best effort: a database without the table or a
// failed write never changes this answer.
//
// Response: 200 { display: LiveDisplayView | null, serverNow: string }
//           401 not signed in, 403 not an active patient,
//           429 rate limited (the screen keeps what it has and tries again),
//           503 a check that could not be run (the screen says nothing new).
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const active = await isProfileActive(user.id);
  if (active === null) return profileCheckUnavailable();
  if (!active) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  const isPatient = await isPatientProfile(user.id);
  if (isPatient === null) return profileCheckUnavailable();
  if (!isPatient) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const limited = await enforceRateLimit(request, "assessmentDisplayRead", { identifier: user.id });
  if (limited) return limited;

  const read = await loadLiveDisplay(supabase, user.id);
  if (read.status !== "ok") {
    return NextResponse.json({ error: "We couldn't check the screen just now." }, { status: 503 });
  }
  if (read.display) await recordCompanionSeen(createAdminClient(), read.display, user.id, Date.now());
  return NextResponse.json({ display: read.display, serverNow: read.serverNow }, { headers: { "Cache-Control": "no-store" } });
}
