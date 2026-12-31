import { narrowerThan, type ClipSource } from "@/lib/clipPlayback";
import { launchConditionFor, type LaunchCondition } from "@/lib/launchConditions";

/**
 * The film behind the new home page's "You picked" panel: one muted loop per
 * condition, played softly blurred under a wash so the words stay crisp.
 *
 * Each clip lives in `public/videos/conditions/` as three files made by
 * `scripts/encode-home-clip.mjs --dir conditions --blur 4` from the owner's
 * Pexels pick (the blur is baked in, so the browser runs no filter):
 *
 *   <file>-1080.mp4     1728x1080, for wider screens
 *   <file>-720.mp4      1152x720, for phones
 *   <file>-poster.webp  its first frame: in the server HTML at once, and all
 *                       that is shown to anyone with reduced motion on or
 *                       asking to save data, until they press play
 *
 * Keyed by launch condition, found from the catalogue row's link name
 * (launchConditions.ts lists every name one goes by: staging and the live
 * site use different ones). A condition the owner adds later has no film and
 * keeps the plain white panel until it is listed there and here.
 */
export type ConditionClip = {
  /** File stem under public/videos/conditions, e.g. "spine". */
  file: string;
  /** The Pexels video id it was made from (pexels.com/video/<id>). */
  pexelsId: number;
  /** CSS object-position: keeps the subject in view where the frame is cropped (phones, tablets). */
  position: string;
};

/** Public folder the encoded clips are served from. */
export const CONDITION_CLIP_DIR = "/videos/conditions";

/** Width (CSS px) from which the 1080 file is used instead of the 720 one. */
export const CONDITION_CLIP_WIDE_MIN_PX = 600;

export const CONDITION_CLIPS: Record<LaunchCondition, ConditionClip> = {
  general: { file: "general-consultation", pexelsId: 8375757, position: "55% 50%" },
  musculoskeletal: { file: "musculoskeletal", pexelsId: 6891855, position: "55% 50%" },
  neurological: { file: "neurological", pexelsId: 11075640, position: "55% 50%" },
  parkinson: { file: "parkinson", pexelsId: 9058017, position: "52% 50%" },
  "joint-replacement": { file: "post-joint-replacement", pexelsId: 9058234, position: "45% 50%" },
  spine: { file: "spine", pexelsId: 6767713, position: "50% 50%" },
  // The belly sits at 80% across: pulled into view on narrow screens.
  "pregnancy-postnatal": { file: "antenatal-postnatal", pexelsId: 6952794, position: "76% 50%" },
  paediatric: { file: "paediatric", pexelsId: 7831166, position: "55% 50%" },
};

/** The clip for a catalogue row's link name, or null when it has none. */
export function conditionClipFor(linkKey: string): ConditionClip | null {
  const condition = launchConditionFor(linkKey);
  return condition ? CONDITION_CLIPS[condition] : null;
}

export type ConditionClipSources = { wide: string; narrow: string; poster: string };

export function conditionClipSources(clip: ConditionClip): ConditionClipSources {
  const base = `${CONDITION_CLIP_DIR}/${clip.file}`;
  return { wide: `${base}-1080.mp4`, narrow: `${base}-720.mp4`, poster: `${base}-poster.webp` };
}

/** The same choice as pickConditionClipSource, as `<source>`s for the server HTML. */
export function conditionClipSourceList(sources: ConditionClipSources): ClipSource[] {
  return [{ src: sources.narrow, media: narrowerThan(CONDITION_CLIP_WIDE_MIN_PX) }, { src: sources.wide }];
}

/** Which file a screen should load: the small one below 600px, the large one from there. */
export function pickConditionClipSource(sources: ConditionClipSources, viewportWidth: number): string {
  return viewportWidth < CONDITION_CLIP_WIDE_MIN_PX ? sources.narrow : sources.wide;
}
