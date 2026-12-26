import { describe, expect, it } from "vitest";
import { parseBentoFilters } from "./statsBento";
import {
  addMonths,
  dayName,
  draftFromFilters,
  draftParams,
  draftProblem,
  draftSummary,
  monthCells,
  monthTitle,
  parseTimeKey,
  pickDay,
  shiftDay,
  type RangeDraft,
} from "./statsRangePicker";

// 12 Dec 2026, 6 pm IST.
const NOW = Date.parse("2026-12-12T12:30:00Z");
const read = (q: Record<string, string>) => parseBentoFilters((k) => q[k], NOW);
const draft = (over: Partial<RangeDraft>): RangeDraft => ({ startDay: "", startTime: "00:00", endDay: "", endTime: "23:59", untilNow: false, ...over });

describe("the range picker's draft", () => {
  it("opens on the stretch the page shows", () => {
    expect(draftFromFilters(read({ range: "7d" }), NOW)).toEqual({ startDay: "2026-12-06", startTime: "00:00", endDay: "2026-12-12", endTime: "23:59", untilNow: false });
    expect(draftFromFilters(read({ range: "yesterday" }), NOW)).toEqual({ startDay: "2026-12-11", startTime: "00:00", endDay: "2026-12-11", endTime: "23:59", untilNow: false });
    expect(draftFromFilters(read({ range: "6h" }), NOW)).toMatchObject({ startDay: "2026-12-12", startTime: "12:00", untilNow: true });
    expect(draftFromFilters(read({ range: "custom", from: "2026-12-10T09:00", to: "2026-12-11T18:30" }), NOW)).toEqual({
      startDay: "2026-12-10", startTime: "09:00", endDay: "2026-12-11", endTime: "18:30", untilNow: false,
    });
    // All time starts where the picker can: 90 days back.
    expect(draftFromFilters(read({ range: "all" }), NOW).startDay).toBe("2026-09-14");
  });

  it("writes whole days as days, minutes as minutes, and until now as now", () => {
    expect(draftParams(draft({ startDay: "2026-12-01", endDay: "2026-12-05" }))).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(draftParams(draft({ startDay: "2026-12-01", startTime: "09:30", endDay: "2026-12-05", endTime: "18:00" }))).toEqual({ from: "2026-12-01T09:30", to: "2026-12-05T18:00" });
    expect(draftParams(draft({ startDay: "2026-12-01", untilNow: true }))).toEqual({ from: "2026-12-01", to: "now" });
    expect(draftParams(draft({ startDay: "2026-12-01" }))).toBeNull();
  });

  it("reads a typed time on the 24-hour clock, or with am / pm", () => {
    expect(parseTimeKey("9", "00:00")).toBe("09:00");
    expect(parseTimeKey("9:30", "00:00")).toBe("09:30");
    expect(parseTimeKey("0930", "00:00")).toBe("09:30");
    expect(parseTimeKey("21.05", "00:00")).toBe("21:05");
    expect(parseTimeKey("6pm", "00:00")).toBe("18:00");
    expect(parseTimeKey("12 am", "00:00")).toBe("00:00");
    expect(parseTimeKey("6:30 PM", "00:00")).toBe("18:30");
    expect(parseTimeKey("", "23:59")).toBe("23:59");
    for (const bad of ["24:00", "9:60", "13pm", "noon", "9:3"]) expect(parseTimeKey(bad, "00:00")).toBeNull();
    // An unreadable time is a problem, never a silent midnight.
    expect(draftParams(draft({ startDay: "2026-12-01", startTime: "9:3", endDay: "2026-12-05" }))).toBeNull();
    expect(draftProblem(draft({ startDay: "2026-12-01", startTime: "9:3", endDay: "2026-12-05" }), NOW)).toMatch(/^Type the start time as HH:MM/);
    expect(draftParams(draft({ startDay: "2026-12-01", startTime: "9", endDay: "2026-12-05", endTime: "6pm" }))).toEqual({ from: "2026-12-01T09:00", to: "2026-12-05T18:00" });
  });

  it("picks a stretch in two clicks, either way round", () => {
    const one = pickDay(draft({}), "2026-12-08");
    expect(one).toMatchObject({ startDay: "2026-12-08", endDay: "" });
    expect(pickDay(one, "2026-12-10")).toMatchObject({ startDay: "2026-12-08", endDay: "2026-12-10" });
    expect(pickDay(one, "2026-12-03")).toMatchObject({ startDay: "2026-12-03", endDay: "2026-12-08" });
    // A third click starts again; with Until now ticked, a click moves the start.
    expect(pickDay(draft({ startDay: "2026-12-03", endDay: "2026-12-08" }), "2026-12-01")).toMatchObject({ startDay: "2026-12-01", endDay: "" });
    expect(pickDay(draft({ startDay: "2026-12-03", untilNow: true }), "2026-12-01")).toMatchObject({ startDay: "2026-12-01", untilNow: true });
  });

  it("says what is wrong, in the server's own reading", () => {
    expect(draftProblem(draft({}), NOW)).toBe("Pick the first day on the calendar.");
    expect(draftProblem(draft({ startDay: "2026-12-01" }), NOW)).toBe("Now pick the last day, or tick Until now.");
    expect(draftProblem(draft({ startDay: "2026-09-01", endDay: "2026-09-05" }), NOW)).toBe("Figures reach back 90 days at most, to 14 September.");
    expect(draftProblem(draft({ startDay: "2026-12-12", endDay: "2026-12-14" }), NOW)).toBe("Pick days up to today.");
    expect(draftProblem(draft({ startDay: "2026-12-12", startTime: "15:00", endDay: "2026-12-12", endTime: "09:00" }), NOW)).toMatch(/^The start is after the end/);
    expect(draftProblem(draft({ startDay: "2026-12-12", startTime: "09:00", endDay: "2026-12-12", endTime: "11:00" }), NOW)).toBe("");
  });

  it("names the stretch and what it is compared with", () => {
    expect(draftSummary(draft({ startDay: "2026-12-01", endDay: "2026-12-05" }), NOW)).toEqual({ label: "1 Dec – 5 Dec", vs: "vs the 5 days before" });
    expect(draftSummary(draft({ startDay: "2026-12-12", startTime: "09:00", untilNow: true }), NOW)).toEqual({ label: "Since 12 Dec, 09:00", vs: "vs the 9 hours before" });
    expect(draftSummary(draft({ startDay: "2026-12-01" }), NOW)).toBeNull();
  });
});

describe("the range picker's calendar", () => {
  it("lays a month out in weeks from Monday", () => {
    // 1 December 2026 is a Tuesday.
    const dec = monthCells(2026, 11);
    expect(dec.slice(0, 2)).toEqual([null, "2026-12-01"]);
    expect(dec.length % 7).toBe(0);
    expect(dec.filter(Boolean)).toHaveLength(31);
    // February 2027 starts on a Monday.
    expect(monthCells(2027, 1)[0]).toBe("2027-02-01");
  });

  it("steps months across a year and names days aloud", () => {
    expect(addMonths({ year: 2026, month0: 11 }, 1)).toEqual({ year: 2027, month0: 0 });
    expect(addMonths({ year: 2027, month0: 0 }, -1)).toEqual({ year: 2026, month0: 11 });
    expect(monthTitle({ year: 2026, month0: 10 })).toBe("November 2026");
    expect(dayName("2026-12-12")).toBe("Saturday 12 December 2026");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
});
