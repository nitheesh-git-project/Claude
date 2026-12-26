import { describe, expect, it } from "vitest";
import { exerciseDaysKey, markDay, parseExerciseDays, recentDays, todayNumber, unmarkDay } from "@/lib/exerciseDays";

describe("the patient's own note of the days they exercised", () => {
  it("changes day at midnight in India, not in UTC", () => {
    const before = todayNumber(Date.parse("2026-12-24T18:29:59Z")); // 11:59 pm on the 24th
    expect(todayNumber(Date.parse("2026-12-24T18:30:00Z"))).toBe(before + 1);
    expect(todayNumber(Date.parse("2026-12-23T18:30:00Z"))).toBe(before);
  });
  it("counts a day once, and only the last seven", () => {
    let days: number[] = [];
    for (const d of [100, 100, 101, 107]) days = markDay(days, d);
    expect(days).toEqual([100, 101, 107]);
    expect(recentDays(days, 107)).toBe(2);
    expect(recentDays(unmarkDay(days, 107), 107)).toBe(1);
  });
  it("forgets old days, so the list never grows", () => {
    expect(markDay([1, 2, 50], 100)).toEqual([100]);
  });
  it("reads anything unexpected as nothing kept", () => {
    for (const raw of [null, "", "{", "{}", "\"x\""]) expect(parseExerciseDays(raw)).toEqual([]);
    expect(parseExerciseDays('[5,"6",7.5,8]')).toEqual([5, 8]);
  });
  it("keeps each plan's list apart", () => {
    expect(exerciseDaysKey("a")).not.toBe(exerciseDaysKey("b"));
  });
});
