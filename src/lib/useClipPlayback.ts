"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { clipControlVisible, isAutoplayRefusal, preferAv1, CLIP_PRELOAD_MARGIN, CLIP_PLAY_THRESHOLD } from "@/lib/clipPlayback";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";

/**
 * How the public site's muted, looping clips load and play: the "How it
 * works" step clips (StepClip), the scene clips standing in for photographs
 * (SceneClip) and the condition film behind "You picked" (ConditionFilm, one
 * clip per condition, keyed by `clipKey`).
 *
 * - A clip in the server HTML (`ssr`) does not wait for this script at
 *   all: its `<source>`s are in the page, so the browser starts the
 *   download while it parses, and with `autoplay` it starts moving as soon
 *   as the first frames arrive (CLIP_BOOT_SCRIPT holds it still for reduced
 *   motion and fades it in). Any other clip's file starts downloading about
 *   a screen before it scrolls into view (CLIP_PRELOAD_MARGIN), so it is
 *   already moving when it arrives. Either way a clip plays only while a
 *   quarter of it is on screen.
 * - A browser asking to save data gets the small file (the `pick` callback
 *   decides) and still plays.
 * - A browser that refuses to start it (iOS Low Power Mode, an autoplay
 *   policy) is not left as a still that looks broken: the play button shows,
 *   and the visitor's next tap or key anywhere on the page starts it.
 * - Coming back to the tab restarts a clip the browser paused while away.
 * - Reduced motion never starts a clip on its own; the visitor's own
 *   play/pause choice always wins over scrolling.
 */
/** Stands in for a file in `srcs` when the clip's sources are in the server HTML. */
const SSR_SOURCES = "#ssr";

