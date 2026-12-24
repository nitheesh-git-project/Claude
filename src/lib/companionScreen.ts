import { CLOCK_LABELS, LIVE_PHASES, clockReading, type ClockLabel, type LiveDisplayView } from "@/lib/assessmentRun";
import { PATIENT_PICTURES, type PatientPicture } from "@/lib/sessionProtocols";
import { EXERCISE_PICTURES } from "@/lib/exerciseLibrary";
import type { LiveExerciseDemo } from "@/lib/assessmentRun";

// The patient's companion screen, as functions (Health Profile redesign,
// phase 7b): what the screen is showing at a moment, how the big clock reads,
// and how it corrects for the device's own clock being wrong. The screen
// itself (src/components/patient/session/*) only draws what this returns.
// The server decides every word (assessmentRun.ts buildLiveDisplay); nothing
// here adds text beyond a handful of fixed phrases and picture descriptions.

/** Poll the loader this often while live updates are not reaching the screen. */
export const COMPANION_POLL_MS = 3000;
/** How long to wait for the realtime socket before polling anyway. */
export const COMPANION_REALTIME_GRACE_MS = 4000;
/** "All done" is shown for this long after a run ends, then the screen goes
 *  back to waiting (it must not greet tomorrow's visit with yesterday's end). */
export const ENDED_SCREEN_MAX_AGE_MS = 15 * 60_000;
/** A run nobody has touched for this long is not a run in progress. */
export const LIVE_SCREEN_MAX_AGE_MS = 6 * 60 * 60_000;

export type CompanionMoment =
  | { kind: "waiting" }
  | { kind: "live"; view: LiveDisplayView }
  | { kind: "ended"; view: LiveDisplayView };

export function companionMoment(view: LiveDisplayView | null, nowMs: number): CompanionMoment {
  if (!view) return { kind: "waiting" };
  const age = nowMs - Date.parse(view.updatedAt);
  if (!Number.isFinite(age)) return { kind: "waiting" };
  if (view.ended) return age <= ENDED_SCREEN_MAX_AGE_MS ? { kind: "ended", view } : { kind: "waiting" };
  return age <= LIVE_SCREEN_MAX_AGE_MS ? { kind: "live", view } : { kind: "waiting" };
}

/** How far this device's clock is behind (positive) or ahead (negative) of
 *  the server's, from the loader's `serverNow` and the moment it arrived. */
export function serverOffsetMs(serverNowIso: string, receivedAtMs: number): number {
  const server = Date.parse(serverNowIso);
  return Number.isFinite(server) ? server - receivedAtMs : 0;
}

export type ClockShown = {
  seconds: number;
  text: string;
  label: string;
  tone: "ready" | "go" | "finished";
  /** How much of a countdown is left, 1 to 0; null on a stopwatch. */
  share: number | null;
};

/** "19", "1:05", "1:02:03": a big clock reads as the plainest number it can. */
export function formatClockSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  if (s < 60) return String(s);
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return `${m}:${String(r).padStart(2, "0")}`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/** The clock for a view at `nowMs` on this device, corrected by `offsetMs`.
 *  Never a client-trusted timer: it is a start time and a length the server
 *  wrote, read against server time. Null when the step has no clock. */
export function clockShown(view: LiveDisplayView, nowMs: number, offsetMs: number): ClockShown | null {
  if (!view.clock) return null;
  const seconds = clockReading(view.clock, nowMs + offsetMs);
  const finished = view.clock.mode === "countdown" && seconds === 0 && view.phase === "go";
  return {
    seconds,
    text: formatClockSeconds(seconds),
    label: finished ? "Finished" : view.text.clockLabel ?? (view.clock.mode === "countdown" ? "Time left" : "Time"),
    tone: finished ? "finished" : view.phase === "ready" ? "ready" : "go",
    share: view.clock.mode === "countdown" ? Math.min(1, seconds / view.clock.seconds) : null,
  };
}

/** The clock should tick on screen only while it can change. */
export function clockIsRunning(view: LiveDisplayView, nowMs: number, offsetMs: number): boolean {
  if (!view.clock) return false;
  if (view.clock.mode === "count_up") return true;
  return clockReading(view.clock, nowMs + offsetMs) > 0;
}

export const PICTURE_DESCRIPTIONS: Record<PatientPicture, string> = {
  sitting: "A person sitting upright on a chair",
  standing: "A person standing tall",
  lying: "A person lying on their back",
  chair_stand: "A person standing up from a chair",
  walking: "A person walking",
  balance: "A person standing steadily, with another adult beside them",
  talking: "Two people talking",
  scale_0_10: "A scale from 0, none, to 10, the worst",
  scale_0_4: "A scale from 0, unable, to 4, easy",
};

