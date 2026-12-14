"use client";

import { useEffect, useRef, useState } from "react";
import { homeClipSources, pickHomeClipSource, type HomeClip } from "@/lib/homeClips";

/**
 * One step's muted, looping clip on the new home page.
 *
 * - The poster (the clip's first frame) is in the server HTML, so the box is
 *   filled at once and never jumps; the video file is not fetched until the
 *   step scrolls into view.
 * - A narrow screen, or a browser asking to save data, gets the 720 file;
 *   wider screens the 1080 one. Both are already cut to this box's 16:10
 *   shape, so every screen shows the same framing.
 * - It plays only while on screen, and never on its own for anyone who has
 *   reduced motion turned on: they see the still frame and can press play.
 * - The pause button is always there (moving content longer than five
 *   seconds needs a way to stop it). The clip itself is decoration -- the
 *   step's text says everything -- so it is hidden from screen readers.
 */
export default function StepClip({ clip }: { clip: HomeClip }) {
  const sources = homeClipSources(clip);
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Set once the visitor presses the button, so scrolling never overrides them.
  const choice = useRef<"play" | "pause" | null>(null);
  const inView = useRef(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const pick = () => pickHomeClipSource(sources, window.innerWidth, saveData);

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
      v.pause();
    } else {
      choice.current = "play";
      if (!src) setSrc(pickHomeClipSource(sources, window.innerWidth, false));
      else void v.play().catch(() => {});
    }
  }

  return (
    <div
      ref={boxRef}
      className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-teal-900"
      data-step-clip={clip.file}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full object-cover"
        poster={sources.poster}
        src={src ?? undefined}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        tabIndex={-1}
        disablePictureInPicture
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause video" : "Play video"}
        className="absolute bottom-3 right-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/60 text-white backdrop-blur-sm transition hover:bg-slate-900/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        data-testid="step-clip-toggle"
      >
        <i aria-hidden="true" className={`fa-solid ${playing ? "fa-pause" : "fa-play"} text-sm`} />
      </button>
    </div>
  );
}
