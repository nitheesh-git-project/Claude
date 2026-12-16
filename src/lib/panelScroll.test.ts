import { describe, expect, it } from "vitest";
import { mayNudge, panelScrollTarget, PANEL_SCROLL_MIN_PX, PANEL_SETTLE_MAX_PX } from "@/lib/panelScroll";

// A phone: 844px tall, a 41px debug bar + 56px site bar, a 76px Book bar.
const phone = { viewportHeight: 844, headerBottom: 97, bottomInset: 76, gap: 12 };

describe("panelScrollTarget", () => {
  it("lands the panel's top just under the header", () => {
    // Panel starts 1200px down the screen, page at the top.
    expect(panelScrollTarget({ ...phone, scrollY: 0, panelTop: 1200, panelHeight: 1400 })).toBe(1200 - 97 - 12);
    // Same panel with the page already scrolled 300px.
    expect(panelScrollTarget({ ...phone, scrollY: 300, panelTop: 900, panelHeight: 1400 })).toBe(300 + 900 - 109);
  });

  it("scrolls back up when the panel's top is hidden under the header", () => {
    expect(panelScrollTarget({ ...phone, scrollY: 2000, panelTop: -400, panelHeight: 1400 })).toBe(2000 - 400 - 109);
  });

  it("leaves the page alone when the whole panel is already on screen", () => {
    // A desktop: 900px tall, a 56px bar, no bottom bar, a 700px panel at 150px.
    expect(
      panelScrollTarget({ scrollY: 500, panelTop: 150, panelHeight: 700, viewportHeight: 900, headerBottom: 56, bottomInset: 0, gap: 16 })
    ).toBeNull();
  });

  it("counts the bottom bar: a panel that ends behind it still scrolls", () => {
    expect(panelScrollTarget({ ...phone, scrollY: 0, panelTop: 200, panelHeight: 600 })).toBe(200 - 109);
  });

  it("does not animate a move of a few pixels", () => {
    const at = 1000;
    expect(panelScrollTarget({ ...phone, scrollY: at, panelTop: 97 + 12 + PANEL_SCROLL_MIN_PX - 1, panelHeight: 1400 })).toBeNull();
    expect(panelScrollTarget({ ...phone, scrollY: at, panelTop: 97 + 12 + PANEL_SCROLL_MIN_PX, panelHeight: 1400 })).toBe(at + PANEL_SCROLL_MIN_PX);
  });

  it("never asks for a position above the top of the page", () => {
    expect(panelScrollTarget({ ...phone, scrollY: 10, panelTop: 20, panelHeight: 2000 })).toBe(0);
  });

  it("aims past the header's shrink, since the page under it rises by that much", () => {
    // Desktop at the top: the bar will lose 8px once scrolled.
    expect(
      panelScrollTarget({ scrollY: 0, panelTop: 638, panelHeight: 795, viewportHeight: 900, headerBottom: 98, bottomInset: 0, gap: 16, layoutShift: 8 })
    ).toBe(638 - 8 - 98 - 16);
  });

  it("settles onto the exact spot when forced, however small the move", () => {
    const base = { scrollY: 524, panelTop: 106, panelHeight: 795, viewportHeight: 1080, headerBottom: 98, bottomInset: 0, gap: 16 };
    // Wholly on screen, so an ordinary tap leaves it...
    expect(panelScrollTarget(base)).toBeNull();
    // ...but the settling pass nudges the 8px home, and ignores a 1px wobble.
    expect(panelScrollTarget({ ...base, force: true, minMove: 2 })).toBe(516);
    expect(panelScrollTarget({ ...base, panelTop: 113, force: true, minMove: 2 })).toBeNull();
  });

  it("only nudges a glide that ended near where it was sent", () => {
    expect(mayNudge(516, 524)).toBe(true);
    expect(mayNudge(516, 516 + PANEL_SETTLE_MAX_PX)).toBe(true);
    expect(mayNudge(516, 516 + PANEL_SETTLE_MAX_PX + 1)).toBe(false);
  });
});
