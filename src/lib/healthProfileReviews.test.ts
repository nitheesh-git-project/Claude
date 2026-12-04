import { describe, expect, it } from "vitest";
import { daysWaiting, isOverdue, oldestFirst, overdueCutoffIso, reviewWaitDays, waitingLabel } from "./healthProfileReviews";

const NOW = Date.parse("2026-06-10T09:00:00Z");

describe("waiting time", () => {
  it("counts whole days and words them", () => {
    expect(waitingLabel("2026-06-10T01:00:00Z", NOW)).toBe("Waiting since today");
    expect(waitingLabel("2026-06-09T08:00:00Z", NOW)).toBe("Waiting 1 day");
    expect(waitingLabel("2026-06-05T09:00:00Z", NOW)).toBe("Waiting 5 days");
  });

  it("is overdue only past three days", () => {
    expect(isOverdue("2026-06-07T09:00:00Z", NOW)).toBe(false);
    expect(isOverdue("2026-06-06T08:00:00Z", NOW)).toBe(true);
  });

  it("never reports a negative or NaN wait", () => {
    expect(daysWaiting("2026-07-01T00:00:00Z", NOW)).toBe(0);
    expect(daysWaiting("nonsense", NOW)).toBe(0);
  });
});

describe("oldestFirst", () => {
  it("puts the longest wait first and unreadable dates last", () => {
    const rows = [{ at: "2026-06-09T00:00:00Z" }, { at: "bad" }, { at: "2026-06-01T00:00:00Z" }];
    expect(oldestFirst(rows, (r) => r.at).map((r) => r.at)).toEqual([
      "2026-06-01T00:00:00Z",
      "2026-06-09T00:00:00Z",
      "bad",
    ]);
  });
});

describe("the configurable wait", () => {
  it("falls back to three days for anything that is not a whole number of 1-30", () => {
    expect(reviewWaitDays(undefined)).toBe(3);
    expect(reviewWaitDays(0)).toBe(3);
    expect(reviewWaitDays(31)).toBe(3);
    expect(reviewWaitDays(2.5)).toBe(3);
    expect(reviewWaitDays("5")).toBe(3);
    expect(reviewWaitDays(5)).toBe(5);
  });

  it("marks overdue against the given wait", () => {
    // Four whole days: overdue for a 3-day wait, not for a 7-day one.
    expect(isOverdue("2026-06-04T09:00:00Z", NOW, 3)).toBe(true);
    expect(isOverdue("2026-06-04T09:00:00Z", NOW, 7)).toBe(false);
  });

  it("the database cutoff agrees with isOverdue at the boundary", () => {
    const cutoff = overdueCutoffIso(NOW, 3);
    expect(isOverdue(cutoff, NOW, 3)).toBe(true);
    expect(isOverdue(new Date(Date.parse(cutoff) + 1000).toISOString(), NOW, 3)).toBe(false);
  });
});
