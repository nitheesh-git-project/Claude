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

/**
 * One `<source>` of a clip that is in the server HTML. The browser picks the
 * first whose media query matches while it parses the page, so the file
 * starts downloading at once instead of after the page's JavaScript has
 * loaded. List the phone file first: a browser too old to read `media` on a
 * video source takes the first entry.
 */
export type ClipSource = { src: string; media?: string };

/** A media query for "narrower than `px` CSS pixels" (matching `innerWidth < px`). */
export function narrowerThan(px: number): string {
  return `(max-width: ${px - 0.02}px)`;
}

/** Marks every clip `<video>`, so CLIP_BOOT_SCRIPT can find them. */
export const CLIP_VIDEO_ATTR = "data-clip-video";

/** Set on a clip `<video>` once its first frame is moving, for the fade-in. */
export const CLIP_SHOWN_ATTR = "data-shown";

/**
 * Runs in <head> before the body is parsed, so it covers the clips that start
 * on their own (`autoplay`) before React has loaded:
 *
 * - reduced motion: a clip loses `autoplay` (and buffers only its first
 *   frame) as soon as it starts loading, so it never starts on its own and
 *   the visitor's own press of play still works; one that somehow started
 *   is stopped at once;
 * - a clip that is moving gets CLIP_SHOWN_ATTR, which fades it in over its
 *   still frame (the `playing` event can fire before React is listening).
 *
 * The listeners stay on the document, so a clip mounted later is covered too.
 */
export const CLIP_BOOT_SCRIPT = `(function(){try{var rm=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)");var d=document;function clip(e){var v=e.target;return v&&v.tagName==="VIDEO"&&v.hasAttribute("${CLIP_VIDEO_ATTR}")?v:null}d.addEventListener("loadstart",function(e){var v=clip(e);if(v&&v.autoplay&&rm&&rm.matches){v.autoplay=false;v.preload="metadata"}},true);d.addEventListener("play",function(e){var v=clip(e);if(v&&v.autoplay&&rm&&rm.matches){v.autoplay=false;v.pause()}},true);d.addEventListener("playing",function(e){var v=clip(e);if(v)v.setAttribute("${CLIP_SHOWN_ATTR}","")},true)}catch(e){}})();`;
