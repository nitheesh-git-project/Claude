// The patient's one-tap Join link: `/j/<token>` in the hour-before reminder,
// which opens their video call without signing in.
//
// Why it exists: before it, joining from a reminder was open the message,
// open the dashboard, sign in (email, then a code from another email), find
// Join, tap it -- on a phone, minutes before the session, often with a
// worried patient. Now it is one tap.
//
// What it is: an HMAC-signed note saying "appointment X, until time T",
// signed with JOIN_LINK_SECRET (server-only). It is NOT the Meet link: the
// reminder still never carries that. The /j page checks the signature, then
// checks the session itself on every tap -- confirmed, a video session, not
// held for payment, inside the join window from Settings -- and only then
// sends the browser to Meet. Outside the window it shows the start time and
// nothing else: no name, no condition, no therapist. A forwarded message can
// therefore reach exactly what the patient's own Join button reaches, for
// that one session, until it ends.
//
// No secret configured means no link: the reminder keeps pointing at the
// dashboard, which still works as before.
import { createHmac, timingSafeEqual } from "node:crypto";

export const JOIN_LINK_PATH = "/j/";

/** How long after the session's scheduled end a link keeps working. */
export const JOIN_LINK_GRACE_MS = 60 * 60_000;

export type JoinTokenRead =
  | { ok: true; appointmentId: string; expiresAtMs: number }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function sign(body: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`join:${body}`).digest();
}

/** A usable secret: long enough that guessing it is not a plan. */
export function joinLinkSecretUsable(secret: string | undefined | null): secret is string {
  return typeof secret === "string" && secret.trim().length >= 32;
}

/** When a session's link stops working: its end, plus a grace hour. */
export function joinLinkExpiry(slotMs: number, durationMinutes: number | null | undefined): number {
  return slotMs + (durationMinutes && durationMinutes > 0 ? durationMinutes : 60) * 60_000 + JOIN_LINK_GRACE_MS;
}

export function signJoinToken(appointmentId: string, expiresAtMs: number, secret: string): string {
  const body = b64url(Buffer.from(JSON.stringify({ a: appointmentId, e: Math.floor(expiresAtMs / 1000) })));
  return `${body}.${b64url(sign(body, secret))}`;
}

export function readJoinToken(token: string, secret: string, nowMs: number): JoinTokenRead {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [body, mac] = parts;
  let given: Buffer;
  try {
    given = Buffer.from(mac, "base64url");
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const expected = sign(body, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "bad_signature" };
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const p = payload as { a?: unknown; e?: unknown };
  if (typeof p.a !== "string" || !p.a || typeof p.e !== "number" || !Number.isFinite(p.e)) return { ok: false, reason: "malformed" };
  const expiresAtMs = p.e * 1000;
  if (nowMs > expiresAtMs) return { ok: false, reason: "expired" };
  return { ok: true, appointmentId: p.a, expiresAtMs };
}

/**
 * What the /j page does with a session, given its facts. Pure, so every
 * branch is tested without a database.
 */
export type JoinLinkVerdict =
  | { kind: "open"; meetLink: string }
  | { kind: "wait"; opensAtMs: number }
  /** Inside the window, but the clinic's Meet link is not on the session yet. */
  | { kind: "preparing" }
  | { kind: "closed" };

export function joinLinkVerdict(input: {
  status: string;
  visitMode: string | null;
  meetLink: string | null;
  heldForPayment: boolean;
  slotMs: number;
  durationMinutes: number | null;
  nowMs: number;
  /** The join window from Settings, minutes before the start and after the end. */
  beforeMinutes: number;
  afterMinutes: number;
  /** Minutes after the start at which Join says "Session Completed". */
  completedAfterMinutes: number;
}): JoinLinkVerdict {
  if (input.status !== "confirmed" || input.visitMode === "home_visit" || input.heldForPayment) return { kind: "closed" };
  const opensAtMs = input.slotMs - input.beforeMinutes * 60_000;
  const length = input.durationMinutes && input.durationMinutes > 0 ? input.durationMinutes : 60;
  const closesAtMs = input.slotMs + (length + input.afterMinutes) * 60_000;
  // The same two boundaries as JoinSessionButton: the window's end, and the
  // "Session Completed" cutoff measured from the start.
  if (input.nowMs > closesAtMs || input.nowMs >= input.slotMs + input.completedAfterMinutes * 60_000) return { kind: "closed" };
  if (input.nowMs < opensAtMs) return { kind: "wait", opensAtMs };
  if (!input.meetLink || !/^https:\/\//.test(input.meetLink)) return { kind: "preparing" };
  return { kind: "open", meetLink: input.meetLink };
}
