"use client";

import { useState } from "react";
import ExerciseMovie from "@/components/exercises/ExerciseMovie";
import ExercisePicture from "@/components/exercises/ExercisePicture";
import { formatClinicDate } from "@/lib/formatDateTime";
import { practisedLine, type PlanView } from "@/lib/exercisePlan";
import { homeExercisesCopy, type HomeExercisesVoice } from "@/lib/homeExercisesCopy";
import { useSessionLanguage } from "@/lib/sessionLanguage";
import { useExerciseHindi } from "@/lib/useExerciseHindi";

export type HomeExercisesRead = { status: "ok"; view: PlanView | null } | { status: "not_migrated" } | { status: "unreadable" };

/**
 * The patient's Home exercises, read only: each exercise with its picture,
 * plain name, the dose in words, how it is done (collapsed under the name)
 * and when it was practised with the physiotherapist. Nothing to tick, fill
 * in or report. "Could not load" and "nothing yet" are different cards.
 * Where the clinic offers Hindi, one button turns a plan's words to Hindi and
 * back, with the exercise's English name kept under it; the choice is the
 * guided check's own (sessionLanguage.ts). The physiotherapist's note stays as
 * they typed it.
 */
export default function HomeExercisesCard({ read, voice, hindiOffered = false }: { read: HomeExercisesRead; voice: HomeExercisesVoice; hindiOffered?: boolean }) {
  const copy = homeExercisesCopy(voice);
  const [language, setLanguage] = useSessionLanguage(hindiOffered);
  const { hindi, failed } = useExerciseHindi(language);
  const parent = voice === "parent";
  // The last one opened is the one that moves, so a long plan never runs several pictures at once.
  const [open, setOpen] = useState<string | null>(null);
  const shell = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
  const head = (
    <div className="mb-3">
      <h2 className="font-display text-lg font-bold text-slate-800">{copy.heading}</h2>
    </div>
  );

  if (read.status !== "ok") {
    return (
      <section id="home-exercises" className={`${shell} scroll-mt-24`} data-testid="home-exercises" data-state={read.status}>
        {head}
        <p role={read.status === "unreadable" ? "status" : undefined} className="text-sm text-slate-700">
          {read.status === "unreadable" ? copy.unreadable : copy.notMigrated}
        </p>
      </section>
    );
  }
  if (!read.view || read.view.items.length === 0) {
    return (
      <section id="home-exercises" className={`${shell} scroll-mt-24`} data-testid="home-exercises" data-state="empty">
        {head}
        <p className="text-sm text-slate-700">{copy.empty}</p>
      </section>
    );
  }
  const { view } = read;
  const words = hindi ? hindi.homeExercisesHindi(voice) : copy;
  const say = (line: string) => hindi?.EXERCISE_HINDI[line] ?? line;
  return (
    <section id="home-exercises" lang={hindi ? "hi" : undefined} className={`${shell} scroll-mt-24`} data-testid="home-exercises" data-state="plan" aria-labelledby="home-exercises-heading">
      <div className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <h2 id="home-exercises-heading" className="font-display text-lg font-bold text-slate-800">
            {words.heading}
          </h2>
          {hindiOffered && (
            <button
              type="button"
              lang={hindi ? "en" : "hi"}
              data-testid="home-exercises-language"
              onClick={() => setLanguage(language === "hi" ? "en" : "hi")}
              className="-mt-2 inline-flex min-h-[44px] shrink-0 items-center rounded-lg border border-slate-300 px-4 text-sm font-bold text-slate-800 hover:border-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              {language === "hi" ? "English" : "हिन्दी"}
            </button>
          )}
        </div>
        <p className="mt-0.5 text-sm text-slate-700">{words.intro}</p>
        <p className="mt-0.5 text-xs text-slate-600">{words.set(formatClinicDate(view.publishedAt))}</p>
        {failed && (
          <p role="status" className="mt-1 text-sm font-semibold text-slate-800">
            The Hindi did not load. Reload the page to try again.
          </p>
        )}
      </div>
      <ul className="space-y-2.5">
        {view.items.map((item) => (
          <li key={item.key}>
            <details
              onToggle={(e) => setOpen(e.currentTarget.open ? item.key : (now) => (now === item.key ? null : now))}
              className="group rounded-xl border border-slate-200 bg-slate-50" data-testid={`home-exercise-${item.key}`}>
              <summary className="flex min-h-[72px] cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 [&::-webkit-details-marker]:hidden">
                <span className="w-20 shrink-0 sm:w-24">
                  <ExercisePicture picture={item.picture} name={item.name} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold text-slate-900">{say(item.name)}</span>
                  {hindi && (
                    <span lang="en" className="block text-[13px] text-slate-600">
                      {item.name}
                    </span>
                  )}
                  <span className="block text-sm text-slate-800">{hindi ? hindi.doseInHindi(item.amount) : item.dose}</span>
                  <span className="mt-0.5 block text-[13px] text-slate-700" data-testid={`home-exercise-practised-${item.key}`}>
                    {hindi
                      ? hindi.practisedInHindi(item.practised, item.practised ? formatClinicDate(item.practised.at) : "", parent)
                      : practisedLine(item.practised, item.practised ? formatClinicDate(item.practised.at) : "", { parent })}
                  </span>
                </span>
                <i aria-hidden="true" className="fa-solid fa-chevron-down shrink-0 text-xs text-slate-600 transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-2.5 border-t border-slate-200 px-3 pb-3.5 pt-3">
                {open === item.key && (
                  <ExerciseMovie picture={item.picture} name={item.name} words={{ play: words.play, pause: words.pause }} className="mx-auto max-w-md" />
                )}
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-700">{words.steps}</p>
                  <ol className="mt-1 list-decimal space-y-1 pl-5 text-[15px] text-slate-900">
                    {item.steps.map((s) => (
                      <li key={s}>{say(s)}</li>
                    ))}
                  </ol>
                </div>
                {item.note && (
                  <p className="text-[15px] text-slate-900">
                    <span className="font-semibold">{words.note}: </span>
                    {item.note}
                  </p>
                )}
                {item.helperLine && <p className="text-[15px] font-semibold text-slate-900">{hindi ? hindi.helperInHindi(item.helperLine) : item.helperLine}</p>}
                <p className="text-[15px] text-slate-800">
                  <span className="font-semibold">{words.safety}: </span>
                  {say(item.safety)}
                </p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
