import { describe, expect, it } from "vitest";
import { beyondBookingHorizon, bookingHorizonError, lastBookableDateKey } from "./bookingHorizon";

// 3 Dec 2026, 09:00 in India (03:30 UTC).
const NOW = Date.parse("2026-12-03T03:30:00Z");
const ist = (iso: string) => Date.parse(`${iso}+05:30`);

describe("booking horizon", () => {
  it("counts clinic calendar days from today", () => {
    expect(lastBookableDateKey(NOW, 15)).toBe("2026-12-18");
    expect(lastBookableDateKey(NOW, 1)).toBe("2026-12-04");
    expect(lastBookableDateKey(NOW, 30)).toBe("2027-01-02");
  });

  it("keeps the whole last day and refuses the day after", () => {
    expect(beyondBookingHorizon(ist("2026-12-18T22:00:00"), NOW, 15)).toBe(false);
    expect(beyondBookingHorizon(ist("2026-12-19T06:00:00"), NOW, 15)).toBe(true);
    expect(beyondBookingHorizon(ist("2099-01-01T10:00:00"), NOW, 15)).toBe(true);
    expect(beyondBookingHorizon(ist("2026-12-04T10:00:00"), NOW, 15)).toBe(false);
  });

  it("reads 'today' on the clinic's clock, not UTC's", () => {
    // 23:30 IST on 3 Dec is still 18:00 UTC on 3 Dec; 00:30 IST on 4 Dec is
    // 19:00 UTC on 3 Dec, and the window has moved on a day.
    expect(lastBookableDateKey(ist("2026-12-03T23:30:00"), 15)).toBe("2026-12-18");
    expect(lastBookableDateKey(ist("2026-12-04T00:30:00"), 15)).toBe("2026-12-19");
  });

  it("falls back to the default for an unusable setting", () => {
    expect(lastBookableDateKey(NOW, 0)).toBe("2026-12-18");
    expect(lastBookableDateKey(NOW, Number.NaN)).toBe("2026-12-18");
  });

  it("tells the patient the window", () => {
    expect(bookingHorizonError(15)).toBe("You can book up to 15 days ahead. Please pick an earlier date.");
  });
});
