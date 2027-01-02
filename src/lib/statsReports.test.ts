import { describe, expect, it } from "vitest";
import { BENTO_SECTION_WIDGETS } from "./statsBento";
import { parseStatsReport, STATS_REPORTS } from "./statsReports";

const items = STATS_REPORTS.flatMap((g) => g.items);

describe("the list of reports", () => {
  it("offers each card once, under its own words", () => {
    expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
    expect(new Set(items.map((x) => x.title)).size).toBe(items.length);
  });

  it("lists every card that lives nowhere else, so none is out of reach", () => {
    const listed = new Set(items.map((x) => x.id));
    for (const id of BENTO_SECTION_WIDGETS.reports) expect(listed.has(id), id).toBe(true);
  });

  it("opens only what the list holds", () => {
    expect(parseStatsReport("anSales")?.title).toBe("Total sales by day");
    for (const odd of ["moneyHero", "nope", "", null, undefined, ["anSales"]]) expect(parseStatsReport(odd)).toBeNull();
  });
});
