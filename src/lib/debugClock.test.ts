import { afterEach, describe, expect, it } from "vitest";
import { DEBUG_NOW_OFFSET_HEADER, resolveServerNowMs, serverNowMs, serverNowOffsetMs } from "./debugClock";

const REAL = Date.UTC(2026, 9, 2, 12, 0, 0);
const HOUR = 60 * 60 * 1000;

describe("resolveServerNowMs", () => {
  it("applies the offset when the debug clock is switched on", () => {
    expect(resolveServerNowMs({ realNowMs: REAL, headerValue: String(HOUR), enabled: true })).toBe(REAL + HOUR);
    expect(resolveServerNowMs({ realNowMs: REAL, headerValue: String(-HOUR), enabled: true })).toBe(REAL - HOUR);
  });

  it("ignores the header entirely when switched off", () => {
    expect(resolveServerNowMs({ realNowMs: REAL, headerValue: String(HOUR), enabled: false })).toBe(REAL);
  });

  it("falls back to the real clock on a missing, malformed or absurd header", () => {
    for (const headerValue of [null, undefined, "", "abc", "NaN", "Infinity", String(400 * 24 * HOUR)]) {
      expect(resolveServerNowMs({ realNowMs: REAL, headerValue, enabled: true })).toBe(REAL);
    }
  });
});

describe("serverNowMs", () => {
  const original = process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
    else process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = original;
  });
  const request = (offset: number) => ({
    headers: { get: (name: string) => (name === DEBUG_NOW_OFFSET_HEADER ? String(offset) : null) },
  });
  const offset = 30 * 24 * HOUR;

  it("honours the header whenever the debug bar is on, with no other setting", () => {
    process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = "true";
    expect(serverNowMs(request(offset)) - Date.now()).toBeGreaterThan(offset - 5000);
  });

  it("ignores the header unless the bar is switched on: false, unset, blank or mistyped", () => {
    // Fails closed: only the exact string "true" arms the simulated clock.
    for (const value of ["false", "", "TRUE", "1", "yes", " true"]) {
      process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = value;
      expect(Math.abs(serverNowMs(request(offset)) - Date.now())).toBeLessThan(5000);
    }
    delete process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
    expect(Math.abs(serverNowMs(request(offset)) - Date.now())).toBeLessThan(5000);
  });
});

describe("serverNowOffsetMs", () => {
  const original = process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
    else process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = original;
  });
  const request = (value: string | null) => ({
    headers: { get: (name: string) => (name === DEBUG_NOW_OFFSET_HEADER ? value : null) },
  });

  it("is the header's offset while the bar is on", () => {
    process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = "true";
    expect(serverNowOffsetMs(request(String(3 * HOUR)))).toBe(3 * HOUR);
    expect(serverNowOffsetMs(request(String(-HOUR)))).toBe(-HOUR);
  });

  it("is zero with the bar off, no header, or a header out of bounds", () => {
    process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = "true";
    expect(serverNowOffsetMs(request(null))).toBe(0);
    expect(serverNowOffsetMs(request("abc"))).toBe(0);
    expect(serverNowOffsetMs(request(String(400 * 24 * HOUR)))).toBe(0);
    // The production guarantee: with the bar off the header is inert, and an
    // unset variable counts as off.
    process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV = "false";
    expect(serverNowOffsetMs(request(String(3 * HOUR)))).toBe(0);
    delete process.env.NEXT_PUBLIC_SHOW_DEBUG_NAV;
    expect(serverNowOffsetMs(request(String(3 * HOUR)))).toBe(0);
  });
});
