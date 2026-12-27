import { describe, expect, it } from "vitest";
import { countPaidSessions, NO_PAID_SESSIONS, paidSessionsLine } from "./paidSessions";

const NOW = Date.parse("2026-12-25T10:00:00Z");
const pack = (over = {}) => ({ status: "active", expires_at: null, session_count: 6, sessions_used: 1, ...over });
const visits = (over = {}) => ({ status: "active", expires_at: null, visit_count: 4, visits_used: 1, ...over });

describe("countPaidSessions", () => {
  it("adds up what is left in every usable programme", () => {
    expect(countPaidSessions([pack(), pack({ session_count: 3, sessions_used: 3 })], [visits()], NOW)).toEqual({ sessions: 5, visits: 3 });
  });
  it("leaves out refunded, used up and expired ones", () => {
    expect(
      countPaidSessions(
        [pack({ status: "refunded" }), pack({ sessions_used: 7 }), pack({ expires_at: "2026-12-24T00:00:00Z" })],
        [visits({ status: "cancelled" })],
        NOW
      )
    ).toEqual(NO_PAID_SESSIONS);
  });
  it("keeps one that has a date still ahead", () => {
    expect(countPaidSessions([pack({ expires_at: "2027-01-24T00:00:00Z" })], [], NOW).sessions).toBe(5);
  });
});

describe("paidSessionsLine", () => {
  it("says nothing when there is nothing left", () => {
    expect(paidSessionsLine(NO_PAID_SESSIONS)).toBeNull();
  });
  it("counts sessions and visits apart", () => {
    expect(paidSessionsLine({ sessions: 1, visits: 0 })).toBe("You already have 1 paid session left to book.");
    expect(paidSessionsLine({ sessions: 5, visits: 2 })).toBe("You already have 5 paid sessions and 2 paid home visits left to book.");
  });
});
