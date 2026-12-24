import { describe, expect, it } from "vitest";
import { earliestSlot, slotToMs } from "./AdminSlotPicker";

// 09:58:12.345 on 24 Dec 2026, India time.
const NOW = Date.parse("2026-12-24T04:28:12.345Z");
const HOUR = 3_600_000;

describe("earliestSlot", () => {
  it("takes the first hour past the lead time when the roster is not known", () => {
    expect(earliestSlot(NOW, 12 * HOUR)).toEqual({ dateKey: "2026-12-24", hour: 22 });
  });

  it("takes the first hour somebody can take when it is", () => {
    // Free from 9 AM on the 25th only, as real instants.
    const free = new Set([Date.parse("2026-12-25T03:30:00Z"), Date.parse("2026-12-25T04:30:00Z")]);
    const slot = earliestSlot(NOW, 12 * HOUR, "Asia/Kolkata", (ms) => free.has(ms));
    expect(slot).toEqual({ dateKey: "2026-12-25", hour: 9 });
    expect(slotToMs(slot.dateKey, slot.hour)).toBe(Date.parse("2026-12-25T03:30:00Z"));
  });

  it("offers nothing when nobody is free", () => {
    expect(earliestSlot(NOW, 12 * HOUR, "Asia/Kolkata", () => false)).toEqual({ dateKey: "", hour: null });
  });
});
