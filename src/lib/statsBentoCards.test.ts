import { describe, expect, it } from "vitest";
import { BENTO_SECTION_WIDGETS, bentoTile, type BentoWidgetId } from "./statsBento";
import { unreadableWidget, type BentoBlock, type BentoWidgetData } from "./statsBentoBlocks";
import { cardShape, isQuietWidget, isZeroText, placeCards, shortCardSpans, tidyBlocks, tidyWidget, widgetSummary } from "./statsBentoCards";

const w = (id: BentoWidgetId, blocks: BentoBlock[], more: Partial<BentoWidgetData> = {}): BentoWidgetData => ({ id, title: id, panes: [{ label: "", blocks }], ...more });
const big = (value: string): BentoBlock => ({ k: "big", value, label: "things" });
const tall: BentoBlock[] = [big("12"), { k: "bars", label: "Per day", values: [1, 2], points: ["a", "b"], tone: "brand", axis: ["a", "b"], unitLabel: "Things", axisLabel: "Date (IST)", height: 120 }, { k: "tiles", items: [{ label: "A", value: "1" }] }];

describe("noughts", () => {
  it("knows a zero from a figure and from words", () => {
    for (const zero of ["0", "₹0", "0%", "-", "0 · ₹0", "₹0.00", "0 min"]) expect(isZeroText(zero), zero).toBe(true);
    for (const not of ["10", "₹1,000", "0 · ₹400", "None", "2.5", "Paid · 3"]) expect(isZeroText(not), not).toBe(false);
  });

  it("drops a chart, a row of tiles, a legend and a list that only hold zeros", () => {
    expect(
      tidyBlocks([
        big("0"),
        { k: "bars", label: "Per day", values: [0, 0], points: ["a", "b"], tone: "brand", axis: ["a", "b"], unitLabel: "Things", axisLabel: "Date (IST)" },
        { k: "tiles", items: [{ label: "A", value: "0", tone: "hi" }, { label: "B", value: "₹0" }] },
        { k: "stack", label: "Split", parts: [{ label: "A", value: "0", weight: 0, tone: "brand" }] },
        { k: "rows", items: [{ label: "A", value: "0" }] },
        { k: "chips", items: [{ text: "Paid · 0", tone: "hi" }] },
      ])
    ).toEqual([big("0")]);
  });

  it("keeps a zero beside a figure, without its colour, and leaves a legend only its real parts", () => {
    const [tiles, stack] = tidyBlocks([
      { k: "tiles", items: [{ label: "New", value: "2", tone: "rose" }, { label: "Resolved", value: "0", tone: "hi" }] },
      { k: "stack", label: "Split", parts: [{ label: "Paid", value: "3", weight: 100, tone: "brand" }, { label: "Failed", value: "0", weight: 0, tone: "rose" }] },
    ]) as [Extract<BentoBlock, { k: "tiles" }>, Extract<BentoBlock, { k: "stack" }>];
    expect(tiles.items.map((i) => i.tone)).toEqual(["rose", undefined]);
    expect(stack.parts.map((p) => p.label)).toEqual(["Paid"]);
  });

  it("never leaves a view blank", () => {
    expect(tidyWidget(w("risk", [{ k: "rows", items: [{ label: "A", value: "0" }] }])).panes[0].blocks).toEqual([{ k: "note", text: "Nothing to show for this time." }]);
  });
});

describe("a card's one line", () => {
  it("names what needs somebody first, and marks it", () => {
    const complaints = w("grievances", [{ k: "tiles", items: [{ label: "In progress", value: "4" }, { label: "Resolved", value: "9", tone: "hi" }, { label: "New", value: "1", tone: "rose" }] }]);
    expect(widgetSummary(complaints)).toEqual({ text: "1 new · 4 in progress", tone: "rose" });
  });

  it("is the sentence when there is only a sentence, and the builder's own words when it gave some", () => {
    expect(widgetSummary(w("ratings", [big("0"), { k: "note", text: "No ratings yet." }]))).toEqual({ text: "No ratings yet." });
    expect(widgetSummary(w("approvals", [{ k: "list", items: [{ title: "T••• K•••", sub: "", chip: { text: "Waiting", tone: "amber" } }] }], { brief: "1 waiting" }))).toEqual({ text: "1 waiting", tone: "amber" });
  });

  it("says a figure with its label, money after its name", () => {
    expect(widgetSummary(w("packages", [big("3")])).text).toBe("3 things");
    expect(widgetSummary(w("moneyOut", [{ k: "stages", items: [{ label: "Therapists", value: "₹400" }] }])).text).toBe("Therapists ₹400");
  });
});

