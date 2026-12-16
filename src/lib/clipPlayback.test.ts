import { describe, expect, it } from "vitest";
import { clipControlVisible, isAutoplayRefusal } from "@/lib/clipPlayback";

describe("isAutoplayRefusal", () => {
  it("is the browser refusing to start, not an interrupted play", () => {
    expect(isAutoplayRefusal(new DOMException("blocked", "NotAllowedError"))).toBe(true);
    expect(isAutoplayRefusal({ name: "NotAllowedError" })).toBe(true);
    expect(isAutoplayRefusal(new DOMException("paused", "AbortError"))).toBe(false);
    expect(isAutoplayRefusal(new Error("network"))).toBe(false);
    expect(isAutoplayRefusal(null)).toBe(false);
    expect(isAutoplayRefusal("NotAllowedError")).toBe(false);
  });
});

describe("clipControlVisible", () => {
  const base = { stopped: false, blocked: false, reduced: false, playing: false };
  it("hides the button while the clip plays, whatever else is true", () => {
    expect(clipControlVisible({ stopped: true, blocked: true, reduced: true, playing: true })).toBe(false);
  });
  it("shows it when the visitor paused, the browser refused, or reduced motion holds it", () => {
    expect(clipControlVisible({ ...base, stopped: true })).toBe(true);
    expect(clipControlVisible({ ...base, blocked: true })).toBe(true);
    expect(clipControlVisible({ ...base, reduced: true })).toBe(true);
  });
  it("leaves it hidden while a clip is only loading", () => {
    expect(clipControlVisible(base)).toBe(false);
  });
});
