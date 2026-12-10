// The secret half of the stats door (rules in statsDoor.ts): hashing the
// identity, comparing what was typed, and signing and checking the pass a
// browser keeps after a right identity. Server-only, because a browser has
// no business holding any of it.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { DEFAULT_STATS_DOOR_IDENTITY, type StatsDoorControls } from "@/lib/statsDoor";

const SCRYPT_KEYLEN = 32;

export function hashStatsDoorIdentity(identity: string, saltHex: string): string {
  return scryptSync(identity, Buffer.from(saltHex, "hex"), SCRYPT_KEYLEN).toString("hex");
}

/** A new identity's stored pair. */
export function newStatsDoorIdentityHash(identity: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  return { hash: hashStatsDoorIdentity(identity, salt), salt };
}

/** A fresh signing key for door passes: 64 hex characters. */
export function newStatsDoorCookieKey(): string {
  return randomBytes(32).toString("hex");
}

function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

function sameText(a: string, b: string): boolean {
  // Compared as digests so the lengths always match and the comparison
  // takes the same time whatever was typed.
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

/** Whether what was typed is the door's identity. */
export function statsDoorIdentityMatches(typed: string, controls: Pick<StatsDoorControls, "identityHash" | "identitySalt">): boolean {
  if (!controls.identityHash || !controls.identitySalt) return sameText(typed, DEFAULT_STATS_DOOR_IDENTITY);
  try {
    return sameHex(hashStatsDoorIdentity(typed, controls.identitySalt), controls.identityHash);
  } catch {
    return false;
  }
}

function passMac(expiresSec: number, key: string): string {
  return createHmac("sha256", key).update(`stats-door:${expiresSec}`).digest("hex");
}

/** The pass a browser keeps after a right identity: "<expiry>.<mac>". */
export function signStatsDoorPass(expiresAtMs: number, key: string): string {
  const expiresSec = Math.floor(expiresAtMs / 1000);
  return `${expiresSec}.${passMac(expiresSec, key)}`;
}

/** Whether a pass is genuine and still in date. */
export function statsDoorPassValid(pass: string | null | undefined, key: string, nowMs: number): boolean {
  if (typeof pass !== "string") return false;
  const match = /^(\d{9,12})\.([0-9a-f]{64})$/.exec(pass);
  if (!match) return false;
  const expiresSec = Number(match[1]);
  if (!Number.isSafeInteger(expiresSec) || expiresSec * 1000 <= nowMs) return false;
  return sameHex(passMac(expiresSec, key), match[2]);
}

function namesMac(adminId: string, expiresSec: number, key: string): string {
  return createHmac("sha256", key).update(`stats-names:${adminId}:${expiresSec}`).digest("hex");
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The "names shown" pass: "<admin id>.<expiry>.<mac>", signed with the door's key. */
export function signStatsNamesPass(adminId: string, expiresAtMs: number, key: string): string {
  const expiresSec = Math.floor(expiresAtMs / 1000);
  return `${adminId}.${expiresSec}.${namesMac(adminId, expiresSec, key)}`;
}

/**
 * Whose names pass this is, if it is genuine and in date: the admin it was
 * given to, and when it lapses. The page also checks that the same admin is
 * still signed in, so a pass copied to another browser shows nothing.
 */
export function readStatsNamesPass(
  pass: string | null | undefined,
  key: string,
  nowMs: number
): { adminId: string; expiresAtMs: number } | null {
  if (typeof pass !== "string") return null;
  const match = new RegExp(`^(${UUID})\\.(\\d{9,12})\\.([0-9a-f]{64})$`).exec(pass);
  if (!match) return null;
  const expiresSec = Number(match[2]);
  if (!Number.isSafeInteger(expiresSec) || expiresSec * 1000 <= nowMs) return null;
  if (!sameHex(namesMac(match[1], expiresSec, key), match[3])) return null;
  return { adminId: match[1], expiresAtMs: expiresSec * 1000 };
}

/** Who a try counts against: a digest of the caller's address, never the address. */
export function statsDoorCallerHash(identifier: string | null | undefined): string {
  return createHash("sha256")
    .update(`stats-door:${identifier?.trim() || "unknown"}`)
    .digest("hex");
}
