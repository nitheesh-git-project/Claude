import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit, requestIdentifier } from "@/lib/rateLimitServer";
import {
  STATS_DOOR_COOKIE,
  STATS_DOOR_NOT_SET_UP_TEXT,
  STATS_DOOR_PASS_HOURS,
  STATS_NAMES_COOKIE,
  normalizeStatsDoorIdentity,
  statsDoorNotSetUp,
  statsDoorPause,
} from "@/lib/statsDoor";
import { signStatsDoorPass, statsDoorCallerHash, statsDoorIdentityMatches } from "@/lib/statsDoorSecret";
import { loadRecentWrongTries, loadStatsDoorControls, statsDoorAdminAllowed } from "@/lib/statsDoorServer";

// The stats page door (/stats). Rules in src/lib/statsDoor.ts.
//
// POST { identity } ->
//   200 { ok: true, okText }                      right; sets the door pass cookie
//   400 { code: "empty" }                         nothing typed
//   403 { code: "wrong", error, triesLeft }       the door's own words for a wrong identity
//   404                                           the door also asks for an admin sign-in and this viewer has none
//   429 { code: "paused", retryAfterSeconds }     too many wrong tries from this address
//   503 { code: "not_set_up", error }             the live site, before an admin has set an identity
//                                                 of their own: the placeholder is refused, nothing counted
//   503 { code: "unavailable" }                   we couldn't check -- never reported as wrong
// DELETE -> 200, clears the pass ("Close the door" on the stats page), and
//           any "names shown" pass with it.
//
// Every try is written to stats_door_attempts before it is answered. The
// pause is counted from that table, so a try that cannot be written is
// refused with a 503 rather than let through uncounted.

const UNAVAILABLE = "We couldn't check that just now. Nothing was counted - please try again in a moment.";

function unavailable() {
  return NextResponse.json({ code: "unavailable", error: UNAVAILABLE }, { status: 503 });
}

export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit(request, "statsDoor");
  if (limited) return limited;

  const { data: body, error: parseError } = await parseJsonBody<{ identity?: unknown }>(request);
  if (parseError) return parseError;

  const admin = createAdminClient();
  const read = await loadStatsDoorControls(admin);
  if (read.status !== "ok") return unavailable();
  const controls = read.controls;

  if (controls.requireAdmin && !(await statsDoorAdminAllowed())) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // The live site never opens for the placeholder (statsDoor.ts). Nothing is
  // checked, so nothing is counted.
  if (statsDoorNotSetUp(controls.identitySet, process.env.VERCEL_ENV)) {
    return NextResponse.json({ code: "not_set_up", error: STATS_DOOR_NOT_SET_UP_TEXT }, { status: 503 });
  }

  const typed = normalizeStatsDoorIdentity(body.identity);
  if (!typed) return NextResponse.json({ code: "empty", error: "Type your identity first." }, { status: 400 });

  const nowMs = Date.now();
  const callerHash = statsDoorCallerHash(requestIdentifier(request));
  const wrongTries = await loadRecentWrongTries(admin, callerHash, nowMs - controls.pauseMinutes * 60_000, controls.maxTries);
  if (wrongTries === null) return unavailable();

  const before = statsDoorPause(wrongTries, nowMs, controls.maxTries, controls.pauseMinutes);
  if (before.paused) {
    return NextResponse.json(
      { code: "paused", error: "Too many tries.", retryAfterSeconds: before.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(before.retryAfterSeconds) } }
    );
  }

  const ok = statsDoorIdentityMatches(typed, controls);
  const { error: logError } = await admin.from("stats_door_attempts").insert({ caller_hash: callerHash, ok });
  if (logError) {
    console.error("stats-door: could not record a try, refusing it", logError.message);
    return unavailable();
  }

  if (!ok) {
    const after = statsDoorPause([...wrongTries, nowMs], nowMs, controls.maxTries, controls.pauseMinutes);
    if (after.paused) {
      return NextResponse.json(
        { code: "paused", error: controls.copy.wrongText, retryAfterSeconds: after.retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(after.retryAfterSeconds) } }
      );
    }
    return NextResponse.json({ code: "wrong", error: controls.copy.wrongText, triesLeft: after.triesLeft }, { status: 403 });
  }

  const response = NextResponse.json({ ok: true, okText: controls.copy.okText });
  response.cookies.set(STATS_DOOR_COOKIE, signStatsDoorPass(nowMs + STATS_DOOR_PASS_HOURS * 3_600_000, controls.cookieKey), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: STATS_DOOR_PASS_HOURS * 3600,
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  const gone = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 0 };
  response.cookies.set(STATS_DOOR_COOKIE, "", gone);
  // Closing the door also hides any names shown behind it.
  response.cookies.set(STATS_NAMES_COOKIE, "", gone);
  return response;
}
