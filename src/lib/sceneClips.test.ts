import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  pickSceneClipSource,
  SCENE_CLIP_TABLET_MAX_PX,
  SCENE_CLIP_TABLET_MEDIA,
  SCENE_CLIP_TABLET_MIN_PX,
  SCENE_CLIP_WIDE_MIN_PX,
  SCENE_CLIPS,
  sceneClipSources,
} from "@/lib/sceneClips";

const plain = { file: "walk", pexelsId: 1, label: "A walk" };
const shaped = { ...plain, tablet: "walk-wide" };

describe("scene clips", () => {
  it("names a clip's files under /videos/scenes", () => {
    expect(sceneClipSources(plain)).toEqual({
      wide: "/videos/scenes/walk-1080.mp4",
      narrow: "/videos/scenes/walk-720.mp4",
      poster: "/videos/scenes/walk-poster.webp",
      tablet: null,
    });
    expect(sceneClipSources(shaped).tablet).toEqual({
      video: "/videos/scenes/walk-wide-720.mp4",
      poster: "/videos/scenes/walk-wide-poster.webp",
    });
  });

  it("gives tablets the tablet cut, and everyone else the main one by width and save-data", () => {
    const s = sceneClipSources(shaped);
    expect(pickSceneClipSource(s, 390, false)).toBe(s.narrow);
    expect(pickSceneClipSource(s, SCENE_CLIP_TABLET_MIN_PX, false)).toBe(s.tablet!.video);
    expect(pickSceneClipSource(s, SCENE_CLIP_TABLET_MAX_PX, true)).toBe(s.tablet!.video);
    expect(pickSceneClipSource(s, SCENE_CLIP_TABLET_MAX_PX + 1, false)).toBe(s.wide);
    expect(pickSceneClipSource(s, 1440, true)).toBe(s.narrow);

    const p = sceneClipSources(plain);
    expect(pickSceneClipSource(p, SCENE_CLIP_WIDE_MIN_PX - 1, false)).toBe(p.narrow);
    expect(pickSceneClipSource(p, SCENE_CLIP_WIDE_MIN_PX, false)).toBe(p.wide);
  });

  it("keeps the poster's media query on the same range the player uses", () => {
    expect(SCENE_CLIP_TABLET_MEDIA).toBe(
      `(min-width: ${SCENE_CLIP_TABLET_MIN_PX}px) and (max-width: ${SCENE_CLIP_TABLET_MAX_PX}.98px)`
    );
  });

  it("ships every file each listed clip can load", () => {
    for (const clip of Object.values(SCENE_CLIPS)) {
      expect(clip.label.length).toBeGreaterThan(10);
      const s = sceneClipSources(clip);
      const files = [s.wide, s.narrow, s.poster, ...(s.tablet ? [s.tablet.video, s.tablet.poster] : [])];
      for (const url of files) {
        const path = join(process.cwd(), "public", url);
        expect(existsSync(path), url).toBe(true);
        expect(statSync(path).size, url).toBeGreaterThan(10_000);
      }
    }
  });
});
