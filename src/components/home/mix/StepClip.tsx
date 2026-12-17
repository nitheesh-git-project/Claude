"use client";

import { useRef } from "react";
import { homeClipSourceList, homeClipSources, pickHomeClipSource, type HomeClip } from "@/lib/homeClips";
import { useClipPlayback } from "@/lib/useClipPlayback";
import { withAv1 } from "@/lib/clipPlayback";

/**
 * One step's muted, looping clip on the new home page.
 *
 * - The poster (the clip's first frame) and the video's `<source>`s are in
 *   the server HTML, so the box is filled at once and never jumps, and the
 *   browser has the file's start (`metadata`) before the page's JavaScript
 *   loads; the rest buffers from about a screen before the step scrolls
 *   into view (useClipPlayback, which also shows the button and starts the
 *   clip on the next tap when a browser refuses to autoplay it). The three
 *   steps do not autoplay from the HTML: that would fetch all three files
 *   at once on a phone, whether or not the visitor scrolls that far.
 * - A narrow screen, or a browser asking to save data, gets the 720 file;
 *   wider screens the 1080 one. Both are already cut to this box's 16:10
 *   shape, so every screen shows the same framing.
 * - It plays only while on screen, and never on its own for anyone who has
 *   reduced motion turned on: they see the still frame and can press play.
 * - Moving content longer than five seconds needs a way to stop it, kept
 *   out of the frame until wanted: a click or tap on the clip pauses or
 *   plays it, and the button appears on mouse hover, on keyboard focus, and
 *   whenever the clip is stopped (paused by the visitor, or held still by
 *   reduced motion) so there is always a visible way to start it. The clip
 *   itself is decoration -- the step's text says everything -- so it is
 *   hidden from screen readers.
 */
export default function StepClip({ clip }: { clip: HomeClip }) {
  const sources = homeClipSources(clip);
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const { preloadFor, playing, showButton, toggle, onPlay, onPause } = useClipPlayback({
    boxRef,
    clipKey: clip.file,
    getVideo: () => videoRef.current,
    pick: (_key, width, saveData) => pickHomeClipSource(sources, width, saveData),
    ssr: { key: clip.file, autoplay: false },
  });

  return (
    <div
      ref={boxRef}
      className="group relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-teal-900"
      data-step-clip={clip.file}
    >
      <video
        ref={videoRef}
        data-clip-video=""
        className="absolute inset-0 h-full w-full cursor-pointer object-cover"
        // Mouse and touch; keyboard users have the button below.
        onClick={toggle}
        poster={sources.poster}
        muted
        loop
        playsInline
        preload={preloadFor(clip.file)}
        aria-hidden="true"
        tabIndex={-1}
        disablePictureInPicture
        onPlay={() => onPlay(clip.file)}
        onPause={() => onPause(clip.file)}
      >
        {withAv1(homeClipSourceList(sources)).map((s) => (
          <source key={s.src} src={s.src} media={s.media} type={s.type} />
        ))}
      </video>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause video" : "Play video"}
        className={`absolute bottom-3 right-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/60 text-white backdrop-blur-sm transition-opacity duration-200 hover:bg-slate-900/80 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white group-hover:opacity-100 ${
          showButton ? "opacity-100" : "opacity-0"
        }`}
        data-stopped={showButton ? "true" : "false"}
        data-testid="step-clip-toggle"
      >
        <i aria-hidden="true" className={`fa-solid ${playing ? "fa-pause" : "fa-play"} text-sm`} />
      </button>
    </div>
  );
}
