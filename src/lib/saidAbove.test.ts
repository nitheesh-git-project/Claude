import { describe, expect, it } from "vitest";
import { saidAbove } from "./saidAbove";

describe("saidAbove", () => {
  it("is true only when the whole answer stands in the line", () => {
    expect(saidAbove("Right knee pain on stairs", "Right knee pain on stairs")).toBe(true);
    expect(saidAbove(" Late to stand ", "Late to stand · 14 months")).toBe(true);
    expect(saidAbove("Bypass surgery", "Bypass surgery · July 2026")).toBe(true);
  });
  it("never hides an answer that says more, or one with no line above it", () => {
    expect(saidAbove("Late to stand\nAlso tires quickly", "Late to stand")).toBe(false);
    expect(saidAbove("Knee pain", "Right knee pain")).toBe(false);
    expect(saidAbove("Knee pain", null)).toBe(false);
    expect(saidAbove("", "")).toBe(false);
  });
});
