import { describe, expect, it } from "vitest";
import { compareFigures } from "./statsCompare";
import { blockLines } from "./statsBentoBlocks";

const VS = "vs the 7 days before";

describe("compareFigures: a figure against the stretch before it", () => {
  it("rounds a rise to whole percent and calls it good when up is good", () => {
    const d = compareFigures(112, 100, VS, "up");
    expect(d).toMatchObject({ dir: "up", pct: 12, text: "▲ 12%", sense: "good" });
    expect(d.aria).toBe("Up 12% vs the 7 days before");
  });

  it("calls a rise bad when down is good (refunds, abandoned checkouts)", () => {
    expect(compareFigures(150, 100, VS, "down")).toMatchObject({ dir: "up", text: "▲ 50%", sense: "bad" });
    expect(compareFigures(50, 100, VS, "down")).toMatchObject({ dir: "down", pct: -50, text: "▼ 50%", sense: "good" });
  });

  it("is neutral when neither way is better", () => {
    expect(compareFigures(80, 100, VS, "none").sense).toBe("neutral");
  });

  it("says it was none, not an infinite percentage, when there was nothing before", () => {
    const d = compareFigures(5, 0, VS, "up");
    expect(d).toMatchObject({ dir: "new", pct: null, text: "Up from 0", sense: "good" });
    expect(d.aria).toBe("Up from 0 vs the 7 days before");
  });

  it("says No change when both stretches are empty or the change is under half a percent", () => {
    expect(compareFigures(0, 0, VS, "up")).toMatchObject({ dir: "flat", text: "No change", sense: "neutral" });
    expect(compareFigures(1003, 1000, VS, "up")).toMatchObject({ dir: "flat", pct: 0, text: "No change" });
  });

  it("never shows 0% for a real change, and says how many times past ten-fold", () => {
    expect(compareFigures(1006, 1000, VS, "up").text).toBe("▲ 1%");
    expect(compareFigures(2400, 100, VS, "up").text).toBe("▲ 24×");
  });

  it("below zero says which way it moved, never a made-up percentage or no change", () => {
    expect(compareFigures(-1550, 0, VS, "up")).toMatchObject({ dir: "down", pct: null, text: "▼ Lower", sense: "bad", aria: `Lower ${VS}` });
    expect(compareFigures(-100, 400, VS, "up")).toMatchObject({ text: "▼ Lower", sense: "bad" });
    expect(compareFigures(500, -200, VS, "up")).toMatchObject({ dir: "up", text: "▲ Higher", sense: "good" });
    expect(compareFigures(-200, -200, VS, "up").text).toBe("No change");
  });

  it("treats a figure that could not be counted as nothing rather than NaN", () => {
    expect(compareFigures(Number.NaN, 10, VS, "up")).toMatchObject({ dir: "down", text: "▼ 100%" });
  });
});

describe("the report carries the change beside the figure", () => {
  it("writes the comparison as its own line after the figure", () => {
    const delta = compareFigures(112, 100, VS, "up");
    expect(blockLines([{ k: "big", value: "₹1,120", label: "Money in", delta }])).toEqual([
      ["Money in", "₹1,120"],
      ["Change", "Up 12% vs the 7 days before"],
    ]);
  });
});