describe("how much room a card gets", () => {
  it("only words is a line, a little is a line that opens, a lot is open", () => {
    expect(cardShape(w("approvals", [{ k: "note", text: "Nobody is waiting." }]))).toBe("line");
    expect(cardShape(w("grievances", [{ k: "tiles", items: [{ label: "New", value: "1" }] }]))).toBe("fold");
    expect(cardShape(w("people", tall))).toBe("full");
  });

  it("a card that could not be read stays open: that has to be seen", () => {
    expect(isQuietWidget(unreadableWidget("ops", "Is everything working?"))).toBe(false);
    expect(cardShape(unreadableWidget("ops", "Is everything working?"))).toBe("full");
  });

  it("a view behind a tab with something in it keeps the card from being a bare sentence", () => {
    const two: BentoWidgetData = { id: "grievances", title: "Complaints", panes: [{ label: "Open", blocks: [{ k: "note", text: "Nothing open." }] }, { label: "All", blocks: [{ k: "tiles", items: [{ label: "Resolved", value: "3" }] }] }] };
    expect(cardShape(two)).toBe("fold");
  });

  it("money in never closes, a nought included", () => {
    expect(cardShape(w("moneyHero", [big("₹0"), { k: "note", text: "None yet." }], { keepOpen: true }))).toBe("full");
  });
});

describe("the page's rows", () => {
  it("short cards fill their rows, however many there are", () => {
    for (let n = 1; n <= 12; n++) {
      const spans = shortCardSpans(n);
      expect(spans).toHaveLength(n);
      let row = 0;
      for (const s of spans) {
        row += s;
        expect(row, `${n}`).toBeLessThanOrEqual(12);
        if (row === 12) row = 0;
      }
      expect(row, `${n}`).toBe(0);
    }
  });

  it("puts the full cards first, then what needs somebody, then what opens, then plain sentences", () => {
    const widgets = {
      approvals: w("approvals", [{ k: "note", text: "Nobody is waiting." }]),
      declined: w("declined", [big("2")]),
      people: w("people", tall),
      healthReviews: w("healthReviews", [{ k: "list", items: [{ title: "A", sub: "", chip: { text: "Waiting", tone: "amber" } }] }]),
    } as unknown as Record<BentoWidgetId, BentoWidgetData>;
    const placed = placeCards(["approvals", "declined", "people", "healthReviews"], widgets, (id) => bentoTile(id).span);
    expect(placed.map((x) => x.id)).toEqual(["people", "healthReviews", "declined", "approvals"]);
    expect(placed.map((x) => x.shape)).toEqual(["full", "fold", "fold", "line"]);
    expect(placed.map((x) => x.span)).toEqual([12, 4, 4, 4]);
    expect(placed.at(-1)?.tablet).toBe(6);
  });

  it("closes a card much shorter than the one beside it, and fills the row without it", () => {
    const list: BentoBlock = { k: "list", items: Array.from({ length: 8 }, (_, i) => ({ title: `${i}`, sub: "" })) };
    const donut: BentoBlock[] = [{ k: "donut", label: "", center: "₹5K", sub: "in all", items: [{ label: "A", value: 1, amount: "₹1", tone: "brand" }] }, { k: "note", text: "x" }];
    const widgets = { refunds: w("refunds", [list]), moneyStatus: w("moneyStatus", donut), pl: w("pl", tall), business: w("business", tall) } as unknown as Record<BentoWidgetId, BentoWidgetData>;
    const placed = placeCards(["refunds", "moneyStatus", "pl", "business"], widgets, (id) => bentoTile(id).span);
    expect(placed.map((x) => [x.id, x.shape])).toEqual([["refunds", "full"], ["pl", "full"], ["business", "full"], ["moneyStatus", "fold"]]);
    expect(placed.map((x) => x.span)).toEqual([12, 4, 8, 12]);
  });

  it("a page with only small cards stands them open rather than showing a page of closed lines", () => {
    const widgets = { ops: w("ops", [big("3")]), messages: w("messages", [big("4")]), announcements: w("announcements", [{ k: "note", text: "None." }]) } as unknown as Record<BentoWidgetId, BentoWidgetData>;
    expect(placeCards(["ops", "messages", "announcements"], widgets, (id) => bentoTile(id).span).map((x) => x.shape)).toEqual(["full", "full", "line"]);
  });

  it("no card is lost, whatever each one holds", () => {
    for (const ids of Object.values(BENTO_SECTION_WIDGETS)) {
      const widgets = Object.fromEntries(ids.map((id, i) => [id, w(id, i % 3 === 0 ? tall : i % 3 === 1 ? [big("1")] : [{ k: "note", text: "None." }])])) as Record<BentoWidgetId, BentoWidgetData>;
      expect(placeCards(ids, widgets, (id) => bentoTile(id).span).map((x) => x.id).sort()).toEqual([...ids].sort());
    }
  });
});
