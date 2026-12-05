/**
 * Sessions affected by a therapist becoming unavailable (QA Therapist Assign
 * L3 / L4): the decisions, with the database taken out.
 *
 * A therapist going on leave, being suspended, or losing the weekly hours a
 * booked session sits in does NOT move that session (by design: nothing is
 * silently reassigned). It does make the session AFFECTED: someone must give
 * it to another therapist, or ask the patient for a new time. These rules say
 * what counts, how it is worded, and when an unresolved one is escalated to
 * the patient.
 */
import type { AssignBlock } from "@/lib/therapistAssignability";

export type AffectedReasonCode =
  | "suspended"
  | "unapproved"
  | "on_leave"
  | "no_schedule"
  | "not_working_that_hour";

const ROSTER_CODES: ReadonlySet<string> = new Set(["on_leave", "no_schedule", "not_working_that_hour"]);

/** The therapist's own standing: suspended or never approved takes every session. */
export function profileBlocks(profile: { active: boolean | null; approved: boolean | null }): AffectedReasonCode[] {
  const out: AffectedReasonCode[] = [];
  if (profile.approved !== true) out.push("unapproved");
  if (profile.active === false) out.push("suspended");
  return out;
}

/**
 * The roster's reasons, minus `already_booked`: the session being judged IS
 * the booking, and a clash with some other session is a different problem
 * (the database refuses it outright).
 */
export function rosterBlocks(reasons: AssignBlock[]): AffectedReasonCode[] {
  return reasons.filter((r) => ROSTER_CODES.has(r.code)).map((r) => r.code as AffectedReasonCode);
}

const WORDS: Record<AffectedReasonCode, string> = {
  suspended: "is suspended",
  unapproved: "is not approved",
  on_leave: "is on leave",
  no_schedule: "has no weekly hours",
  not_working_that_hour: "is not working that hour",
};

export function describeAffected(codes: AffectedReasonCode[]): string {
  const parts = Array.from(new Set(codes)).map((c) => WORDS[c]);
  return parts.length ? `The therapist ${parts.join(" and ")}.` : "";
}

export function affectedSummary(count: number): string {
  if (count === 0) return "";
  return `${count} booked ${count === 1 ? "session stays" : "sessions stay"} with this therapist as booked. Give ${count === 1 ? "it" : "each"} to another therapist, or ask the patient to pick a new time.`;
}

/**
 * Escalate to the patient only when the session is still affected, was first
 * seen affected at least `hours` ago, has not been told already, and has not
 * already started.
 */
export function noticeDue(input: {
  affectedSinceMs: number | null;
  notifiedAtMs: number | null;
  slotMs: number | null;
  nowMs: number;
  hours: number;
}): boolean {
  const { affectedSinceMs, notifiedAtMs, slotMs, nowMs, hours } = input;
  if (affectedSinceMs === null || notifiedAtMs !== null) return false;
  if (slotMs === null || slotMs <= nowMs) return false;
  return nowMs - affectedSinceMs >= hours * 3_600_000;
}