/** Read one after another, each with one full stop. */
const sentences = (parts: (string | null | undefined)[]) => parts.flatMap((p) => (p ? [/[.?!…]$/.test(p) ? p : `${p}.`] : [])).join(" ");

/** What the screen says to a screen reader when the moment changes. */
export function liveAnnouncement(moment: CompanionMoment, unreadable = false): string {
  if (showsUnreadable(moment, unreadable)) return `${UNREADABLE_TEXT.title}. ${UNREADABLE_TEXT.line}`;
  if (moment.kind === "waiting") return "Waiting for your physiotherapist.";
  const t = moment.view.text;
  if (t.exercise) {
    const steps = moment.view.phase === "demo" ? t.exercise.steps.map((s, i) => `${i + 1}. ${s}`) : [];
    return sentences([t.exercise.counter, t.title, t.line, ...steps, t.sub]);
  }
  return sentences([t.progress, t.title, t.line, t.sub]);
}

/** The screen has nothing it can draw because the read failed (or the row did
 *  not pass the patient-safe whitelist). "Waiting for your physiotherapist"
 *  would be a claim we cannot make, so this says what is true, calmly. */
export const UNREADABLE_TEXT = {
  title: "We couldn't load your screen",
  line: "Trying again…",
  calm: "You do not need to do anything. This screen will keep trying by itself.",
} as const;

/** Whether the screen shows the "couldn't load" state: only when there is no
 *  live check to draw. A fresh live view that is already on screen is not
 *  taken away by a later failed read. */
export function showsUnreadable(moment: CompanionMoment, unreadable: boolean): boolean {
  return unreadable && moment.kind !== "live";
}

/** The waiting screen (P4): two lines. The second is the one thing not to
 *  do for a patient whose video call is on their phone and who has this open
 *  on a second device: close the call. */
export const WAITING_TEXT = {
  title: "Your physiotherapist will start soon",
  keepCallOpen: "Keep your video call open.",
} as const;

/** The second-screen help under the live check on a phone
 *  (BiggerScreenHelp). Written for the patient who has one device: it must
 *  never read as a task they cannot do, so it stays folded behind "Use a
 *  bigger screen". The banner that brings them here is liveCheckBanner.ts. */
export const SECOND_SCREEN_HELP = {
  bigger: "Use a bigger screen",
  twoDevices:
    "Open this on a laptop, tablet or TV and keep your video call on your phone. Only one device? That's fine \u2014 your physiotherapist will talk you through it.",
  scan: "Scan with the other device, or type the short link there.",
} as const;

/** Where the short link lands: a plain redirect to the companion screen
 *  (src/app/screen/page.tsx), short enough to type on a TV. */
export const COMPANION_SHORT_PATH = "/screen";

/** The short link as typed ("moverestore.in/screen") and as scanned
 *  ("https://moverestore.in/screen") for a site origin, or null when the
 *  origin cannot be read. */
export function companionShortLink(origin: string): { display: string; href: string } | null {
  try {
    const url = new URL(COMPANION_SHORT_PATH, origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { display: `${url.host}${url.pathname}`, href: url.toString() };
  } catch {
    return null;
  }
}

// --- Reading what the poll route sends ------------------------------------------------------------------

const isText = (v: unknown): v is string => typeof v === "string";

/** "Exercise 2 of 4", the only counter the server writes. */
const EXERCISE_COUNTER_RE = /^Exercise ([1-9]\d?) of ([1-9]\d?)$/;

/**
 * The exercise a Home exercises display carries (phase 7d): the library's
 * key, one of its 36 pictures, one to five short step lines and the
 * "Exercise n of N" counter. Exactly that shape or null -- a view whose
 * exercise cannot be vouched for is not drawn at all.
 */
export function asLiveExerciseDemo(raw: unknown): LiveExerciseDemo | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  if (Object.keys(e).some((k) => !["key", "picture", "steps", "counter"].includes(k))) return null;
  if (!isText(e.key) || !isText(e.counter) || !isText(e.picture)) return null;
  if (!(EXERCISE_PICTURES as readonly string[]).includes(e.picture)) return null;
  const m = EXERCISE_COUNTER_RE.exec(e.counter);
  if (!m || Number(m[1]) > Number(m[2])) return null;
  if (!Array.isArray(e.steps) || e.steps.length < 1 || e.steps.length > 5 || !e.steps.every((s) => isText(s) && s.length > 0 && s.length <= 140)) return null;
  return { key: e.key, picture: e.picture as LiveExerciseDemo["picture"], steps: [...(e.steps as string[])], counter: e.counter };
}

/**
 * The shape of a display view that came over the wire (the poll route sends
 * the view the server already checked against the patient-safe whitelist).
 * Anything that is not exactly that shape is null: the screen keeps what it
 * has rather than draw something it cannot vouch for.
 */