export function useClipPlayback({
  boxRef,
  clipKey,
  getVideo,
  pick,
  ssr = null,
}: {
  /** The element whose visibility decides loading and playing. */
  boxRef: RefObject<HTMLElement | null>;
  /** The clip that should be playing now (null: none). */
  clipKey: string | null;
  getVideo: (key: string) => HTMLVideoElement | null | undefined;
  /** The file to load for a clip on this screen. */
  pick: (key: string, viewportWidth: number, saveData: boolean) => string;
  /**
   * The clip whose `<source>`s the component put in the server HTML, and
   * whether it carries `autoplay` there. It never gets a `src` from here; a
   * clip without `autoplay` buffers only its first frame (`metadata`) until
   * it nears the screen.
   */
  ssr?: { key: string; autoplay: boolean } | null;
}) {
  const [srcs, setSrcs] = useState<Record<string, string>>(() => (ssr?.autoplay ? { [ssr.key]: SSR_SOURCES } : {}));
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const reduced = useHydrationSafeReducedMotion();

  // Read by observers and listeners set up once; kept current after each render.
  const live = useRef({ clipKey, srcs, getVideo, pick, ssrKey: ssr?.key ?? null });
  useEffect(() => {
    live.current = { clipKey, srcs, getVideo, pick, ssrKey: ssr?.key ?? null };
  });
  // Set once the visitor presses the button, so scrolling never overrides them.
  const choice = useRef<"play" | "pause" | null>(null);
  const autoplay = useRef(false);
  const saveData = useRef(false);
  const inView = useRef(false);

  const wantsPlay = () => choice.current === "play" || (choice.current === null && autoplay.current);

  function load(key: string) {
    setSrcs((s) =>
      s[key]
        ? s
        : {
            ...s,
            [key]:
              key === live.current.ssrKey
                ? SSR_SOURCES
                : preferAv1(live.current.pick(key, window.innerWidth, saveData.current), (t) =>
                    document.createElement("video").canPlayType(t)
                  ),
          }
    );
  }

  function tryPlay() {
    const key = live.current.clipKey;
    const v = key ? live.current.getVideo(key) : null;
    if (!key || !v || !live.current.srcs[key]) return;
    v.play().then(
      () => {
        setBlocked(false);
        // A clip that started on its own before this script loaded fired its
        // play event before anyone was listening.
        setPlayingKey(key);
      },
      (err: unknown) => {
        if (isAutoplayRefusal(err)) setBlocked(true);
      }
    );
  }

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    autoplay.current = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    saveData.current = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    // A clip that autoplays from the server HTML, mounted here by a client
    // navigation (where CLIP_BOOT_SCRIPT's play listener is the only other
    // guard): reduced motion keeps it still.
    const first = live.current.ssrKey ? live.current.getVideo(live.current.ssrKey) : null;
    if (first && !autoplay.current) {
      first.autoplay = false;
      if (!first.paused) first.pause();
    }

    // Start the download a screen early.
    const near = new IntersectionObserver(
      ([entry]) => {
        const key = live.current.clipKey;
        if (entry.isIntersecting && key && wantsPlay()) load(key);
      },
      { rootMargin: CLIP_PRELOAD_MARGIN }
    );
    // Play while on screen, pause when not.
    const view = new IntersectionObserver(
      ([entry]) => {
        inView.current = entry.isIntersecting;
        const key = live.current.clipKey;
        if (!key) return;
        if (entry.isIntersecting) {
          if (wantsPlay()) {
            load(key);
            tryPlay();
          }
        } else {
          live.current.getVideo(key)?.pause();
        }
      },
      { threshold: CLIP_PLAY_THRESHOLD }
    );
    near.observe(box);
    view.observe(box);

    // Back to the tab: start again what the browser paused while it was hidden.
    const onVisible = () => {
      if (document.visibilityState === "visible" && inView.current && wantsPlay()) tryPlay();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      near.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Set up once; everything it reads is in refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new clip: pause the others, and start this one if it is on screen.
  useEffect(() => {
    for (const key of Object.keys(live.current.srcs)) if (key !== clipKey) live.current.getVideo(key)?.pause();
    if (clipKey && inView.current && wantsPlay()) load(clipKey);
     
  }, [clipKey]);

  // A source set after mount needs an explicit play once it can.
  useEffect(() => {
    if (clipKey && srcs[clipKey] && inView.current && wantsPlay()) tryPlay();
     
  }, [srcs, clipKey]);

  // Refused by the browser: the visitor's next tap or key anywhere starts it
  // (a user gesture lifts the refusal).
  useEffect(() => {
    if (!blocked) return;
    const retry = () => {
      if (inView.current && wantsPlay()) tryPlay();
    };
    const opts = { capture: true, passive: true } as const;
    document.addEventListener("pointerdown", retry, opts);
    document.addEventListener("keydown", retry, opts);
    return () => {
      document.removeEventListener("pointerdown", retry, opts);
      document.removeEventListener("keydown", retry, opts);
    };
     
  }, [blocked]);

  const playing = clipKey !== null && playingKey === clipKey;

  function toggle() {
    const key = clipKey;
    const v = key ? getVideo(key) : null;
    if (!key || !v) return;
    if (playing) {
      choice.current = "pause";
      setStopped(true);
      v.pause();
    } else {
      choice.current = "play";
      setStopped(false);
      if (!srcs[key]) load(key);
      else tryPlay();
    }
  }

  return {
    /** The file to give a clip's <video>, once it should load (never the `ssr` clip: its sources are in the HTML). */
    srcFor: (key: string) => (srcs[key] === SSR_SOURCES ? undefined : srcs[key]),
    /** Buffer ahead once a file is chosen; before that, the `ssr` clip's first frame and nothing for others. */
    preloadFor: (key: string): "auto" | "metadata" | "none" =>
      srcs[key] ? "auto" : key === ssr?.key ? "metadata" : "none",
    playing,
    showButton: clipKey !== null && clipControlVisible({ stopped, blocked, reduced, playing }),
    toggle,
    onPlay: (key: string) => setPlayingKey(key),
    onPause: (key: string) => setPlayingKey((k) => (k === key ? null : k)),
  };
}
