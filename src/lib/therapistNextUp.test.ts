import { describe, expect, it } from "vitest";
import { pickNextUp, therapistNoNextUpLine, therapistWhen } from "@/lib/therapistNextUp";

const now = Date.parse("2026-10-27T12:30:00Z");
const at = (iso: string, over: Record<string, unknown> = {}) => ({ id: iso, status: "confirmed", slot_time: iso, duration_minutes: 45, no_show: false, ...over });

describe("Next up on the therapist Overview (B9)", () => {
  it("prefers the session in progress over the next one", () => {
    const r = pickNextUp([at("2026-10-27T14:00:00Z"), at("2026-10-27T12:00:00Z")], now);
    expect(r).toMatchObject({ phase: "now", appointment: { id: "2026-10-27T12:00:00Z" } });
  });
  it("keeps a just-ended session for the note, then moves on", () => {
    expect(pickNextUp([at("2026-10-27T11:30:00Z")], now)?.phase).toBe("now");
    expect(pickNextUp([at("2026-10-27T10:00:00Z"), at("2026-10-27T15:00:00Z")], now)).toMatchObject({ phase: "later", appointment: { id: "2026-10-27T15:00:00Z" } });
  });
  it("skips a no-show, a completed or cancelled session, and says nothing with nothing booked", () => {
    expect(pickNextUp([at("2026-10-27T12:00:00Z", { no_show: true })], now)).toBeNull();
    expect(pickNextUp([at("2026-10-27T12:00:00Z", { status: "completed" })], now)).toBeNull();
    expect(pickNextUp([at("2026-10-27T15:00:00Z", { status: "cancelled" })], now)).toBeNull();
    expect(pickNextUp([at("2026-10-27T15:00:00Z", { status: "requested" })], now)?.phase).toBe("later");
  });
});

describe("therapistNoNextUpLine", () => {
  const NOW_MS = Date.parse("2026-11-27T10:00:00Z");
  const past = new Date(NOW_MS - 3 * 3_600_000).toISOString();
  it("says what is left to do when sessions have happened", () => {
    expect(therapistNoNextUpLine([{ status: "confirmed", slot_time: past }], NOW_MS)).toBe(
      "Nothing else booked for now - 1 session to mark complete."
    );
    expect(therapistNoNextUpLine([{ status: "completed", slot_time: past }], NOW_MS)).toMatch(/^Nothing else booked for now/);
  });
  it("says no sessions booked only when there are none", () => {
    expect(therapistNoNextUpLine([], NOW_MS)).toMatch(/^No sessions booked yet/);
    expect(therapistNoNextUpLine([{ status: "cancelled", slot_time: past }], NOW_MS)).toMatch(/^No sessions booked yet/);
  });
});

describe("therapistWhen", () => {
  // 11:30 pm on 24 December in the clinic, still the 24th in UTC.
  const NOW_MS = Date.parse("2026-12-24T18:00:00Z");
  it("says today and tomorrow by the clinic's day, not the server's", () => {
    expect(therapistWhen("2026-12-24T12:15:00Z", NOW_MS)).toBe("Today, 5:45 pm");
    expect(therapistWhen("2026-12-24T19:00:00Z", NOW_MS)).toBe("Tomorrow, 12:30 am");
  });
  it("names the day otherwise, and the year only when it is another one", () => {
    expect(therapistWhen("2026-12-27T12:15:00Z", NOW_MS)).toBe("Sun 27 Dec, 5:45 pm");
    expect(therapistWhen("2027-01-03T12:15:00Z", NOW_MS)).toBe("Sun 3 Jan 2027, 5:45 pm");
    expect(therapistWhen(null, NOW_MS)).toBe("Time to be confirmed");
  });
});
