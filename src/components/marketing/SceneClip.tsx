"use client";

import { useEffect, useRef, useState } from "react";
import { pickSceneClipSource, sceneClipSources, SCENE_CLIP_TABLET_MEDIA, type SceneClip as Clip } from "@/lib/sceneClips";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";

/**
 * A muted, looping clip in place of a photograph. It fills its parent (which
 * keeps the photo's frame and rounding), so whatever floats on the photo
 * stays where it was.
 *
 * - The still frame is in the server HTML, as a <picture> that already picks
 *   the tablet cut by media query, so the box is filled at once in the right
 *   framing and never jumps. The video file is not fetched until the clip
 *   scrolls into view, and it fades in over the still once it plays.
 * - It plays only while on screen, and never on its own for anyone who has
 *   reduced motion turned on: they keep the still and can press play.
 * - A click or tap on it pauses or plays; the button appears on mouse
 *   hover, on keyboard focus, and whenever the clip is stopped, so there is
 *   always a visible way to start it again. The still carries the alt text;
 *   the video itself is hidden from screen readers.
 */
export default function SceneClip({ clip }: { clip: Clip }) {
  const sources = sceneClipSources(clip);
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Shown over the still once the first frame is up; kept after a pause.
  const [shown, setShown] = useState(false);
  const [stopped, setStopped] = useState(false);
  const reducedMotion = useHydrationSafeReducedMotion();
  const showButton = stopped || (reducedMotion && !playing);
  // Set once the visitor presses the button, so scrolling never overrides them.
  const choice = useRef<"play" | "pause" | null>(null);
  const inView = useRef(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const pick = () => pickSceneClipSource(sources, window.innerWidth, saveData);

    const observer = new IntersectionObserver(
      ([entry]) => {
        inView.current = entry.isIntersecting;
        if (entry.isIntersecting) {
          const wantsPlay = choice.current === "play" || (choice.current === null && !reduced);
          if (wantsPlay) {
            setSrc((cur) => cur ?? pick());
            void videoRef.current?.play().catch(() => {});
          }
        } else {
          videoRef.current?.pause();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(box);
    return () => observer.disconnect();
    // sources is derived from clip; clip.file is the identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.file]);

  // A source set after mount needs an explicit play once it can.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    if (inView.current && choice.current !== "pause") void v.play().catch(() => {});
  }, [src]);

  function toggle() {
    const v = videoRef.current;
    if (!v) return;
    if (playing) {
      choice.current = "pause";
      setStopped(true);
      v.pause();
    } else {
      choice.current = "play";
      setStopped(false);
      if (!src) setSrc(pickSceneClipSource(sources, window.innerWidth, false));
      else void v.play().catch(() => {});
    }
  }

  return (
    <div ref={boxRef} className="group absolute inset-0" data-scene-clip={clip.file}>
      <picture>
        {sources.tablet && <source media={SCENE_CLIP_TABLET_MEDIA} srcSet={sources.tablet.poster} type="image/webp" />}
        <img src={sources.poster} alt={clip.label} className="absolute inset-0 h-full w-full object-cover" decoding="async" />
      </picture>
      <video
        ref={videoRef}
        className={`absolute inset-0 h-full w-full cursor-pointer object-cover transition-opacity duration-500 ${
          shown ? "opacity-100" : "opacity-0"
        }`}
        // Mouse and touch; keyboard users have the button below.
        onClick={toggle}
        src={src ?? undefined}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        tabIndex={-1}
        disablePictureInPicture
        onPlaying={() => setShown(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause video" : "Play video"}
        className={`absolute right-4 top-4 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/60 text-white backdrop-blur-sm transition-opacity duration-200 hover:bg-slate-900/80 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white group-hover:opacity-100 ${
          showButton ? "opacity-100" : "opacity-0"
        }`}
        data-stopped={showButton ? "true" : "false"}
        data-testid="scene-clip-toggle"
      >
        <i aria-hidden="true" className={`fa-solid ${playing ? "fa-pause" : "fa-play"} text-sm`} />
      </button>
    </div>
  );
}
