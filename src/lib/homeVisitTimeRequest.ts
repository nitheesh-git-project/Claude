// A home visit's "Ask for a new time" (owner-approved UX change, Dec 2026).
//
// A patient moves a video session themselves (patientReschedule.ts), but a
// home visit is moved by the clinic, because the therapist's travel is
// planned around it. The card used to say "message us" and stop there: the
// one place in the patient's path that handed them to a phone. Now they send
// one to three preferred times and a note; the visit sits in the admin's
// queue until the clinic moves it (a trigger clears the request on any
// change of slot_time) or replies with a reason the patient reads.
//
// One rule module, read by the card (whether to offer the button), the
// patient route (whether to accept it), the admin reply route and the
// admin's queue count, so the four cannot disagree.
//
// Dependency-free, unit-tested.

/** How many preferred times a patient may offer in one request. */
export const HOME_VISIT_TIME_REQUEST_MAX = 3;
/** Longest note or reply, matching the CHECKs in supabase/schema.sql. */
export const HOME_VISIT_TIME_REQUEST_TEXT_MAX = 500;
/** A reply takes the request away, so it says why (the ten-character floor
 *  every such decision here has). */
export const HOME_VISIT_TIME_REQUEST_REPLY_MIN = 10;

export type HomeVisitTimeRequestRow = {
  home_visit_time_request_slots?: string[] | null;
  home_visit_time_request_note?: string | null;
  home_visit_time_requested_at?: string | null;
  home_visit_time_request_reply?: string | null;
  home_visit_time_request_replied_at?: string | null;
};

export type HomeVisitTimeRequest =
  | { kind: "pending"; slots: string[]; note: string | null; requestedAt: string }
  | { kind: "replied"; reply: string; repliedAt: string | null };

/** The selected columns as one reading; null when there is nothing to show. */
export function readHomeVisitTimeRequest(row: HomeVisitTimeRequestRow | null | undefined): HomeVisitTimeRequest | null {
  if (!row) return null;
  const slots = (row.home_visit_time_request_slots ?? []).filter((s) => typeof s === "string" && s);
  if (slots.length > 0 && row.home_visit_time_requested_at) {
    return {
      kind: "pending",
      slots: [...slots].sort((x, y) => Date.parse(x) - Date.parse(y)),
      note: row.home_visit_time_request_note?.trim() || null,
      requestedAt: row.home_visit_time_requested_at,
    };
  }
  const reply = row.home_visit_time_request_reply?.trim();
  if (reply) return { kind: "replied", reply, repliedAt: row.home_visit_time_request_replied_at ?? null };
  return null;
}

export type HomeVisitTimeRequestInput = {
  status: string;
  visitMode: string | null | undefined;
  slotTime: string | null;
  nowMs: number;
  noShow?: boolean | null;
};

/** Null when the patient may ask for a new time; otherwise why not. */
export function homeVisitTimeRequestBlock(input: HomeVisitTimeRequestInput): string | null {
  if (input.visitMode !== "home_visit") return "Only a home visit is moved this way.";
  if ((input.status !== "requested" && input.status !== "confirmed") || input.noShow) {
    return "Only an upcoming visit can be moved.";
  }
  const slotMs = input.slotTime ? Date.parse(input.slotTime) : NaN;
  if (!Number.isFinite(slotMs) || slotMs <= input.nowMs) return "Only an upcoming visit can be moved.";
  return null;
}

/**
 * Is this visit waiting on the clinic? A pending request on a visit still
 * open -- including one whose time has passed while it waited, which is
 * more urgent rather than less. Read by the admin's queue count and the
 * All Sessions view, so the count and the rows are one rule.
 */
export function timeRequestAwaitsClinic(
  status: string,
  request: HomeVisitTimeRequest | null
): boolean {
  return request?.kind === "pending" && (status === "requested" || status === "confirmed");
}

/**
 * The patient's preferred times, checked: one to three, distinct, each at
 * least the home-visit lead time away, and none the time it already has.
 * Returned as ISO strings, earliest first. Whole-hour and open-hours checks
 * need the booking's zone and the roster, so the route adds those.
 */
export function validateRequestedSlots(
  raw: unknown,
  opts: { nowMs: number; leadTimeHours: number; currentSlotTime: string | null }
): { slots: string[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "Pick at least one time that suits you." };
  if (raw.length > HOME_VISIT_TIME_REQUEST_MAX) {
    return { error: `Pick up to ${HOME_VISIT_TIME_REQUEST_MAX} times.` };
  }
  const earliest = opts.nowMs + opts.leadTimeHours * 3_600_000;
  const current = opts.currentSlotTime ? Date.parse(opts.currentSlotTime) : NaN;
  const seen = new Set<number>();
  for (const value of raw) {
    const ms = typeof value === "string" ? Date.parse(value) : NaN;
    if (!Number.isFinite(ms)) return { error: "One of those times couldn't be read. Please pick it again." };
    if (ms < earliest) return { error: `Please pick times at least ${opts.leadTimeHours} hours from now.` };
    if (ms === current) return { error: "That's the time this visit already has." };
    if (seen.has(ms)) return { error: "You picked the same time twice." };
    seen.add(ms);
  }
  return { slots: [...seen].sort((x, y) => x - y).map((ms) => new Date(ms).toISOString()) };
}

/** The patient's optional note: trimmed, empty is none, capped. */
export function normaliseRequestNote(raw: unknown): { note: string | null } | { error: string } {
  if (raw === undefined || raw === null) return { note: null };
  if (typeof raw !== "string") return { error: "The note couldn't be read." };
  const note = raw.trim();
  if (note.length > HOME_VISIT_TIME_REQUEST_TEXT_MAX) {
    return { error: `Please keep the note under ${HOME_VISIT_TIME_REQUEST_TEXT_MAX} characters.` };
  }
  return { note: note || null };
}

/** The clinic's reply when it cannot move the visit: a reason, read by the patient. */
export function validateTimeRequestReply(raw: unknown): { reply: string } | { error: string } {
  const reply = typeof raw === "string" ? raw.trim() : "";
  if (reply.length < HOME_VISIT_TIME_REQUEST_REPLY_MIN) {
    return { error: `Tell the patient why, in at least ${HOME_VISIT_TIME_REQUEST_REPLY_MIN} characters.` };
  }
  if (reply.length > HOME_VISIT_TIME_REQUEST_TEXT_MAX) {
    return { error: `Please keep the reply under ${HOME_VISIT_TIME_REQUEST_TEXT_MAX} characters.` };
  }
  return { reply };
}