export function asLiveDisplayView(raw: unknown): LiveDisplayView | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  const text = v.text as Record<string, unknown> | null;
  if (!isText(v.runId) || !isText(v.stepId) || !isText(v.updatedAt) || typeof v.ended !== "boolean") return null;
  if (!(LIVE_PHASES as readonly unknown[]).includes(v.phase)) return null;
  if (typeof text !== "object" || text === null) return null;
  if (!isText(text.progress) || !isText(text.title) || !isText(text.line) || !isText(text.picture)) return null;
  if (text.sub !== undefined && !isText(text.sub)) return null;
  if (text.clockLabel !== undefined && !isText(text.clockLabel)) return null;
  let clock: LiveDisplayView["clock"] = null;
  if (v.clock !== null && v.clock !== undefined) {
    const c = v.clock as Record<string, unknown>;
    if (!isText(c.startedAt) || !Number.isFinite(Date.parse(c.startedAt))) return null;
    if (c.mode === "countdown" && typeof c.seconds === "number" && c.seconds > 0) clock = { mode: "countdown", seconds: c.seconds, startedAt: c.startedAt };
    else if (c.mode === "count_up") clock = { mode: "count_up", startedAt: c.startedAt };
    else return null;
  }
  if (!(PATIENT_PICTURES as readonly string[]).includes(text.picture)) return null;
  const exercise = text.exercise === undefined ? undefined : asLiveExerciseDemo(text.exercise);
  if (exercise === null) return null;
  if (text.clockLabel !== undefined && !(CLOCK_LABELS as readonly string[]).includes(text.clockLabel as string)) return null;
  return {
    runId: v.runId,
    stepId: v.stepId,
    phase: v.phase as LiveDisplayView["phase"],
    clock,
    text: {
      progress: text.progress,
      title: text.title,
      line: text.line,
      picture: text.picture as PatientPicture,
      ...(isText(text.sub) ? { sub: text.sub } : {}),
      ...(isText(text.clockLabel) ? { clockLabel: text.clockLabel as ClockLabel } : {}),
      ...(exercise ? { exercise } : {}),
    },
    ended: v.ended,
    updatedAt: v.updatedAt,
  };
}

// --- Is the patient's screen open? (E12) ----------------------------------------------------------------

/** How often an open companion screen tells the server it is there, even when
 *  realtime is delivering everything (the poll route records it). */
export const COMPANION_HEARTBEAT_MS = 20_000;
/** A heartbeat older than this means the screen is not open (any more). */
export const COMPANION_SEEN_FRESH_MS = 45_000;

export type CompanionSeen = "open" | "not_yet" | "unknown";

/**
 * Whether the patient's screen is open now, from the last time it fetched
 * its display during this run (`assessment_companion_seen`) read against
 * the server's clock. "unknown" when the read failed or the table is not
 * there: "we couldn't check" is never "not open".
 */
export function companionSeenState(read: { status: "ok"; seenAt: string | null; serverNow: string } | { status: "unknown" }): CompanionSeen {
  if (read.status !== "ok") return "unknown";
  if (!read.seenAt) return "not_yet";
  const seen = Date.parse(read.seenAt);
  const now = Date.parse(read.serverNow);
  if (!Number.isFinite(seen) || !Number.isFinite(now)) return "unknown";
  return now - seen <= COMPANION_SEEN_FRESH_MS ? "open" : "not_yet";
}

/** The cockpit's words for it, with the patient's first name. */
export function companionSeenLabel(state: CompanionSeen, firstName: string): string {
  if (state === "open") return `Open on ${firstName}'s side`;
  if (state === "not_yet") return `Not open on ${firstName}'s side yet`;
  return `Couldn't check ${firstName}'s side`;
}

/** What the physiotherapist reads aloud to get the screen open (the Start
 *  panel's step 0): the short link, signed in as themselves, call kept open. */
/**
 * The message the therapist sends with one tap (share sheet, WhatsApp, or
 * pasted into the call's chat): the link the patient taps, and nothing about
 * their health - a message can be forwarded or read on a shared phone.
 */
export function shareScreenMessage(firstName: string, href: string): string {
  const name = firstName.trim();
  return `${name ? `Hi ${name}, to` : "To"} follow today's check on a bigger screen, open ${href} and sign in. Keep our call open on your phone.`;
}

/** WhatsApp's own "send this text" link; the therapist picks the chat. */
export function whatsAppShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function shareScreenScript(shortLink: string): string {
  return `Please open ${shortLink} on a laptop, tablet or TV, signed in as you, and keep this call open. It follows me, so there's nothing to press.`;
}
