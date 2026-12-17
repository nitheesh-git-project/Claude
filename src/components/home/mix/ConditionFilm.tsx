"use client";

import { useRef, useState } from "react";
import {
  conditionClipSourceList,
  conditionClipSources,
  pickConditionClipSource,
  type ConditionClip,
} from "@/lib/conditionClips";
import { useClipPlayback } from "@/lib/useClipPlayback";
import { withAv1 } from "@/lib/clipPlayback";

/**
 * The picked condition's film, behind the "You picked" panel's words
 * (ConditionPicker). It sits in the panel's own rounded box, under a wash
 * (`.cond-scrim` in globals.css) that is solid behind the text and clears
 * towards the booking card, which keeps its own opaque white and is never
 * touched by it. The blur is baked into the files (conditionClips.ts).
 *
 * - The clip picked when the page loads is in the server HTML -- poster,
 *   `<source>`s and `autoplay` -- so it starts moving as soon as its first
 *   frames arrive, without waiting for the page's JavaScript. Any other
 *   condition's file is only fetched once it is picked, so a visitor
 *   downloads the films they look at and no others (useClipPlayback,
 *   shared with the step and scene clips).
 * - Switching condition cross-fades the old film out and the new one in;
 *   only the picked one plays.
 * - Reduced motion keeps the still, and a browser that refuses to autoplay
 *   (iOS Low Power Mode) is started by the visitor's next tap: either way the
 *   pause/play button then stays visible. For everyone else it appears on
 *   hover and keyboard focus, and stays once they have paused (moving
 *   content over five seconds needs a stop).
 * - The film is decoration -- every word is in the panel -- so it is hidden
 *   from screen readers, and the wash never takes a click.
 */
export default function ConditionFilm({ clip }: { clip: ConditionClip | null }) {
  // Every clip picked so far stays mounted (paused), so the old one can fade out.
  const [mounted, setMounted] = useState<ConditionClip[]>(clip ? [clip] : []);
  if (clip && !mounted.some((m) => m.file === clip.file)) setMounted([...mounted, clip]);

  const current = clip?.file ?? null;
  // The clip the server rendered; later picks get their file from the hook.
  const [first] = useState(current);
  const filmRef = useRef<HTMLDivElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const { srcFor, preloadFor, playing, showButton, toggle, onPlay, onPause } = useClipPlayback({
    boxRef: filmRef,
    clipKey: current,
    getVideo: (key) => videos.current.get(key),
    pick: (key, width) => {
      const m = mounted.find((c) => c.file === key) ?? clip;
      // Save-data already gets the small file under 600px; the film plays either way.
      return m ? pickConditionClipSource(conditionClipSources(m), width) : "";
    },
    ssr: first ? { key: first, autoplay: true } : null,
  });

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
              data-clip-video=""
              data-on={on ? "true" : "false"}
              poster={conditionClipSources(m).poster}
              src={srcFor(m.file)}
              style={{ objectPosition: m.position }}
              autoPlay={m.file === first}
              muted
              loop
              playsInline
              preload={preloadFor(m.file)}
              tabIndex={-1}
              disablePictureInPicture
              // CLIP_BOOT_SCRIPT may take autoplay off, or mark it shown, before React hydrates.
              suppressHydrationWarning
              onPlay={() => onPlay(m.file)}
              onPause={() => onPause(m.file)}
            >
              {m.file === first &&
                withAv1(conditionClipSourceList(conditionClipSources(m))).map((s) => (
                  <source key={s.src} src={s.src} media={s.media} type={s.type} />
                ))}
            </video>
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
