import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS } from "./adminNav";
import { STATS_DRILL, statsDrillLinks } from "./statsDrill";
import { BENTO_WIDGET_IDS } from "./statsBento";

describe("stats page drill-down links", () => {
  it("gives nobody but a signed-in admin a link into the back office", () => {
    expect(statsDrillLinks(null)).toEqual({});
  });

  it("points every target at a screen that exists", () => {
    for (const t of Object.values(STATS_DRILL)) {
      const section = ADMIN_SECTIONS.find((s) => s.key === t!.section);
      const tab = section?.tabs.find((x) => x.key === t!.tab);
      expect(tab, `${t!.section}:${t!.tab}`).toBeTruthy();
      if (t!.sub) expect(tab?.subs?.some((x) => x.key === t!.sub), `${t!.tab}/${t!.sub}`).toBe(true);
      else expect(tab?.subs).toBeUndefined();
    }
    for (const id of Object.keys(STATS_DRILL)) expect(BENTO_WIDGET_IDS).toContain(id);
  });

  it("opens a list already filtered to what the figure counted", () => {
    const links = statsDrillLinks("full");
    expect(links.unassigned?.href).toBe("/admin/dashboard?section=sessions&tab=all&view=unassigned");
    expect(links.refunds?.href).toBe("/admin/dashboard?section=money&tab=transactions&sub=refunds");
    expect(links.refunds?.label).toBe("Refunds");
  });

  it("never links a desk to a screen its scope does not open", () => {
    const ops = statsDrillLinks("operations");
    expect(ops.refunds).toBeUndefined();
    expect(ops.adminActivity).toBeUndefined();
    expect(ops.unassigned).toBeDefined();
    const finance = statsDrillLinks("finance");
    expect(finance.refunds).toBeDefined();
    expect(finance.conditions).toBeUndefined();
    expect(finance.ops).toBeUndefined();
  });
});
