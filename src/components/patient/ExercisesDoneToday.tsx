"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import { exerciseDaysKey, markDay, parseExerciseDays, recentDays, todayNumber, unmarkDay } from "@/lib/exerciseDays";

export type DoneTodayWords = {
  doneButton: string;
  doneTitle: string;
  doneCount: (days: number) => string;
  donePrivate: string;
  undo: string;
};

const CHANGED = "moverestore:exercise-days-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener("focus", onChange); // A tab left open overnight.
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("focus", onChange);
  };
}

/**
 * The end of the day's exercises: one button, and a warm answer to it. The
 * patient's own note, kept on this device only (exerciseDays.ts), and the
 * card says so: it is not a report, and a missed day is never mentioned.
 */
export default function ExercisesDoneToday({ planId, words }: { planId: string; words: DoneTodayWords }) {
  const key = exerciseDaysKey(planId);
  const read = useCallback(() => {
    try {
      const today = todayNumber(Date.now());
      const days = parseExerciseDays(window.localStorage.getItem(key));
      return days.includes(today) ? recentDays(days, today) : 0;
    } catch {
      return -1; // Storage is switched off: nothing to keep it in, so no button.
    }
  }, [key]);
  const count = useSyncExternalStore(subscribe, read, () => 0);
  const box = useRef<HTMLDivElement>(null);

  function set(done: boolean) {
    const today = todayNumber(Date.now());
    try {
      const days = parseExerciseDays(window.localStorage.getItem(key));
      window.localStorage.setItem(key, JSON.stringify(done ? markDay(days, today) : unmarkDay(days, today)));
    } catch {
      return;
    }
    window.dispatchEvent(new Event(CHANGED));
    // The button just pressed is gone: keep the keyboard here, not at the top.
    box.current?.focus({ preventScroll: true });
  }

  if (count < 0) return null;
  return (
    <div ref={box} tabIndex={-1} className="mt-4 outline-none print:hidden" data-testid="exercises-done">
      {count === 0 && (
        <button
          type="button"
          onClick={() => set(true)}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-base font-bold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 sm:w-auto"
        >
          <i aria-hidden="true" className="fa-solid fa-check text-sm" />
          {words.doneButton}
        </button>
      )}
      <div role="status">
        {count > 0 && (
          <div className="fb-rise flex items-start gap-3.5 rounded-xl bg-emerald-50 p-4">
            <span aria-hidden="true" className="fb-grow grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-700 text-white">
              <i className="fa-solid fa-check text-lg" />
            </span>
            <div className="min-w-0">
              <p className="text-lg font-bold leading-snug text-slate-900">{words.doneTitle}</p>
              {count > 1 && <p className="text-base font-semibold text-emerald-800">{words.doneCount(count)}</p>}
              <p className="mt-1 text-sm text-slate-700">{words.donePrivate}</p>
              <button
                type="button"
                onClick={() => set(false)}
                className="-ml-1 mt-1 inline-flex min-h-11 items-center rounded px-1 text-sm font-semibold text-teal-800 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                {words.undo}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
