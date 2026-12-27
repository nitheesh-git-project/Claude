import { describe, expect, it } from "vitest";
import { nameList, onboardingSessionIds, sessionsToWriteUp, type JobSession } from "./therapistJobs";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const s = (id: string, status: string, hours: number | null, extra: Partial<JobSession> = {}): JobSession => ({
  id,
  patient_id: "p1",
  status,
  slot_time: hours === null ? null : at(hours),
  duration_minutes: 60,
  ...extra,
});

describe("sessionsToWriteUp", () => {
  it("lists delivered sessions with no note and finished ones not marked Done, newest first", () => {
    const rows = sessionsToWriteUp(
      [s("old", "completed", -48), s("noted", "completed", -30), s("late", "confirmed", -5), s("ahead", "confirmed", 5), s("cancelled", "cancelled", -9)],
      (id) => id === "noted",
      NOW
    );
    expect(rows.map((r) => [r.id, r.needsDone])).toEqual([["late", true], ["old", false]]);
  });

  it("leaves a running session, and its half hour for the note, to the Next up card", () => {
    expect(sessionsToWriteUp([s("now", "confirmed", -0.5)], () => false, NOW)).toEqual([]);
    expect(sessionsToWriteUp([s("justOver", "confirmed", -1.25)], () => false, NOW)).toEqual([]);
    expect(sessionsToWriteUp([s("over", "confirmed", -1.5)], () => false, NOW)).toHaveLength(1);
  });

  it("asks nothing about a no-show, and does not trip on a session with no time", () => {
    expect(sessionsToWriteUp([s("ns", "completed", -5, { no_show: true }), s("x", "confirmed", null)], () => false, NOW)).toEqual([]);
  });
});

describe("nameList", () => {
  it("says each name once and counts the rest", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["Ravi", "Ravi"])).toBe("Ravi");
    expect(nameList(["Ravi", "Meena"])).toBe("Ravi and Meena");
    expect(nameList(["Ravi", "Meena", "Arun", "Sita"])).toBe("Ravi, Meena and 2 more");
  });
});

describe("onboardingSessionIds", () => {
  const needs = new Set(["p1", "p2"]);
  it("marks one card a patient: the running session or the next one", () => {
    const ids = onboardingSessionIds(
      [s("past", "completed", -48), s("next", "confirmed", 24), s("after", "confirmed", 48), s("other", "confirmed", 3, { patient_id: "p3" })],
      needs,
      NOW
    );
    expect([...ids]).toEqual(["next"]);
    expect([...onboardingSessionIds([s("now", "confirmed", -0.5), s("next", "confirmed", 24)], needs, NOW)]).toEqual(["now"]);
  });

  it("falls back to the latest session when nothing is ahead, never a cancelled one", () => {
    const ids = onboardingSessionIds([s("a", "completed", -72), s("b", "completed", -24), s("c", "cancelled", 24)], needs, NOW);
    expect([...ids]).toEqual(["b"]);
    expect(onboardingSessionIds([s("c", "cancelled", 24)], needs, NOW).size).toBe(0);
  });
});
