import { describe, expect, it } from "vitest";
import { affectedSummary, describeAffected, noticeDue, profileBlocks, rosterBlocks } from "./affectedSessionsRules";

describe("profileBlocks", () => {
  it("is empty for an approved, active therapist", () => {
    expect(profileBlocks({ active: true, approved: true })).toEqual([]);
  });
  it("names suspended and unapproved", () => {
    expect(profileBlocks({ active: false, approved: true })).toEqual(["suspended"]);
    expect(profileBlocks({ active: true, approved: false })).toEqual(["unapproved"]);
    expect(profileBlocks({ active: null, approved: null })).toEqual(["unapproved"]);
  });
});

describe("rosterBlocks", () => {
  it("keeps leave and hours reasons and drops already_booked", () => {
    expect(
      rosterBlocks([
        { code: "on_leave", message: "" },
        { code: "already_booked", message: "" },
        { code: "not_working_that_hour", message: "" },
      ])
    ).toEqual(["on_leave", "not_working_that_hour"]);
  });
});

describe("wording", () => {
  it("describes the cause once each", () => {
    expect(describeAffected(["on_leave", "on_leave"])).toBe("The therapist is on leave.");
    expect(describeAffected([])).toBe("");
  });
  it("says the session stays as booked and what to do", () => {
    expect(affectedSummary(0)).toBe("");
    expect(affectedSummary(1)).toMatch(/stays with this therapist as booked/);
    expect(affectedSummary(3)).toMatch(/3 booked sessions stay/);
  });
});

describe("noticeDue", () => {
  const now = Date.UTC(2026, 10, 1, 12);
  const base = { affectedSinceMs: now - 25 * 3_600_000, notifiedAtMs: null, slotMs: now + 5 * 86_400_000, nowMs: now, hours: 24 };
  it("is due once the window has passed", () => {
    expect(noticeDue(base)).toBe(true);
  });
  it("waits inside the window", () => {
    expect(noticeDue({ ...base, affectedSinceMs: now - 23 * 3_600_000 })).toBe(false);
  });
  it("never tells twice, never tells for a session already started, never for an unaffected one", () => {
    expect(noticeDue({ ...base, notifiedAtMs: now - 1000 })).toBe(false);
    expect(noticeDue({ ...base, slotMs: now - 1 })).toBe(false);
    expect(noticeDue({ ...base, affectedSinceMs: null })).toBe(false);
  });
});
