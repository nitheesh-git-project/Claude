import { describe, expect, it } from "vitest";
import { addDays, comparisonFor, daysCovered, earliestDay, periodFor, periodMs } from "./moneyPeriod";

describe("periodFor", () => {
  it("runs calendar months up to today", () => {
    expect(periodFor("this_month", "2026-12-25", null)).toMatchObject({ from: "2026-12-01", to: "2026-12-25" });
    expect(periodFor("last_month", "2026-12-25", null)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodFor("last_3_months", "2026-12-25", null)).toMatchObject({ from: "2026-10-01", to: "2026-12-25" });
    expect(periodFor("this_year", "2026-12-25", null)).toMatchObject({ from: "2026-01-01", to: "2026-12-25" });
  });

  it("crosses the year end, and a financial year starts in April", () => {
    expect(periodFor("last_month", "2027-01-10", null)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodFor("last_3_months", "2027-01-10", null).from).toBe("2026-11-01");
    expect(periodFor("financial_year", "2027-01-10", null).from).toBe("2026-04-01");
    expect(periodFor("financial_year", "2026-04-01", null).from).toBe("2026-04-01");
  });

  it("starts all time at the first session, and at today when there is none", () => {
    expect(periodFor("all", "2026-12-25", "2026-03-04").from).toBe("2026-03-04");
    expect(periodFor("all", "2026-12-25", null).from).toBe("2026-12-25");
    expect(periodFor("all", "2026-12-25", "2027-02-01").from).toBe("2026-12-25");
  });
});

describe("comparisonFor", () => {
  it("sets a part-month against the same days of the month before", () => {
    expect(comparisonFor(periodFor("this_month", "2026-12-25", null))).toEqual({
      from: "2026-11-01",
      to: "2026-11-25",
      name: "the same days last month",
    });
    // 31 March against February, which has no 31st.
    expect(comparisonFor(periodFor("this_month", "2026-03-31", null))?.to).toBe("2026-02-28");
  });

  it("sets a whole month against the whole month before, and a year against last year", () => {
    expect(comparisonFor(periodFor("last_month", "2026-12-25", null))).toMatchObject({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(comparisonFor(periodFor("this_year", "2026-12-25", null))).toMatchObject({
      from: "2025-01-01",
      to: "2025-12-25",
    });
  });

  it("gives chosen dates the same number of days just before, and all time nothing", () => {
    expect(comparisonFor({ key: "custom", from: "2026-12-10", to: "2026-12-16" })).toEqual({
      from: "2026-12-03",
      to: "2026-12-09",
      name: "the 7 days before",
    });
    expect(comparisonFor({ key: "all", from: "2026-01-01", to: "2026-12-25" })).toBeNull();
  });
});

describe("dates", () => {
  it("counts both ends", () => {
    expect(daysCovered("2026-12-01", "2026-12-01")).toBe(1);
    expect(daysCovered("2026-12-01", "2026-12-25")).toBe(25);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("covers the clinic's whole last day", () => {
    const { fromMs, toMs } = periodMs({ from: "2026-12-01", to: "2026-12-01" });
    expect(new Date(fromMs).toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(toMs - fromMs).toBe(86_400_000);
  });

  it("finds the first dated session", () => {
    const day = (iso: string) => iso.slice(0, 10);
    expect(earliestDay([null, "2026-05-02T04:00:00Z", "2026-04-02T04:00:00Z", "junk"], day)).toBe("2026-04-02");
    expect(earliestDay([null], day)).toBeNull();
  });
});
