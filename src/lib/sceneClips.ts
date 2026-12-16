import { narrowerThan, type ClipSource } from "@/lib/clipPlayback";

/**
 * Video clips that stand in for a public page's photograph: a muted loop
 * in the photo's own frame, with the photo's facts still floating on it.
 *
 * Each clip lives in `public/videos/scenes/` as files made by
 * `scripts/encode-home-clip.mjs --dir scenes` from the owner's Pexels pick:
 *
 *   <file>-1080.mp4     the main framing, for wider screens
 *   <file>-720.mp4      the same, for phones (and anyone asking to save data)
 *   <file>-poster.webp  its first frame: in the server HTML at once, and kept
 *                       for anyone who has reduced motion turned on
 *
 * A slot whose shape changes with the screen (the "real benefits" frame is
 * 4:5 on phones and desktops, 4:3 on tablets) also gets a `tablet` cut, its
 * 720 file and poster only, encoded at that shape so the browser never crops
 * the subject out.
 */
export type SceneClipKey = "real-benefits" | "hero-conditions" | "hero-how-it-works" | "hero-home-visit" | "hero-team" | "hero-mission" | "hero-faq" | "hero-hospitals";

export type SceneClip = {
  /** File stem under public/videos/scenes, e.g. "couple-walk-portrait". */
  file: string;
  /** The tablet-shaped cut's file stem, when the slot changes shape there. */
  tablet?: string;
  /** The Pexels video id it was made from (pexels.com/video/<id>). */
  pexelsId: number;
  /** What it shows, for screen readers (the photograph's alt text). */
  label: string;
  /**
   * A hero clip's horizontal focus, 0-100 (default 45): where the crop
   * centres when a narrow screen shows only part of the 16:9 frame, so the
   * subject a page is about stays in view on a portrait tablet.
   */
  heroFocusX?: number;
};

/** Public folder the encoded clips are served from. */
export const SCENE_CLIP_DIR = "/videos/scenes";

/** Width (CSS px) from which the 1080 file is used instead of the 720 one. */
export const SCENE_CLIP_WIDE_MIN_PX = 768;

/** The tablet range (Tailwind's sm up to lg), where a `tablet` cut is used. */
export const SCENE_CLIP_TABLET_MIN_PX = 640;
export const SCENE_CLIP_TABLET_MAX_PX = 1023;

/** The poster's media query for the tablet cut, matching the range above. */
export const SCENE_CLIP_TABLET_MEDIA = `(min-width: ${SCENE_CLIP_TABLET_MIN_PX}px) and (max-width: ${SCENE_CLIP_TABLET_MAX_PX}.98px)`;

export const SCENE_CLIPS: Record<SceneClipKey, SceneClip> = {
  "real-benefits": {
    file: "couple-walk-portrait",
    tablet: "couple-walk-landscape",
    pexelsId: 8795667,
    label: "An older couple walking arm in arm along a park path",
  },
  "hero-hospitals": {
    file: "hospital-xray",
    pexelsId: 8375453,
    label: "A senior doctor in a white coat reviewing a foot X-ray on his tablet",
    // The X-ray on the tablet sits right of centre.
    heroFocusX: 62,
  },
  "hero-faq": {
    file: "faq-explain",
    pexelsId: 4486775,
    label: "A physiotherapist in scrubs talking a patient through something on his tablet, both seated on a sofa",
  },
  "hero-mission": {
    file: "mission-call",
    pexelsId: 7195983,
    label: "A physiotherapist in a headset, seen from behind, watching a patient on her laptop during a video session",
    // The patient on the laptop sits right of centre (the clip is mirrored).
    heroFocusX: 72,
  },
  "hero-team": {
    file: "team-pose",
    pexelsId: 6998091,
    label: "A clinic's team in white coats, standing together and smiling at the camera",
  },
  "hero-home-visit": {
    file: "home-yoga",
    pexelsId: 5991844,
    label: "A physiotherapist steadying an older woman's outstretched arms in a bright room",
  },
  // A hero's clip (PageHero `clip`): 16:9, full bleed behind the hero's
  // words (a band above them on a phone).
  "hero-conditions": {
    file: "consult-talk",
    pexelsId: 4487123,
    label: "A patient describing her symptoms to a physiotherapist, both seated in a bright, quiet room",
  },
  "hero-how-it-works": {
    file: "consult-online",
    pexelsId: 7195663,
    label: "A physiotherapist in scrubs at her laptop, explaining a plan to a patient on a video call",
  },
};

export type SceneClipSources = {
  wide: string;
  narrow: string;
  poster: string;
  tablet: { video: string; poster: string } | null;
};

export function sceneClipSources(clip: SceneClip): SceneClipSources {
  const base = `${SCENE_CLIP_DIR}/${clip.file}`;
  const tablet = clip.tablet ? `${SCENE_CLIP_DIR}/${clip.tablet}` : null;
  return {
    wide: `${base}-1080.mp4`,
    narrow: `${base}-720.mp4`,
    poster: `${base}-poster.webp`,
    tablet: tablet ? { video: `${tablet}-720.mp4`, poster: `${tablet}-poster.webp` } : null,
  };
}

/**
 * Which file a screen should load: the tablet cut in the tablet range when
 * there is one; otherwise the small file on a narrow screen or when the
 * browser asks to save data, the large one elsewhere.
 */
/**
 * The same choice as pickSceneClipSource, as `<source>`s for the server HTML
 * (save-data aside: the browser cannot ask for it in a media query).
 */
export function sceneClipSourceList(sources: SceneClipSources): ClipSource[] {
  if (!sources.tablet) return [{ src: sources.narrow, media: narrowerThan(SCENE_CLIP_WIDE_MIN_PX) }, { src: sources.wide }];
  return [
    { src: sources.narrow, media: narrowerThan(SCENE_CLIP_TABLET_MIN_PX) },
    { src: sources.tablet.video, media: SCENE_CLIP_TABLET_MEDIA },
    { src: sources.wide },
  ];
}

export function pickSceneClipSource(sources: SceneClipSources, viewportWidth: number, saveData: boolean): string {
  if (sources.tablet && viewportWidth >= SCENE_CLIP_TABLET_MIN_PX && viewportWidth <= SCENE_CLIP_TABLET_MAX_PX) {
    return sources.tablet.video;
  }
  return saveData || viewportWidth < SCENE_CLIP_WIDE_MIN_PX ? sources.narrow : sources.wide;
}
