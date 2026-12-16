import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  canMakeLive,
  HOME_PREVIEW_PATH,
  isHomeVariant,
  resolveHomeVariant,
  wantsHomePreview,
} from "@/lib/homeVariant";

describe("home variant", () => {
  it("never lets the new page go live before its videos", () => {
    expect(canMakeLive("classic", false)).toBe(true);
    expect(canMakeLive("mix", false)).toBe(false);
    expect(canMakeLive("mix", true)).toBe(true);
  });

  it("the update-setting route enforces it, not just the button", () => {
    const route = readFileSync("src/app/api/admin/update-setting/route.ts", "utf8");
    expect(route).toMatch(/!canMakeLive\(value\)/);
  });

  it("the new home page draws video rows only in the preview or once every clip is in", () => {
    const page = readFileSync("src/components/home/mix/MixHome.tsx", "utf8");
    expect(page).toContain("showVideos={preview || allHomeClipsReady()}");
    // A step without its clip keeps the placeholder, which only the preview reaches.
    const steps = readFileSync("src/components/home/mix/MixSteps.tsx", "utf8");
    expect(steps).toMatch(/s\.clip \? <StepClip clip=\{s\.clip\} \/> : <VideoSlot/);
  });

  it("shows the current page unless the new one was saved", () => {
    expect(resolveHomeVariant("mix")).toBe("mix");
    expect(resolveHomeVariant("classic")).toBe("classic");
    expect(resolveHomeVariant(null)).toBe("classic");
    expect(resolveHomeVariant(undefined)).toBe("classic");
    expect(resolveHomeVariant("MIX")).toBe("classic");
    expect(resolveHomeVariant(1)).toBe("classic");
  });

  it("accepts only the two stored values", () => {
    expect(isHomeVariant("classic")).toBe(true);
    expect(isHomeVariant("mix")).toBe(true);
    expect(isHomeVariant("")).toBe(false);
    expect(isHomeVariant(null)).toBe(false);
  });

  it("treats only the exact cookie value as a preview request", () => {
    expect(wantsHomePreview("1")).toBe(true);
    expect(wantsHomePreview(undefined)).toBe(false);
    expect(wantsHomePreview("true")).toBe(false);
  });

  it("matches the column's CHECK in schema.sql", () => {
    const schema = readFileSync("supabase/schema.sql", "utf8");
    expect(schema).toContain("home_variant in ('classic', 'mix')");
  });

  // The preview page re-checks the admin session itself; the cookie alone
  // must never be what lets somebody see it.
  it("the preview page checks the admin session and is never indexed", () => {
    const page = readFileSync(`src/app${HOME_PREVIEW_PATH}/page.tsx`, "utf8");
    expect(page).toContain("getAdminContext()");
    expect(page).toContain('dynamic = "force-dynamic"');
    expect(page).toMatch(/robots:\s*\{\s*index:\s*false/);
  });
});
