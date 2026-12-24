"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import ScenePicture, { sceneMoves } from "@/components/exercises/ScenePicture";
import { TILE } from "@/components/exercises/figure";
import type { PersonPictureKey } from "@/lib/stepPictures";

/** A drawing needs no more than this many pictures a second to look smooth. */
const FRAME_MS = 40;

/** Milliseconds since the movement began, or null while it is still. Somebody who asked their device for less movement gets the still picture. */
function useMovement(ref: RefObject<SVGSVGElement | null>, playing: boolean): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    // The patient view draws into a window of its own; its timers are the ones that run there.
    const win = ref.current?.ownerDocument.defaultView;
    if (!playing || !win || win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let began: number | null = null;
    let drawn = -FRAME_MS;
    let id = win.requestAnimationFrame(function frame(now) {
      began ??= now;
      if (now - began - drawn >= FRAME_MS) {
        drawn = now - began;
        setMs(drawn);
      }
      id = win.requestAnimationFrame(frame);
    });
    return () => {
      win.cancelAnimationFrame(id);
      setMs(null);
    };
  }, [playing, ref]);
  return ms;
}

/**
 * One picture of a person: a light tile, the person in colour, the start of
 * the movement as a grey shadow and an orange arrow for the way it goes. With
 * `playing` the person moves from the start to the end and back instead. The
 * colours are the same everywhere it is shown, so it needs no dark version.
 */
export default function PersonPicture({
  picture,
  label,
  playing = false,
  square = false,
  className = "",
}: {
  picture: PersonPictureKey;
  label: string;
  playing?: boolean;
  /** Cropped to a square, so the person is larger in a small space. */
  square?: boolean;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const ms = useMovement(ref, playing && sceneMoves(picture));
  return (
    <svg
      ref={ref}
      viewBox={square ? `${(TILE.width - TILE.height) / 2} 0 ${TILE.height} ${TILE.height}` : `0 0 ${TILE.width} ${TILE.height}`}
      role="img"
      aria-label={label}
      data-picture={picture}
      data-moving={ms !== null}
      className={`block h-auto w-full overflow-hidden ${square ? "rounded-[8%]" : "rounded-[6%/8%]"} ${className}`}
    >
      <ScenePicture scene={picture} ms={ms} />
    </svg>
  );
}
