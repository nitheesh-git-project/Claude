"use client";

import { useState } from "react";
import ExercisePicture from "@/components/exercises/ExercisePicture";

/** An exercise's picture, large and moving, with a button to pause it. */
export default function ExerciseMovie({
  picture,
  name,
  words = { play: "Play", pause: "Pause" },
  className = "",
}: {
  picture: string;
  name: string;
  words?: { play: string; pause: string };
  className?: string;
}) {
  const [playing, setPlaying] = useState(true);
  return (
    <div className={`flex flex-col items-end gap-1.5 ${className}`}>
      <ExercisePicture picture={picture} name={name} playing={playing} />
      <button
        type="button"
        data-testid="exercise-movie-toggle"
        onClick={() => setPlaying((p) => !p)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 motion-reduce:hidden"
      >
        <i aria-hidden="true" className={`fa-solid text-xs ${playing ? "fa-pause" : "fa-play"}`} />
        {playing ? words.pause : words.play}
      </button>
    </div>
  );
}
