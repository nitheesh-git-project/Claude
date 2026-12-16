import { describe, expect, it } from "vitest";
import {
  CLIP_BOOT_SCRIPT,
  CLIP_SHOWN_ATTR,
  CLIP_VIDEO_ATTR,
  clipControlVisible,
  isAutoplayRefusal,
  narrowerThan,
  type ClipSource,
} from "@/lib/clipPlayback";
import { pickSceneClipSource, SCENE_CLIPS, sceneClipSourceList, sceneClipSources } from "@/lib/sceneClips";
import { HOME_CLIPS, homeClipSourceList, homeClipSources, pickHomeClipSource } from "@/lib/homeClips";
import {
  CONDITION_CLIPS,
  conditionClipSourceList,
  conditionClipSources,
  pickConditionClipSource,
} from "@/lib/conditionClips";

describe("isAutoplayRefusal", () => {
  it("is the browser refusing to start, not an interrupted play", () => {
    expect(isAutoplayRefusal(new DOMException("blocked", "NotAllowedError"))).toBe(true);
    expect(isAutoplayRefusal({ name: "NotAllowedError" })).toBe(true);
    expect(isAutoplayRefusal(new DOMException("paused", "AbortError"))).toBe(false);
    expect(isAutoplayRefusal(new Error("network"))).toBe(false);
    expect(isAutoplayRefusal(null)).toBe(false);
    expect(isAutoplayRefusal("NotAllowedError")).toBe(false);
  });
});

describe("clipControlVisible", () => {
  const base = { stopped: false, blocked: false, reduced: false, playing: false };
  it("hides the button while the clip plays, whatever else is true", () => {
    expect(clipControlVisible({ stopped: true, blocked: true, reduced: true, playing: true })).toBe(false);
  });
  it("shows it when the visitor paused, the browser refused, or reduced motion holds it", () => {
    expect(clipControlVisible({ ...base, stopped: true })).toBe(true);
    expect(clipControlVisible({ ...base, blocked: true })).toBe(true);
    expect(clipControlVisible({ ...base, reduced: true })).toBe(true);
  });
  it("leaves it hidden while a clip is only loading", () => {
    expect(clipControlVisible(base)).toBe(false);
  });
});

// A width-only reading of the media queries the source lists use.
function matches(media: string | undefined, width: number): boolean {
  if (!media) return true;
  return media.split(" and ").every((part) => {
    const m = /\((min|max)-width: ([\d.]+)px\)/.exec(part);
    if (!m) throw new Error(`unexpected media query: ${part}`);
    return m[1] === "min" ? width >= Number(m[2]) : width <= Number(m[2]);
  });
}
const firstMatch = (list: ClipSource[], width: number) => list.find((s) => matches(s.media, width))?.src;
const WIDTHS = [320, 390, 412, 599, 600, 639, 640, 767, 768, 820, 1023, 1024, 1280, 1440, 1920];

describe("clip sources in the server HTML", () => {
  it("narrowerThan matches innerWidth < px", () => {
    expect(narrowerThan(768)).toBe("(max-width: 767.98px)");
    expect(matches(narrowerThan(768), 767)).toBe(true);
    expect(matches(narrowerThan(768), 768)).toBe(false);
  });

  it("pick the same file the script would, at every width", () => {
    const scene = sceneClipSources(SCENE_CLIPS["real-benefits"]);
    const home = homeClipSources(Object.values(HOME_CLIPS)[0]!);
    const condition = conditionClipSources(Object.values(CONDITION_CLIPS)[0]!);
    for (const w of WIDTHS) {
      expect(firstMatch(sceneClipSourceList(scene), w)).toBe(pickSceneClipSource(scene, w, false));
      expect(firstMatch(homeClipSourceList(home), w)).toBe(pickHomeClipSource(home, w, false));
      expect(firstMatch(conditionClipSourceList(condition), w)).toBe(pickConditionClipSource(condition, w));
    }
  });

  it("list the phone file first, for browsers that ignore media on a video source", () => {
    const scene = sceneClipSources(SCENE_CLIPS["real-benefits"]);
    expect(sceneClipSourceList(scene)[0].src).toBe(scene.narrow);
    expect(sceneClipSourceList({ ...scene, tablet: null })[0].src).toBe(scene.narrow);
    expect(homeClipSourceList(homeClipSources(Object.values(HOME_CLIPS)[0]!))[0].src).toMatch(/-720\.mp4$/);
  });
});

describe("CLIP_BOOT_SCRIPT", () => {
  function boot(reduced: boolean) {
    const handlers: Record<string, (e: { target: unknown }) => void> = {};
    const document = { addEventListener: (type: string, fn: (e: { target: unknown }) => void) => (handlers[type] = fn) };
    const window = { matchMedia: () => ({ matches: reduced }) };
    new Function("window", "document", CLIP_BOOT_SCRIPT)(window, document);
    const video = (clip = true) => {
      const attrs = new Set<string>(clip ? [CLIP_VIDEO_ATTR] : []);
      return {
        tagName: "VIDEO",
        autoplay: true,
        preload: "auto",
        paused: false,
        hasAttribute: (n: string) => attrs.has(n),
        setAttribute: (n: string) => attrs.add(n),
        pause() {
          this.paused = true;
        },
        attrs,
      };
    };
    const fire = (type: string, target: unknown) => handlers[type]?.({ target });
    return { video, fire };
  }

  it("keeps a clip still under reduced motion, so a later press of play works", () => {
    const { video, fire } = boot(true);
    const v = video();
    fire("loadstart", v);
    expect(v.autoplay).toBe(false);
    expect(v.preload).toBe("metadata");
    // The visitor's own play is not undone.
    fire("play", v);
    expect(v.paused).toBe(false);
  });

  it("stops a reduced-motion clip that started before it lost autoplay", () => {
    const { video, fire } = boot(true);
    const v = video();
    fire("play", v);
    expect(v.paused).toBe(true);
    expect(v.autoplay).toBe(false);
  });

  it("leaves autoplay alone otherwise, and marks a moving clip shown", () => {
    const { video, fire } = boot(false);
    const v = video();
    fire("loadstart", v);
    fire("play", v);
    expect(v.autoplay).toBe(true);
    expect(v.paused).toBe(false);
    fire("playing", v);
    expect(v.attrs.has(CLIP_SHOWN_ATTR)).toBe(true);
  });

  it("ignores videos that are not clips", () => {
    const { video, fire } = boot(true);
    const v = video(false);
    fire("loadstart", v);
    fire("playing", v);
    expect(v.autoplay).toBe(true);
    expect(v.attrs.has(CLIP_SHOWN_ATTR)).toBe(false);
  });
});
