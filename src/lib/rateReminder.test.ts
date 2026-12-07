import { describe, expect, it } from "vitest";
import { sessionToRate } from "./rateReminder";

const row = (id: string, slot: string, over: Partial<{ status: string; no_show: boolean; rating: number | null }> = {}) => ({
  id,
  slot_time: slot,
  status: "completed",
  no_show: false,
  rating: null as number | null,
  ...over,
});

describe("Home asks for a rating until one is given", () => {
  it("asks about the most recent unrated completed session, and counts the rest", () => {
    const r = sessionToRate([
      row("old", "2026-11-01T10:00:00Z"),
      row("new", "2026-12-05T10:00:00Z"),
      row("mid", "2026-11-20T10:00:00Z"),
    ]);
    expect(r?.session.id).toBe("new");
    expect(r?.more).toBe(2);
  });

  it("a rated session, a no-show, or one not completed is never asked about", () => {
    expect(
      sessionToRate([
        row("rated", "2026-12-05T10:00:00Z", { rating: 4 }),
        row("noshow", "2026-12-04T10:00:00Z", { no_show: true }),
        row("upcoming", "2026-12-09T10:00:00Z", { status: "confirmed" }),
        row("cancelled", "2026-12-03T10:00:00Z", { status: "cancelled" }),
      ])
    ).toBeNull();
  });

  it("once the newest is rated, the next one is asked about", () => {
    const r = sessionToRate([
      row("a", "2026-12-05T10:00:00Z", { rating: 5 }),
      row("b", "2026-12-01T10:00:00Z"),
    ]);
    expect(r?.session.id).toBe("b");
    expect(r?.more).toBe(0);
  });
});
