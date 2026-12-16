import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  allHomeClipsReady,
  HOME_CLIP_CODES,
  HOME_CLIPS,
  HOME_CLIP_WIDE_MIN_PX,
  homeClipFor,
  homeClipSources,
  pickHomeClipSource,
} from "@/lib/homeClips";
import { MIX_HOME_VIDEOS_READY } from "@/lib/homeVariant";

const clip = { file: "v6-exercise", pexelsId: 123 };

describe("home clips", () => {
  it("names the three files of a clip under /videos/home", () => {
    expect(homeClipSources(clip)).toEqual({
      wide: "/videos/home/v6-exercise-1080.mp4",
      narrow: "/videos/home/v6-exercise-720.mp4",
      poster: "/videos/home/v6-exercise-poster.webp",
    });
  });

  it("gives a narrow screen or a save-data browser the small file", () => {
    const s = homeClipSources(clip);
    expect(pickHomeClipSource(s, 390, false)).toBe(s.narrow);
    expect(pickHomeClipSource(s, HOME_CLIP_WIDE_MIN_PX - 1, false)).toBe(s.narrow);
    expect(pickHomeClipSource(s, HOME_CLIP_WIDE_MIN_PX, false)).toBe(s.wide);
    expect(pickHomeClipSource(s, 1920, true)).toBe(s.narrow);
  });

  it("is ready only once every step has its clip", () => {
    expect(allHomeClipsReady({})).toBe(false);
    expect(allHomeClipsReady({ V7: clip, V5: clip })).toBe(false);
    expect(allHomeClipsReady({ V7: clip, V5: clip, V6: clip })).toBe(true);
    expect(MIX_HOME_VIDEOS_READY).toBe(allHomeClipsReady());
  });

  it("finds a step's clip by its code, and nothing for an unknown code", () => {
    expect(homeClipFor("V6", { V6: clip })).toBe(clip);
    expect(homeClipFor("V5", { V6: clip })).toBeNull();
    expect(homeClipFor("V9", { V6: clip })).toBeNull();
  });

  // A listed clip whose files were never committed would be a broken frame
  // on the live page.
  it.each(HOME_CLIP_CODES.filter((c) => HOME_CLIPS[c]))("has every file of %s in public/", (code) => {
    const sources = homeClipSources(HOME_CLIPS[code]!);
    for (const path of Object.values(sources)) {
      const onDisk = join(process.cwd(), "public", path);
      expect(existsSync(onDisk), path).toBe(true);
      // Small enough to load quickly on a phone.
      const limit = path.endsWith("-720.mp4") ? 3 : path.endsWith("-1080.mp4") ? 6 : 0.25;
      expect(statSync(onDisk).size / 1024 / 1024, path).toBeLessThan(limit);
    }
  });
});
