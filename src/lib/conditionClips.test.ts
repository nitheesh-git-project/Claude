import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  CONDITION_CLIP_WIDE_MIN_PX,
  CONDITION_CLIPS,
  conditionClipFor,
  conditionClipSources,
  pickConditionClipSource,
} from "@/lib/conditionClips";

describe("condition clips", () => {
  it("names a clip's three files under /videos/conditions", () => {
    expect(conditionClipSources({ file: "spine", pexelsId: 1, position: "50% 50%" })).toEqual({
      wide: "/videos/conditions/spine-1080.mp4",
      narrow: "/videos/conditions/spine-720.mp4",
      poster: "/videos/conditions/spine-poster.webp",
    });
  });

  it("finds a clip by the catalogue row's link name, and none for a row without one", () => {
    expect(conditionClipFor("spine-conditions")?.file).toBe("spine");
    expect(conditionClipFor("antenatal-postnatal-care")?.position).toBe("76% 50%");
    expect(conditionClipFor("a-condition-added-later")).toBeNull();
    // Never an inherited key.
    expect(conditionClipFor("constructor")).toBeNull();
  });

  it("covers the eight conditions the catalogue launched with", () => {
    expect(Object.keys(CONDITION_CLIPS).sort()).toEqual([
      "antenatal-postnatal-care",
      "general-consultation",
      "musculoskeletal-conditions",
      "neurological-conditions",
      "paediatric-physiotherapy",
      "parkinson-conditions",
      "post-joint-replacement-condition",
      "spine-conditions",
    ]);
  });

  it("loads the small file below 600px and the large one from there", () => {
    const s = conditionClipSources(CONDITION_CLIPS["spine-conditions"]);
    expect(pickConditionClipSource(s, CONDITION_CLIP_WIDE_MIN_PX - 1)).toBe(s.narrow);
    expect(pickConditionClipSource(s, CONDITION_CLIP_WIDE_MIN_PX)).toBe(s.wide);
  });

  it("ships all three files of every listed clip", () => {
    for (const clip of Object.values(CONDITION_CLIPS)) {
      expect(clip.position).toMatch(/^\d{1,3}% \d{1,3}%$/);
      for (const url of Object.values(conditionClipSources(clip))) {
        const path = join(process.cwd(), "public", url);
        expect(existsSync(path), url).toBe(true);
        // Blurred posters compress to a few KB; this catches an empty or truncated file.
        expect(statSync(path).size, url).toBeGreaterThan(2_000);
      }
    }
  });
});
