// The stats page door (/stats): one field, "Type in your identity". The right
// identity opens the stats page on this browser; a wrong one says "No such
// identity." and counts towards a pause. Everything here is configured on
// Settings -> Who gets in -> Sign-in & security -> Stats page door, and read
// from the one-row stats_door_controls table (supabase/schema.sql).
//
// This module holds the rules with no database and no request in it, so they
// can be tested on their own: what a stored row means, what an admin may
// save, and when a caller has used up their tries. It runs in the browser
// too (the door and the admin form), so nothing secret is in it: the hashing
// and the pass live in statsDoorSecret.ts, and statsDoorServer.ts does the
// reads.
//
// Three decisions are load-bearing.
//
// **The identity is never stored as typed.** It is an scrypt hash with its
// own salt, compared in constant time. A row that has never been changed
// holds no hash at all, and the door then accepts DEFAULT_STATS_DOOR_IDENTITY
// -- the owner's placeholder, shown on the admin screen with a nudge to
// change it.
//
// **The pass is signed with a key that changes with the identity.** Setting
// a new identity replaces cookie_key, so every browser let in with the old
// one is shown the door again. Nothing else has to be revoked.
//
// **A check that could not run is not a wrong identity.** A failed read is
// "we couldn't check", never "no such identity" -- see the callers.

/** The placeholder identity, until an admin sets their own. */
export const DEFAULT_STATS_DOOR_IDENTITY = "123456";

/**
 * Whether the door must stay shut because nobody has set an identity of
 * their own yet. The placeholder is for staging and local work: on the live
 * site (`VERCEL_ENV=production`, the same signal razorpayApiBase.ts uses)
 * a door anyone could guess opens onto real figures, so until an admin saves
 * their own identity the live door accepts nothing and says it is not set up.
 * Staging and every other deploy keep accepting the placeholder.
 */
export function statsDoorNotSetUp(identitySet: boolean, vercelEnv: string | undefined): boolean {
  return !identitySet && vercelEnv === "production";
}

/** What the live door says until an admin sets an identity of their own. */
export const STATS_DOOR_NOT_SET_UP_TEXT = "This door isn't set up yet.";

/** The shortest identity the admin screen accepts. */
export const STATS_DOOR_IDENTITY_MIN = 6;
/** The longest, on both sides: nothing longer is hashed. */
export const STATS_DOOR_IDENTITY_MAX = 128;

export const STATS_DOOR_TRIES_MIN = 1;
export const STATS_DOOR_TRIES_MAX = 20;
export const STATS_DOOR_PAUSE_MIN = 1;
export const STATS_DOOR_PAUSE_MAX = 1440;

/** The cookie that carries a door pass. Scoped to /stats and the API. */
export const STATS_DOOR_COOKIE = "mr_stats_door";
/** How long a pass lasts before the door asks again. */
export const STATS_DOOR_PASS_HOURS = 12;

/**
 * "Show names" on the stats page: a second, short pass, given only to a
 * signed-in admin who can manage People, and only once the reveal has been
 * written to the admin activity log. It names that admin, so it is worth
 * nothing to anyone else, and it lapses on its own.
 */
export const STATS_NAMES_COOKIE = "mr_stats_names";
export const STATS_NAMES_MINUTES = 15;

export type StatsDoorCopy = {
  heading: string;
  helper: string;
  buttonLabel: string;
  wrongText: string;
  okText: string;
};

export const DEFAULT_STATS_DOOR_COPY: StatsDoorCopy = {
  heading: "Type in your identity",
  helper: "Only the MoveRestore team has one.",
  buttonLabel: "Enter",
  wrongText: "No such identity.",
  okText: "Welcome in.",
};

/** Each word field's length bounds; the same numbers as the table's CHECK. */
export const STATS_DOOR_COPY_LIMITS: Record<keyof StatsDoorCopy, { min: number; max: number; label: string }> = {
  heading: { min: 1, max: 80, label: "The heading" },
  helper: { min: 0, max: 160, label: "The line under the heading" },
  buttonLabel: { min: 1, max: 24, label: "The button" },
  wrongText: { min: 1, max: 120, label: "The wrong-identity message" },
  okText: { min: 1, max: 120, label: "The welcome message" },
};

