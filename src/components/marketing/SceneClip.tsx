"use client";

import { useRef, useState } from "react";
import {
  pickSceneClipSource,
  sceneClipSourceList,
  sceneClipSources,
  SCENE_CLIP_TABLET_MEDIA,
  type SceneClip as Clip,
} from "@/lib/sceneClips";
import { useClipPlayback } from "@/lib/useClipPlayback";
import { withAv1 } from "@/lib/clipPlayback";

/**
 * A muted, looping clip in place of a photograph. It fills its parent (which
 * keeps the photo's frame and rounding), so whatever floats on the photo
 * stays where it was.
 *
 * - The still frame is in the server HTML, as a <picture> that already picks
 *   the tablet cut by media query, so the box is filled at once in the right
 *   framing and never jumps. The video's `<source>`s are in the server HTML
 *   too, with `autoplay`, so the browser fetches the right file for the
 *   screen while it parses the page and starts it the moment it can --
 *   without waiting for the page's JavaScript -- and it fades in over the
 *   still once it moves (CLIP_BOOT_SCRIPT, useClipPlayback, which also
 *   shows the button and starts the clip on the next tap when a browser
 *   refuses to autoplay it).
 * - It plays only while on screen, and never on its own for anyone who has
 *   reduced motion turned on: they keep the still and can press play.
 * - In a hero (`priority`) the still is the page's largest element, so it is
 *   fetched ahead of everything else and the box is never empty.
 * - A click or tap on it pauses or plays; the button appears on mouse
 *   hover, on keyboard focus, and whenever the clip is stopped, so there is
 *   always a visible way to start it again. The still carries the alt text;
 *   the video itself is hidden from screen readers.
 */
export default function SceneClip({ clip, priority = false, variant = "frame" }: {
  clip: Clip;
  /** The page's largest element (a hero's clip): its still is fetched first. */
  priority?: boolean;
  /** "hero": the clip is a full-bleed page background (PageHero), so its
   *  pause button is always on screen and sits above the hero's scrim and
   *  words; "frame": a clip in a photo's box, button on hover. */
  variant?: "frame" | "hero";
}) {
  const sources = sceneClipSources(clip);
  // A hero's clip is cropped at the sides on a portrait screen: keep the
  // centre a little left, where the pair sits. Wide screens crop nothing sideways.
  const focusStyle =
    variant === "hero" ? { objectPosition: `${clip.heroFocusX ?? 45}% 50%` } : undefined;
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Shown over the still once the first frame is up; kept after a pause.
  const [shown, setShown] = useState(false);
  const { preloadFor, playing, showButton, toggle, onPlay, onPause } = useClipPlayback({
    boxRef,
    clipKey: clip.file,
    getVideo: () => videoRef.current,
    pick: (_key, width, saveData) => pickSceneClipSource(sources, width, saveData),
    ssr: { key: clip.file, autoplay: true },
  });

  return (
    <div ref={boxRef} className="group absolute inset-0" data-scene-clip={clip.file}>
      <picture>
        {sources.tablet && <source media={SCENE_CLIP_TABLET_MEDIA} srcSet={sources.tablet.poster} type="image/webp" />}
        <img
          src={sources.poster}
          alt={clip.label}
          className={`absolute inset-0 h-full w-full object-cover`}
          style={focusStyle}
          decoding="async"
          fetchPriority={priority ? "high" : undefined}
        />
      </picture>
      <video
        ref={videoRef}
        data-clip-video=""
        style={focusStyle}
        className={`absolute inset-0 h-full w-full cursor-pointer object-cover transition-opacity duration-500 data-[shown]:opacity-100 ${
          shown ? "opacity-100" : "opacity-0"
        }`}
        // Mouse and touch; keyboard users have the button below.
        onClick={toggle}
        autoPlay
        muted
        loop
        playsInline
        preload={preloadFor(clip.file)}
        // CLIP_BOOT_SCRIPT may mark it shown, or take autoplay off, before React hydrates.
        suppressHydrationWarning
        aria-hidden="true"
        tabIndex={-1}
        disablePictureInPicture
        onPlaying={() => setShown(true)}
        onPlay={() => onPlay(clip.file)}
        onPause={() => onPause(clip.file)}
      >
        {withAv1(sceneClipSourceList(sources)).map((s) => (
          <source key={s.src} src={s.src} media={s.media} type={s.type} />
        ))}
      </video>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause video" : "Play video"}
        className={`absolute inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/60 text-white backdrop-blur-sm transition-opacity duration-200 hover:bg-slate-900/80 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white group-hover:opacity-100 ${
          variant === "hero"
            ? "right-4 top-4 z-[3] border border-white/25 opacity-100 sm:right-6 sm:top-6"
            : `right-4 top-4 z-10 ${showButton ? "opacity-100" : "opacity-0"}`
        }`}
        data-stopped={showButton ? "true" : "false"}
        data-testid="scene-clip-toggle"
      >
        <i aria-hidden="true" className={`fa-solid ${playing ? "fa-pause" : "fa-play"} text-sm`} />
      </button>
    </div>
  );
}
