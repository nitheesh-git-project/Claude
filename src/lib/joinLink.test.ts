import { describe, expect, it } from "vitest";
import { joinLinkExpiry, joinLinkSecretUsable, joinLinkVerdict, readJoinToken, signJoinToken } from "./joinLink";

const SECRET = "s".repeat(40);
const T0 = Date.parse("2026-12-06T12:30:00Z");

describe("the one-tap Join link token", () => {
  it("round-trips, and refuses a changed, foreign or expired one", () => {
    const token = signJoinToken("appt-1", T0 + 3_600_000, SECRET);
    expect(readJoinToken(token, SECRET, T0)).toEqual({ ok: true, appointmentId: "appt-1", expiresAtMs: T0 + 3_600_000 });
    expect(readJoinToken(token, "t".repeat(40), T0)).toEqual({ ok: false, reason: "bad_signature" });
    const [body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ a: "appt-2", e: Math.floor(T0 / 1000) + 3600 })).toString("base64url");
    expect(readJoinToken(`${forged}.${mac}`, SECRET, T0).ok).toBe(false);
    expect(readJoinToken(`${body}`, SECRET, T0)).toEqual({ ok: false, reason: "malformed" });
    expect(readJoinToken(token, SECRET, T0 + 3_600_001)).toEqual({ ok: false, reason: "expired" });
  });

  it("lasts until an hour after the session ends, and needs a long secret", () => {
    expect(joinLinkExpiry(T0, 45)).toBe(T0 + 105 * 60_000);
    expect(joinLinkSecretUsable("short")).toBe(false);
    expect(joinLinkSecretUsable(undefined)).toBe(false);
    expect(joinLinkSecretUsable(SECRET)).toBe(true);
  });
});

describe("what the link does with the session", () => {
  const base = {
    status: "confirmed",
    visitMode: "online",
    meetLink: "https://meet.google.com/abc-defg-hij",
    heldForPayment: false,
    slotMs: T0,
    durationMinutes: 45,
    beforeMinutes: 15,
    afterMinutes: 15,
    completedAfterMinutes: 60,
  };
  it("opens Meet inside the join window only", () => {
    expect(joinLinkVerdict({ ...base, nowMs: T0 - 5 * 60_000 })).toEqual({ kind: "open", meetLink: base.meetLink });
    expect(joinLinkVerdict({ ...base, nowMs: T0 - 30 * 60_000 })).toEqual({ kind: "wait", opensAtMs: T0 - 15 * 60_000 });
    expect(joinLinkVerdict({ ...base, nowMs: T0 + 61 * 60_000 }).kind).toBe("closed");
  });
  it("never opens a session that is unpaid, cancelled or a home visit", () => {
    const now = T0;
    expect(joinLinkVerdict({ ...base, nowMs: now, heldForPayment: true }).kind).toBe("closed");
    expect(joinLinkVerdict({ ...base, nowMs: now, status: "cancelled" }).kind).toBe("closed");
    expect(joinLinkVerdict({ ...base, nowMs: now, visitMode: "home_visit" }).kind).toBe("closed");
  });
  it("says the link is being prepared when the window is open but Meet is not ready", () => {
    expect(joinLinkVerdict({ ...base, nowMs: T0, meetLink: null }).kind).toBe("preparing");
    expect(joinLinkVerdict({ ...base, nowMs: T0, meetLink: "javascript:alert(1)" }).kind).toBe("preparing");
  });
});
