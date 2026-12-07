import { describe, expect, it } from "vitest";
import { holdLine, holdSecondsLeft } from "./bookingHold";

describe("the booking hold", () => {
  it("counts ten minutes down from the Pay tap and never below zero", () => {
    expect(holdSecondsLeft(0, 0)).toBe(600);
    expect(holdSecondsLeft(0, 55_500)).toBe(545);
    expect(holdSecondsLeft(0, 11 * 60_000)).toBe(0);
  });

  it("says the time left, then what happens after it", () => {
    expect(holdLine(545)).toBe("We're keeping this time for you for 9:05.");
    expect(holdLine(0)).toMatch(/hold on this time has ended/);
  });
});
