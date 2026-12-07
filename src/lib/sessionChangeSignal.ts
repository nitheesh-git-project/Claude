/**
 * "This session is finished" - told to every dashboard on this device.
 *
 * A therapist finishes a session from the guided check, a session card or a
 * dialog, then goes back to Home. Home they return to is often the copy the
 * browser kept (the Back button, the router's own cache, a phone restoring
 * the tab), drawn before the session closed - so "Next up" still offered the
 * session that had just been completed, Done button and all.
 *
 * The fix does not depend on clocks (a phone's and the server's disagree):
 * the device keeps the ids of sessions it closed, and a dashboard that is
 * showing any of them as still open re-reads itself. Exact, and silent when
 * nothing is stale. Dependency-free so it is tested without rendering.
 */

export const FINISHED_SESSIONS_KEY = "mr.finishedSessions";
/** Long enough to cover a working day of Back buttons; then forgotten. */
export const FINISHED_SESSIONS_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_KEPT = 50;

export type FinishedSessions = Record<string, number>;

export function parseFinishedSessions(raw: string | null, nowMs: number): FinishedSessions {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: FinishedSessions = {};
  for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof at === "number" && nowMs - at < FINISHED_SESSIONS_TTL_MS) out[id] = at;
  }
  return out;
}

/** The stored value after closing one more session (newest kept, oldest dropped). */
export function withFinishedSession(current: FinishedSessions, appointmentId: string, nowMs: number): FinishedSessions {
  const next = { ...current, [appointmentId]: nowMs };
  const ids = Object.keys(next).sort((a, b) => next[b] - next[a]).slice(0, MAX_KEPT);
  return Object.fromEntries(ids.map((id) => [id, next[id]]));
}

/** Whether a page that shows these sessions as still open is out of date. */
export function showsFinishedAsOpen(openIds: readonly string[], finished: FinishedSessions): boolean {
  return openIds.some((id) => id in finished);
}

/** Records on this device that a session was closed. Never throws. */
export function recordFinishedSession(appointmentId: string): void {
  if (typeof window === "undefined") return;
  try {
    const now = Date.now();
    const current = parseFinishedSessions(window.localStorage.getItem(FINISHED_SESSIONS_KEY), now);
    window.localStorage.setItem(FINISHED_SESSIONS_KEY, JSON.stringify(withFinishedSession(current, appointmentId, now)));
  } catch {
    // Storage refused: the realtime badge and the next load still catch up.
  }
}
