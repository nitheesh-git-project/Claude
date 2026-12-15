"use client";

import { useEffect, useRef, useState } from "react";
import { conditionClipSources, pickConditionClipSource, type ConditionClip } from "@/lib/conditionClips";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";

/**
 * The picked condition's film, behind the "You picked" panel's words
 * (ConditionPicker). It sits in the panel's own rounded box, under a wash
 * (`.cond-scrim` in globals.css) that is solid behind the text and clears
 * towards the booking card, which keeps its own opaque white and is never
 * touched by it. The blur is baked into the files (conditionClips.ts).
 *
 * - The picked clip's poster is in the server HTML. A clip's file is only
 *   fetched once that condition is picked while the panel is in view, so a
 *   visitor downloads the films they look at and no others.
 * - Switching condition cross-fades the old film out and the new one in;
 *   only the picked one plays.
 * - Reduced motion, or a browser asking to save data, keeps the still: the
 *   pause/play button then stays visible so it can still be started. For
 *   everyone else the button appears on hover and keyboard focus, and stays
 *   once they have paused (moving content over five seconds needs a stop).
 * - The film is decoration -- every word is in the panel -- so it is hidden
 *   from screen readers, and the wash never takes a click.
 */
export default function ConditionFilm({ clip }: { clip: ConditionClip | null }) {
  // Every clip picked so far stays mounted (paused), so the old one can fade out.
  const [mounted, setMounted] = useState<ConditionClip[]>(clip ? [clip] : []);
  if (clip && !mounted.some((m) => m.file === clip.file)) setMounted([...mounted, clip]);

  const [srcs, setSrcs] = useState<Record<string, string>>({});
  // The file that is actually playing (its play/pause events), if any.
  const [playingFile, setPlayingFile] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [holdStill, setHoldStill] = useState(false);
  const reduced = useHydrationSafeReducedMotion();
  const current = clip?.file ?? null;
  const playing = playingFile !== null && playingFile === current;
  const showButton = Boolean(current) && (stopped || ((reduced || holdStill) && !playing));

  const filmRef = useRef<HTMLDivElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  // Set once the visitor presses the button, so scrolling never overrides them.
  const choice = useRef<"play" | "pause" | null>(null);
  const autoplay = useRef(false);
  const inView = useRef(false);
  const currentRef = useRef(current);
  const mountedRef = useRef(mounted);
  // Kept current for the observer's callback; runs before the effects below.
  useEffect(() => {
    currentRef.current = current;
    mountedRef.current = mounted;
  });

  const wantsPlay = () => choice.current === "play" || (choice.current === null && autoplay.current);

  function load(file: string) {
    const m = mountedRef.current.find((c) => c.file === file);
    if (!m) return;
    setSrcs((s) => (s[file] ? s : { ...s, [file]: pickConditionClipSource(conditionClipSources(m), window.innerWidth) }));
    void videos.current.get(file)?.play().catch(() => {});
  }

  useEffect(() => {
    const el = filmRef.current;
    if (!el) return;
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || saveData;
    autoplay.current = !still;
    setHoldStill(saveData);

    const observer = new IntersectionObserver(
      ([entry]) => {
        inView.current = entry.isIntersecting;
        const file = currentRef.current;
        if (!file) return;
        if (entry.isIntersecting) {
          if (wantsPlay()) load(file);
        } else {
          videos.current.get(file)?.pause();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A new pick: pause the rest, start this one if the panel is in view.
  useEffect(() => {
    for (const [file, v] of videos.current) if (file !== current) v.pause();
    if (current && inView.current && wantsPlay()) load(current);
  }, [current]);

  // A source set after mount needs an explicit play once it can.
  useEffect(() => {
    if (!current || !srcs[current]) return;
    if (inView.current && choice.current !== "pause") void videos.current.get(current)?.play().catch(() => {});
  }, [srcs, current]);

  function toggle() {
    if (!current) return;
    const v = videos.current.get(current);
    if (!v) return;
    if (playing) {
      choice.current = "pause";
      setStopped(true);
      v.pause();
    } else {
      choice.current = "play";
      setStopped(false);
      if (!srcs[current]) load(current);
      else void v.play().catch(() => {});
    }
  }

  if (mounted.length === 0) return null;

  return (
    <>
      <div ref={filmRef} className="cond-film" aria-hidden="true" data-testid="condition-film" data-clip={current ?? ""}>
        {mounted.map((m) => {
          const on = m.file === current;
          return (
            <video
              key={m.file}
              ref={(el) => {
                if (el) videos.current.set(m.file, el);
                else videos.current.delete(m.file);
              }}
              data-on={on ? "true" : "false"}
              poster={conditionClipSources(m).poster}
              src={srcs[m.file]}
              style={{ objectPosition: m.position }}
              muted
              loop
              playsInline
              preload="none"
              tabIndex={-1}
              disablePictureInPicture
              onPlay={() => setPlayingFile(m.file)}
              onPause={() => setPlayingFile((f) => (f === m.file ? null : f))}
            />
          );
        })}
      </div>
      <div className="cond-scrim" aria-hidden="true" />
      {current && (
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause video" : "Play video"}
          className={`absolute right-3.5 top-3.5 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/60 text-white backdrop-blur-sm transition-opacity duration-200 hover:bg-slate-900/80 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 group-hover/stage:opacity-100 @min-[1100px]:bottom-4 @min-[1100px]:left-4 @min-[1100px]:right-auto @min-[1100px]:top-auto ${
            showButton ? "opacity-100" : "opacity-0"
          }`}
          data-stopped={showButton ? "true" : "false"}
          data-testid="condition-film-toggle"
        >
          <i aria-hidden="true" className={`fa-solid ${playing ? "fa-pause" : "fa-play"} text-sm`} />
        </button>
      )}
    </>
  );
}
