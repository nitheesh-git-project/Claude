import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { parseStatsDoorRow, STATS_DOOR_SELECT, statsDoorNotSetUp, type StatsDoorControls } from "@/lib/statsDoor";
import { statsDoorPassValid } from "@/lib/statsDoorSecret";

// The stats door's one row, read on its own and only with the service role
// (it holds the identity's hash and the pass-signing key). Unlike phone
// sign-in, there is no "missing table means off" here: a door that cannot
// read its own settings cannot tell a right identity from a wrong one, so
// every failure is "unreadable" and every caller shows "we couldn't check".

export type StatsDoorRead = { status: "ok"; controls: StatsDoorControls } | { status: "unreadable" };

export async function loadStatsDoorControls(admin: ReturnType<typeof createAdminClient>): Promise<StatsDoorRead> {
  try {
    const { data, error } = await admin.from("stats_door_controls").select(STATS_DOOR_SELECT).eq("id", 1).maybeSingle();
    if (error) return { status: "unreadable" };
    const controls = parseStatsDoorRow(data);
    return controls ? { status: "ok", controls } : { status: "unreadable" };
  } catch {
    return { status: "unreadable" };
  }
}

/** Wrong tries from one caller inside the window, as epoch milliseconds; null when unreadable. */
export async function loadRecentWrongTries(
  admin: ReturnType<typeof createAdminClient>,
  callerHash: string,
  sinceMs: number,
  limit: number
): Promise<number[] | null> {
  try {
    const { data, error } = await admin
      .from("stats_door_attempts")
      .select("created_at")
      .eq("caller_hash", callerHash)
      .eq("ok", false)
      .gt("created_at", new Date(sinceMs).toISOString())
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return null;
    return (data ?? []).map((row) => Date.parse(row.created_at as string)).filter((at) => Number.isFinite(at));
  } catch {
    return null;
  }
}

/** Wrong tries at the door in the last day, for the admin screen; null when unreadable. */
export async function countWrongTriesToday(admin: ReturnType<typeof createAdminClient>, nowMs: number): Promise<number | null> {
  try {
    const { count, error } = await admin
      .from("stats_door_attempts")
      .select("id", { count: "exact", head: true })
      .eq("ok", false)
      .gt("created_at", new Date(nowMs - 24 * 60 * 60_000).toISOString());
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

/**
 * Whether the signed-in viewer may pass a door that also asks for an admin
 * sign-in: an active admin who can open Money, since the stats page shows
 * the clinic's figures. Any failure is "no" -- this only ever narrows who
 * gets in, and the callers answer a "no" with a plain 404.
 */
export async function statsDoorAdminAllowed(): Promise<boolean> {
  try {
    const { getAdminContext } = await import("@/lib/supabase/requireAdmin");
    const { scopeCanOpen } = await import("@/lib/adminScope");
    const context = await getAdminContext();
    return !!context && scopeCanOpen(context.scope, "money");
  } catch {
    return false;
  }
}

/**
 * Whether a request behind the stats page may read its figures: the same
 * four gates the page applies, as an answer a route handler can return.
 * 503 when the door's row cannot be read or the live door is not set up
 * (we couldn't check, not "no"), 404 when the door also asks for an admin
 * sign-in this viewer does not have (it says nothing about who it is for),
 * 401 with no valid pass.
 */
export type StatsDoorCheck =
  | { ok: true; controls: StatsDoorControls }
  | { ok: false; status: 401 | 404 | 503; error: string };

export async function checkStatsDoorPass(
  admin: ReturnType<typeof createAdminClient>,
  pass: string | undefined,
  nowMs: number
): Promise<StatsDoorCheck> {
  const read = await loadStatsDoorControls(admin);
  if (read.status !== "ok") return { ok: false, status: 503, error: "We couldn't check your pass just now. Please try again." };
  const { controls } = read;
  if (controls.requireAdmin && !(await statsDoorAdminAllowed())) return { ok: false, status: 404, error: "Not found" };
  if (statsDoorNotSetUp(controls.identitySet, process.env.VERCEL_ENV)) {
    return { ok: false, status: 503, error: "This door isn't set up yet." };
  }
  if (!statsDoorPassValid(pass, controls.cookieKey, nowMs)) {
    return { ok: false, status: 401, error: "Your pass to the stats page has ended. Open the page again." };
  }
  return { ok: true, controls };
}
