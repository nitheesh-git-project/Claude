/**
 * The rules behind the public site's clips (useClipPlayback), as plain
 * functions so they are tested without a browser.
 */

/** Start downloading a clip this far before it scrolls into view. */
export const CLIP_PRELOAD_MARGIN = "800px 0px";

/** A clip plays while this share of it is on screen. */
export const CLIP_PLAY_THRESHOLD = 0.25;

/**
 * Whether a rejected play() was the browser refusing to start the clip
 * (iOS Low Power Mode, an autoplay policy) -- as opposed to an ordinary
 * interruption, such as a pause() landing before the play() resolved
 * (AbortError), which needs nothing.
 */
export function isAutoplayRefusal(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "NotAllowedError";
}

/**
 * Whether the play/pause button stays visible (it otherwise appears only on
 * hover and keyboard focus): whenever the clip is not moving for a reason the
 * visitor can act on -- they paused it, the browser refused to start it, or
 * reduced motion held it still.
 */
export function clipControlVisible(s: { stopped: boolean; blocked: boolean; reduced: boolean; playing: boolean }): boolean {
  if (s.playing) return false;
  return s.stopped || s.blocked || s.reduced;
}
