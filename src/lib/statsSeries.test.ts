import { describe, expect, it } from "vitest";
import { istDayStart, parseBentoFilters } from "./statsBento";
import { averageSeries, axisPicks, chartFacts, bucketOf, daySpanLabel, istMonthStart, ratioSeries, seriesBuckets, seriesScale, seriesTickText, seriesValueText, sumByBucket, withoutFuture } from "./statsSeries";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 10 Dec 2026, 14:46 IST.
const NOW = Date.parse("2026-12-10T09:16:00Z");
const range = (r: string, more: Record<string, string> = {}) => parseBentoFilters((k) => ({ range: r, ...more })[k], NOW);

describe("a range cut into points", () => {
  it("cuts seven days by day and lines the week before up under it", () => {
    const k = seriesBuckets(range("7d"), NOW);
    expect(k.now.points).toEqual(["4 Dec", "5 Dec", "6 Dec", "7 Dec", "8 Dec", "9 Dec", "10 Dec"]);
    expect(k.now.label).toBe("4 Dec – 10 Dec");
    expect(k.before?.label).toBe("27 Nov – 3 Dec");
    expect(k.before?.points[0]).toBe("27 Nov");
    expect(k.now.starts.map((t, i) => t - k.before!.starts[i])).toEqual(Array(7).fill(7 * DAY));
    expect(k.futureFrom).toBe(7);
  });

  it("cuts today by hour, in IST, and knows which hours have not come", () => {
    const k = seriesBuckets(range("today"), NOW);
    expect(k.now.points).toHaveLength(24);
    expect([k.now.points[0], k.now.points[12], k.now.points[23]]).toEqual(["12 AM", "12 PM", "11 PM"]);
    expect(k.now.names[14]).toBe("2 PM, 10 Dec");
    // 14:46: the 2 PM hour has begun, 3 PM has not.
    expect(k.futureFrom).toBe(15);
    expect(withoutFuture(k.now.starts.map(() => 0), k.futureFrom).slice(14, 16)).toEqual([0, null]);
  });

  it("a short window counts back from now, and says so", () => {
    const k = seriesBuckets(range("1h"), NOW);
    expect(k.now.points).toHaveLength(12);
    expect(k.now.toMs - k.now.starts[0]).toBe(HOUR);
    expect(k.before?.toMs).toBe(k.now.starts[0]);
    expect(seriesBuckets(range("15m"), NOW).now.points).toHaveLength(15);
  });

  it("all time runs by month from the first thing there is, with nothing before it", () => {
    const k = seriesBuckets(range("all"), NOW, Date.parse("2026-06-20T00:00:00Z"));
    expect(k.now.points).toEqual(["Jun 2026", "Jul 2026", "Aug 2026", "Sept 2026", "Oct 2026", "Nov 2026", "Dec 2026"]);
    expect(k.before).toBeNull();
    // A clinic days old still has a month of days to show.
    expect(seriesBuckets(range("all"), NOW, null).now.points).toHaveLength(30);
  });

  it("a rate takes several days to a point on a long range, and stays daily on a short one", () => {
    const k = seriesBuckets(range("30d"), NOW, null, true);
    expect(k.now.points).toHaveLength(6);
    expect(k.now.names[0]).toBe("11 Nov – 15 Nov");
    expect(k.now.names[5]).toBe("6 Dec – 10 Dec");
    expect(seriesBuckets(range("90d"), NOW, null, true).now.points).toHaveLength(13);
    expect(seriesBuckets(range("7d"), NOW, null, true).now.points).toHaveLength(7);
  });
});

describe("counting into points", () => {
  const { now } = seriesBuckets(range("7d"), NOW);
  it("puts a row in the day it fell on, by the clinic's clock", () => {
    // 00:10 IST on 6 Dec is still 5 Dec in UTC.
    expect(bucketOf(now, Date.parse("2026-12-05T18:40:00Z"))).toBe(2);
    expect(bucketOf(now, now.starts[0] - 1)).toBe(-1);
    expect(bucketOf(now, now.toMs)).toBe(-1);
    expect(bucketOf(now, null)).toBe(-1);
  });

  it("adds up to the whole, and a point with nothing to divide by is a gap", () => {
    const rows = [0, 0, 3, 6].map((i, n) => ({ t: now.starts[i] + HOUR, v: n + 1 }));
    expect(sumByBucket(now, rows, (r) => r.t, (r) => r.v)).toEqual([3, 0, 0, 3, 0, 0, 4]);
    expect(ratioSeries([1, 0, 0], [2, 4, 0])).toEqual([50, 0, null]);
    expect(averageSeries([900, 0], [3, 0])).toEqual([300, null]);
  });
});

describe("the scale and its words", () => {
  it("tops out at a clean figure, from zero", () => {
    expect(seriesScale([3, null, 7], "count")).toEqual({ lo: 0, hi: 8, ticks: [0, 4, 8] });
    expect(seriesScale([], "count").hi).toBe(2);
    expect(seriesScale([1_429_200], "paise").ticks).toEqual([0, 1_000_000, 2_000_000]);
    expect(seriesScale([91], "pct").hi).toBe(100);
  });

  it("goes below zero when refunds beat sales, and does not crowd a shallow dip", () => {
    expect(seriesScale([100_000, -100_000], "paise")).toEqual({ lo: -100_000, hi: 100_000, ticks: [-100_000, 0, 100_000] });
    const shallow = seriesScale([1_429_200, -30_000], "paise");
    expect(shallow.lo).toBeLessThan(-29_999);
    expect(shallow.ticks[0]).toBe(0);
  });

  it("writes money, shares and counts", () => {
    expect(seriesValueText(-49_900, "paise")).toBe("-₹499");
    expect(seriesValueText(37.46, "pct")).toBe("37.5%");
    expect(seriesTickText(2_000_000, "paise")).toBe("₹20K");
    // As many names as fit, always the newest, evenly apart.
    expect(axisPicks(30, 480)).toEqual([1, 5, 9, 13, 17, 21, 25, 29]);
    expect(axisPicks(30, 120)).toEqual([13, 29]);
    expect(axisPicks(1, 300)).toEqual([0]);
    expect(daySpanLabel(istDayStart(NOW), istDayStart(NOW) + DAY)).toBe("10 Dec");
    expect(istMonthStart(NOW, -11)).toBe(Date.parse("2025-12-31T18:30:00Z"));
  });

  it("says a chart in words: its total, its average, its best point; a rate has no total", () => {
    const names = ["1 Dec", "2 Dec", "3 Dec"];
    expect(chartFacts({ values: [2, null, 4], names, unit: "count", each: "day" })).toEqual([{ label: "Total", value: "6" }, { label: "Average a day", value: "3" }, { label: "Best day", value: "4", tail: "3 Dec" }]);
    expect(chartFacts({ values: [50, 100, null], names, unit: "pct", each: "day", average: true, overall: 66.67 }).map((f) => f.label)).toEqual(["Overall", "Best day"]);
    expect(chartFacts({ values: [null, null, null], names, unit: "count", each: "day" })).toEqual([]);
  });
});
