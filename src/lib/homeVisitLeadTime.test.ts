import { describe, expect, it } from "vitest";
import {
  homeVisitLeadTimeError,
  homeVisitLeadTimeHoursOrDefault,
  insideHomeVisitLeadTime,
} from "./homeVisitLeadTime";

const NOW = Date.parse("2026-12-04T06:00:00.000Z");
const HOUR = 3_600_000;

describe("insideHomeVisitLeadTime", () => {
  it("is inside one minute before the boundary, outside at it and one minute after", () => {
    expect(insideHomeVisitLeadTime(NOW + 24 * HOUR - 60_000, NOW, 24)).toBe(true);
    expect(insideHomeVisitLeadTime(NOW + 24 * HOUR, NOW, 24)).toBe(false);
    expect(insideHomeVisitLeadTime(NOW + 24 * HOUR + 60_000, NOW, 24)).toBe(false);
  });
  it("a zero lead time only refuses the past", () => {
    expect(insideHomeVisitLeadTime(NOW + 1, NOW, 0)).toBe(false);
    expect(insideHomeVisitLeadTime(NOW - 1, NOW, 0)).toBe(true);
  });
  it("a negative setting behaves as zero", () => {
    expect(insideHomeVisitLeadTime(NOW + 1, NOW, -5)).toBe(false);
  });
});

describe("homeVisitLeadTimeHoursOrDefault", () => {
  it("keeps a real setting, including zero", () => {
    expect(homeVisitLeadTimeHoursOrDefault(0)).toBe(0);
    expect(homeVisitLeadTimeHoursOrDefault(48)).toBe(48);
  });
  it("falls back to the default for an unreadable one", () => {
    expect(homeVisitLeadTimeHoursOrDefault(null)).toBe(24);
    expect(homeVisitLeadTimeHoursOrDefault(undefined)).toBe(24);
    expect(homeVisitLeadTimeHoursOrDefault(Number.NaN)).toBe(24);
    expect(homeVisitLeadTimeHoursOrDefault(-1)).toBe(24);
  });
});

describe("homeVisitLeadTimeError", () => {
  it("names the hours", () => {
    expect(homeVisitLeadTimeError(24)).toBe("Please pick a time at least 24 hours from now.");
    expect(homeVisitLeadTimeError(1)).toBe("Please pick a time at least 1 hour from now.");
  });
});
