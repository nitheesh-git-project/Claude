import { describe, expect, it } from "vitest";
import {
  HoldRegistry,
  holdCeilingMs,
  LOADER_ESCAPE_AFTER_MS,
  NAVIGATION_HOLD_CEILING_MS,
  WORK_HOLD_CEILING_MS,
} from "@/lib/navigationHold";

describe("navigation holds", () => {
  it("every hold has a ceiling, and the loader offers a way out before a navigation hold expires", () => {
    expect(holdCeilingMs("navigation")).toBe(NAVIGATION_HOLD_CEILING_MS);
    expect(holdCeilingMs("work")).toBe(WORK_HOLD_CEILING_MS);
    expect(LOADER_ESCAPE_AFTER_MS).toBeLessThan(NAVIGATION_HOLD_CEILING_MS);
    expect(NAVIGATION_HOLD_CEILING_MS).toBeLessThanOrEqual(10_000);
  });

  it("a hold releases once, whoever releases it first", () => {
    const r = new HoldRegistry();
    const a = r.add("navigation");
    expect(r.count("navigation")).toBe(1);
    expect(r.release(a)).toBe(true);
    expect(r.release(a)).toBe(false);
    expect(r.count()).toBe(0);
  });

  it("arriving ends every navigation hold but leaves a save in flight alone", () => {
    const r = new HoldRegistry();
    const link = r.add("navigation");
    r.add("navigation");
    r.add("work");
    expect(r.releaseAll("navigation")).toHaveLength(2);
    expect(r.count("navigation")).toBe(0);
    expect(r.count("work")).toBe(1);
    // The link's own release, arriving late, is a no-op rather than a negative count.
    expect(r.release(link)).toBe(false);
    expect(r.count()).toBe(1);
  });

  it("a back/forward restore clears everything", () => {
    const r = new HoldRegistry();
    r.add("navigation");
    r.add("work");
    r.releaseAll();
    expect(r.count()).toBe(0);
  });
});
