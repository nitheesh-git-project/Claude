import { narrowerThan, type ClipSource } from "@/lib/clipPlayback";

/**
 * The new home page's video clips: one per "How MoveRestore works" step.
 *
 * Each clip lives in `public/videos/home/` as three files made by
 * `scripts/encode-home-clip.mjs` from the owner's Pexels pick:
 *
 *   <file>-1080.mp4   1728x1080, for wider screens
 *   <file>-720.mp4    1152x720, for phones (and anyone asking to save data)
 *   <file>-poster.webp  the clip's first frame, shown at once and kept for
 *                       anyone who has reduced motion turned on
 *
 * Every file is cut to the slot's own 16:10 shape when it is encoded, so the
 * frame the page draws is the frame that was checked: nothing is cropped
 * again by the browser at any screen width.
 *
 * A step whose clip is not listed here keeps its placeholder in the admin
 * preview; the new page cannot be made live until all three are listed
 * (`MIX_HOME_VIDEOS_READY` in homeVariant.ts).
 */
export type HomeClipCode = "V7" | "V5" | "V6";

export const HOME_CLIP_CODES: readonly HomeClipCode[] = ["V7", "V5", "V6"];

export type HomeClip = {
  /** File stem under public/videos/home, e.g. "v7-booking". */
  file: string;
  /** The Pexels video id it was made from (pexels.com/video/<id>). */
  pexelsId: number;
};

/** Public folder the encoded clips are served from. */
export const HOME_CLIP_DIR = "/videos/home";

/** Width (CSS px) from which the 1080 file is used instead of the 720 one. */
export const HOME_CLIP_WIDE_MIN_PX = 768;

/** Filled in as each clip is added. */
export const HOME_CLIPS: Partial<Record<HomeClipCode, HomeClip>> = {
  V7: { file: "v7-booking", pexelsId: 7392977 },
  V5: { file: "v5-video-call", pexelsId: 7195993 },
  V6: { file: "v6-home-exercise", pexelsId: 9058234 },
};

export type HomeClipSources = { wide: string; narrow: string; poster: string };

export function homeClipSources(clip: HomeClip): HomeClipSources {
  const base = `${HOME_CLIP_DIR}/${clip.file}`;
  return { wide: `${base}-1080.mp4`, narrow: `${base}-720.mp4`, poster: `${base}-poster.webp` };
}

export function homeClipFor(code: string, clips: Partial<Record<HomeClipCode, HomeClip>> = HOME_CLIPS): HomeClip | null {
  return (HOME_CLIP_CODES as readonly string[]).includes(code) ? (clips[code as HomeClipCode] ?? null) : null;
}

/** True once every step has its clip. */
export function allHomeClipsReady(clips: Partial<Record<HomeClipCode, HomeClip>> = HOME_CLIPS): boolean {
  return HOME_CLIP_CODES.every((c) => Boolean(clips[c]));
}

/**
 * Which file a screen should load: the small one on a narrow screen or when
 * the visitor's browser asks to save data, the large one otherwise.
 */
/** The same choice as pickHomeClipSource, as `<source>`s for the server HTML. */
export function homeClipSourceList(sources: HomeClipSources): ClipSource[] {
  return [{ src: sources.narrow, media: narrowerThan(HOME_CLIP_WIDE_MIN_PX) }, { src: sources.wide }];
}

export function pickHomeClipSource(
  sources: HomeClipSources,
  viewportWidth: number,
  saveData: boolean
): string {
  return saveData || viewportWidth < HOME_CLIP_WIDE_MIN_PX ? sources.narrow : sources.wide;
}
