import type { LiveDisplayView } from "@/lib/assessmentRun";
import { companionMoment } from "@/lib/companionScreen";

// The live check banner (owner approved Dec 2026): while a physiotherapist
// has a guided check open, every patient page carries one teal banner that
// opens the live check. It goes the moment the check ends (the run's display
// row says ended), or a set number of minutes after the booked session's end
// time if nobody ends it -- whichever comes first. The minutes are the
// clinic's (site_settings.live_check_banner_after_minutes, Settings -> Clinic
// -> Booking). Dependency-free so it is tested without rendering.

/** The clinic's default: 10 minutes after the session's end time. */
export const LIVE_CHECK_BANNER_AFTER_DEFAULT = 10;
/** The setting's bounds; 0 hides the banner exactly at the end time. */
export const LIVE_CHECK_BANNER_AFTER_MIN = 0;
export const LIVE_CHECK_BANNER_AFTER_MAX = 60;

/** The booked session the check belongs to, when it was started from one. */
export type LiveCheckSession = { slotTime: string; durationMinutes: number };

export type LiveCheckBanner = {
  /** "Step 8 of 10". */
  progress: string;
  /** "Step down from a stair". */
  title: string;
  /** The session's end time, ISO; null for a check started outside a session. */
  endsAt: string | null;
  /** When the banner goes by itself, ISO; null when only End takes it away. */
  hideAt: string | null;
};

export function isLiveCheckBannerAfterMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LIVE_CHECK_BANNER_AFTER_MIN &&
    value <= LIVE_CHECK_BANNER_AFTER_MAX
  );
}

/** The session's end, in ms; null when the session's time cannot be read. */
export function sessionEndMs(session: LiveCheckSession): number | null {
  const start = Date.parse(session.slotTime);
  if (!Number.isFinite(start) || !Number.isFinite(session.durationMinutes) || session.durationMinutes <= 0) return null;
  return start + session.durationMinutes * 60_000;
}

/**
 * The banner for this moment, or null when there is none: no check, the
 * check ended (or went stale), or the session's end time plus the clinic's
 * minutes has passed. A check with no session (or a session whose time
 * cannot be read) has no end time: only End, or the companion screen's own
 * staleness limit, takes it away.
 */
export function liveCheckBanner(
  view: LiveDisplayView | null,
  nowMs: number,
  session: LiveCheckSession | null,
  afterMinutes: number
): LiveCheckBanner | null {
  const moment = companionMoment(view, nowMs);
  if (moment.kind !== "live") return null;
  const after = isLiveCheckBannerAfterMinutes(afterMinutes) ? afterMinutes : LIVE_CHECK_BANNER_AFTER_DEFAULT;
  const endMs = session ? sessionEndMs(session) : null;
  const hideMs = endMs === null ? null : endMs + after * 60_000;
  if (hideMs !== null && nowMs >= hideMs) return null;
  return {
    progress: moment.view.text.progress,
    title: moment.view.text.title,
    endsAt: endMs === null ? null : new Date(endMs).toISOString(),
    hideAt: hideMs === null ? null : new Date(hideMs).toISOString(),
  };
}

/** The banner's words, fixed here so the screen and the tests agree. */
export const LIVE_CHECK_BANNER_TEXT = {
  heading: "Your guided check is live",
  view: "View",
  endsPrefix: "Session ends",
  endedPrefix: "Session ended",
} as const;

/**
 * The words before the end time: "Session ends" until the end time, then
 * "Session ended" for the clinic's minutes the banner stays after it. Read
 * on staging (Dec 2026), the banner said "Session ends 12:21 pm" at 12:28,
 * a time already gone.
 */
export function liveCheckEndsPrefix(endsAt: string, nowMs: number): string {
  const endMs = Date.parse(endsAt);
  return Number.isFinite(endMs) && nowMs >= endMs ? LIVE_CHECK_BANNER_TEXT.endedPrefix : LIVE_CHECK_BANNER_TEXT.endsPrefix;
}