export const DEFAULT_STATS_DOOR_MAX_TRIES = 5;
export const DEFAULT_STATS_DOOR_PAUSE_MINUTES = 10;

export type StatsDoorControls = {
  copy: StatsDoorCopy;
  maxTries: number;
  pauseMinutes: number;
  requireAdmin: boolean;
  /** False while the door still takes the default identity. */
  identitySet: boolean;
  identityHash: string | null;
  identitySalt: string | null;
  cookieKey: string;
  updatedAt: string | null;
};

export type StatsDoorRow = {
  identity_hash?: string | null;
  identity_salt?: string | null;
  cookie_key?: string | null;
  heading?: string | null;
  helper?: string | null;
  button_label?: string | null;
  wrong_text?: string | null;
  ok_text?: string | null;
  max_tries?: number | null;
  pause_minutes?: number | null;
  require_admin?: boolean | null;
  updated_at?: string | null;
};

export const STATS_DOOR_SELECT =
  "identity_hash, identity_salt, cookie_key, heading, helper, button_label, wrong_text, ok_text, max_tries, pause_minutes, require_admin, updated_at";

function text(value: unknown, fallback: string, max: number, allowEmpty = false): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed && !allowEmpty) return fallback;
  return trimmed.slice(0, max);
}

function whole(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/**
 * What a stored row means, with every field defaulted. Returns null when the
 * row has no usable signing key: without one no pass can be issued or
 * checked, which the callers report as "we couldn't check", never as open.
 */
export function parseStatsDoorRow(row: StatsDoorRow | null | undefined): StatsDoorControls | null {
  if (!row) return null;
  const cookieKey = typeof row.cookie_key === "string" ? row.cookie_key : "";
  if (cookieKey.length < 32) return null;
  const hash = typeof row.identity_hash === "string" && row.identity_hash ? row.identity_hash : null;
  const salt = typeof row.identity_salt === "string" && row.identity_salt ? row.identity_salt : null;
  const identitySet = hash !== null && salt !== null;
  return {
    copy: {
      heading: text(row.heading, DEFAULT_STATS_DOOR_COPY.heading, STATS_DOOR_COPY_LIMITS.heading.max),
      helper: text(row.helper, DEFAULT_STATS_DOOR_COPY.helper, STATS_DOOR_COPY_LIMITS.helper.max, true),
      buttonLabel: text(row.button_label, DEFAULT_STATS_DOOR_COPY.buttonLabel, STATS_DOOR_COPY_LIMITS.buttonLabel.max),
      wrongText: text(row.wrong_text, DEFAULT_STATS_DOOR_COPY.wrongText, STATS_DOOR_COPY_LIMITS.wrongText.max),
      okText: text(row.ok_text, DEFAULT_STATS_DOOR_COPY.okText, STATS_DOOR_COPY_LIMITS.okText.max),
    },
    maxTries: whole(row.max_tries, DEFAULT_STATS_DOOR_MAX_TRIES, STATS_DOOR_TRIES_MIN, STATS_DOOR_TRIES_MAX),
    pauseMinutes: whole(row.pause_minutes, DEFAULT_STATS_DOOR_PAUSE_MINUTES, STATS_DOOR_PAUSE_MIN, STATS_DOOR_PAUSE_MAX),
    requireAdmin: row.require_admin === true,
    identitySet,
    identityHash: identitySet ? hash : null,
    identitySalt: identitySet ? salt : null,
    cookieKey,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

/**
 * What was typed, as it is compared: surrounding spaces dropped (a pasted
 * identity often carries one), nothing else changed. Null for nothing typed,
 * or for something too long to be an identity.
 */
export function normalizeStatsDoorIdentity(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > STATS_DOOR_IDENTITY_MAX) return null;
  return trimmed;
}

/** Why a new identity is refused, or null when it is fine. */
export function statsDoorIdentityProblem(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Type the new identity.";
  const trimmed = value.trim();
  if (trimmed.length < STATS_DOOR_IDENTITY_MIN) return `Use at least ${STATS_DOOR_IDENTITY_MIN} characters.`;
  if (trimmed.length > STATS_DOOR_IDENTITY_MAX) return `Use at most ${STATS_DOOR_IDENTITY_MAX} characters.`;
  if (trimmed === DEFAULT_STATS_DOOR_IDENTITY) return "That is the placeholder everybody starts with. Pick your own.";
  return null;
}

export type StatsDoorPause =
  | { paused: false; triesLeft: number }
  | { paused: true; retryAfterSeconds: number };

/**
 * Whether a caller is paused, from their wrong tries inside the pause window
 * (newest first or in any order). Paused once they have `maxTries` of them;
 * the pause ends `pauseMinutes` after the oldest of the `maxTries` newest,
 * which is when the window stops holding enough of them.
 */
export function statsDoorPause(
  wrongTriesAtMs: number[],
  nowMs: number,
  maxTries: number,
  pauseMinutes: number
): StatsDoorPause {
  const windowMs = pauseMinutes * 60_000;
  const recent = wrongTriesAtMs
    .filter((at) => Number.isFinite(at) && at > nowMs - windowMs && at <= nowMs)
    .sort((a, b) => b - a);
  if (recent.length < maxTries) return { paused: false, triesLeft: maxTries - recent.length };
  const releasesAt = recent[maxTries - 1] + windowMs;
  return { paused: true, retryAfterSeconds: Math.max(1, Math.ceil((releasesAt - nowMs) / 1000)) };
}

/** A pause, as the door says it: "Try again in 9:41." */
export function formatStatsDoorWait(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  return `${hours > 0 ? `${hours}:` : ""}${mm}:${String(secs).padStart(2, "0")}`;
}

export type StatsDoorSettingsInput = {
  copy: StatsDoorCopy;
  maxTries: number;
  pauseMinutes: number;
  requireAdmin: boolean;
  newIdentity: string | null;
};

/**
 * An admin's save, checked. Every field is required except newIdentity,
 * which is only present when the identity is being changed.
 */
export function parseStatsDoorSettings(
  body: Record<string, unknown>
): { ok: true; value: StatsDoorSettingsInput } | { ok: false; error: string } {
  const copy = {} as StatsDoorCopy;
  for (const key of Object.keys(STATS_DOOR_COPY_LIMITS) as (keyof StatsDoorCopy)[]) {
    const rule = STATS_DOOR_COPY_LIMITS[key];
    const raw = body[key];
    if (typeof raw !== "string") return { ok: false, error: `${rule.label} is missing.` };
    const value = raw.trim();
    if (value.length < rule.min) return { ok: false, error: `${rule.label} can't be empty.` };
    if (value.length > rule.max) return { ok: false, error: `${rule.label} can be at most ${rule.max} characters.` };
    copy[key] = value;
  }
  const maxTries = body.maxTries;
  if (typeof maxTries !== "number" || !Number.isInteger(maxTries) || maxTries < STATS_DOOR_TRIES_MIN || maxTries > STATS_DOOR_TRIES_MAX) {
    return { ok: false, error: `Wrong tries must be a whole number from ${STATS_DOOR_TRIES_MIN} to ${STATS_DOOR_TRIES_MAX}.` };
  }
  const pauseMinutes = body.pauseMinutes;
  if (
    typeof pauseMinutes !== "number" ||
    !Number.isInteger(pauseMinutes) ||
    pauseMinutes < STATS_DOOR_PAUSE_MIN ||
    pauseMinutes > STATS_DOOR_PAUSE_MAX
  ) {
    return { ok: false, error: `The pause must be a whole number of minutes from ${STATS_DOOR_PAUSE_MIN} to ${STATS_DOOR_PAUSE_MAX}.` };
  }
  if (typeof body.requireAdmin !== "boolean") return { ok: false, error: "Say whether the door also asks for an admin sign-in." };
  let newIdentity: string | null = null;
  if (body.newIdentity !== undefined && body.newIdentity !== null && body.newIdentity !== "") {
    const problem = statsDoorIdentityProblem(body.newIdentity);
    if (problem) return { ok: false, error: problem };
    newIdentity = (body.newIdentity as string).trim();
  }
  return { ok: true, value: { copy, maxTries, pauseMinutes, requireAdmin: body.requireAdmin, newIdentity } };
}
