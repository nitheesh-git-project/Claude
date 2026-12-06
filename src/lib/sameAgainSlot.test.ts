import { describe, expect, it } from "vitest";
import { sameAgainSlot, slotStartMs } from "./bookingSlots";

const HOUR = 3_600_000;

describe("same again: the same weekday and hour, next time it can be booked", () => {
  it("is a week after the last session when that clears the lead time", () => {
    const last = slotStartMs("2026-12-01", 18);
    const now = last + 2 * HOUR;
    expect(sameAgainSlot(last, now, 12 * HOUR)).toEqual({ dateKey: "2026-12-08", hour: 18 });
  });

  it("skips to the next week that clears the lead time, and keeps the weekday", () => {
    const last = slotStartMs("2026-12-01", 18);
    const now = slotStartMs("2026-12-08", 10);
    expect(sameAgainSlot(last, now, 12 * HOUR)).toEqual({ dateKey: "2026-12-15", hour: 18 });
    const longAgo = slotStartMs("2026-01-06", 9);
    const got = sameAgainSlot(longAgo, now, 12 * HOUR)!;
    expect(new Date(slotStartMs(got.dateKey, got.hour)).getDay()).toBe(new Date(longAgo).getDay());
    expect(slotStartMs(got.dateKey, got.hour)).toBeGreaterThanOrEqual(now + 12 * HOUR);
    expect(slotStartMs(got.dateKey, got.hour) - now).toBeLessThanOrEqual(7 * 24 * HOUR + 12 * HOUR);
  });

  it("offers nothing for an hour the clinic does not offer, or a broken time", () => {
    expect(sameAgainSlot(slotStartMs("2026-12-01", 3), slotStartMs("2026-12-02", 3))).toBeNull();
    expect(sameAgainSlot(NaN, Date.now())).toBeNull();
  });
});
