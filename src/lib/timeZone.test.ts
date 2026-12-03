import { describe, expect, it } from "vitest";
import { isValidTimeZone, requestTimeZoneOr } from "@/lib/timeZone";

describe("isValidTimeZone", () => {
  it("accepts real zones, including multi-segment ones", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(isValidTimeZone("America/Indiana/Indianapolis")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
  });

  it("refuses abbreviations, offsets and made-up names", () => {
    expect(isValidTimeZone("IST")).toBe(false);
    expect(isValidTimeZone("GMT+5:30")).toBe(false);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("requestTimeZoneOr", () => {
  it("keeps a real zone a request named, trimmed", () => {
    expect(requestTimeZoneOr(" Europe/London ", "Asia/Kolkata")).toBe("Europe/London");
  });

  it("falls back for anything that is not a real zone", () => {
    for (const bad of [undefined, null, 42, {}, ["Asia/Kolkata"], "", "  ", "IST", "Mars/Olympus_Mons", `Asia/${"x".repeat(80)}`]) {
      expect(requestTimeZoneOr(bad, "Asia/Kolkata"), String(bad)).toBe("Asia/Kolkata");
    }
  });
});
