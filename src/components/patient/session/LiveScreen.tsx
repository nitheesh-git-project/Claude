import type { LiveDisplayView } from "@/lib/assessmentRun";
import type { ClockShown } from "@/lib/companionScreen";
import BigClock from "@/components/patient/session/BigClock";
import StepPicture from "@/components/patient/session/StepPicture";
import StepTrail from "@/components/patient/session/StepTrail";
import ExercisePicture from "@/components/exercises/ExercisePicture";
import SpokenLine from "@/components/patient/session/SpokenLine";
import { counterInHindi, type SessionLanguage } from "@/lib/sessionHindi";
import { shownPicture } from "@/lib/stepPictures";
import { useExerciseHindi } from "@/lib/useExerciseHindi";

/**
 * What the patient sees during a guided check: how far along they are, a
 * large picture of this step's own movement, one big instruction, the clock
 * when the step has one and one calming line. On a phone they stack, picture
 * first; on a wide screen the picture is on the left and the words beside it.
 * Display only: no button, no link, nothing to press (pausing the picture is
 * in the row above, CompanionScreen). Every word comes from the display row
 * the server wrote (assessmentRun.ts buildLiveDisplay), already checked
 * against the patient-safe whitelist. Set to Hindi, each line is shown in
 * Hindi with the English under it (sessionHindi.ts).
 *
 * On the Home exercises step it shows one exercise (phase 7d): "Exercise 2 of
 * 4" and its name, and while the physiotherapist is showing it the few steps
 * as large numbered lines. On "Your turn" the picture stays and the steps go.
 */
export default function LiveScreen({
  view,
  clock,
  language = "en",
  playing = true,
}: {
  view: LiveDisplayView;
  clock: ClockShown | null;
  language?: SessionLanguage;
  playing?: boolean;
}) {
  const t = view.text;
  const exercise = t.exercise;
  const hindi = useExerciseHindi(language, !!exercise).hindi?.EXERCISE_HINDI;
  const counter = exercise?.counter ?? t.progress;
  const name = exercise && hindi?.[t.title];
  const isScale = !exercise && !!shownPicture(t, view.phase).scale;

  return (
    <div
      data-testid="companion-live"
      data-phase={view.phase}
      data-exercise={exercise?.key}
      className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-[1500px] select-none flex-col px-[clamp(16px,4vw,56px)] pb-[clamp(20px,4vh,48px)]"
    >
      <div className="pt-1">
        <StepTrail progress={counter} />
        <p data-testid="companion-step" className="mt-2.5 text-[clamp(16px,2.4vmin,24px)] font-bold leading-snug text-[#5eead4]">
          <span data-testid="companion-counter">{language === "hi" ? <span lang="hi">{counterInHindi(counter)}</span> : counter}</span>
          {" · "}
          {name ? <span lang="hi">{name}</span> : t.title}
        </p>
      </div>
      <div
        key={`${view.stepId}-${exercise?.key ?? ""}`}
        className={`grid flex-1 content-center items-center gap-[clamp(18px,3.4vmin,56px)] pt-[clamp(12px,2vh,24px)] mr-rise ${
          isScale ? "justify-items-center text-center" : "sm:landscape:gap-x-[clamp(28px,4.5vw,72px)] sm:landscape:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
        }`}
      >
        <div className={isScale ? "order-2 w-full max-w-[960px]" : "mx-auto w-full max-w-[min(100%,calc(46dvh*4/3))] sm:landscape:max-w-[min(100%,max(17rem,calc((100dvh-13rem)*4/3)))]"}>
          {exercise ? <ExercisePicture picture={exercise.picture} name={t.title} playing={playing && view.phase !== "done"} /> : <StepPicture text={t} phase={view.phase} playing={playing} />}
        </div>
        <div className={`flex min-w-0 flex-col gap-[clamp(14px,2.6vmin,32px)] ${isScale ? "items-center" : "items-center text-center sm:landscape:items-start sm:landscape:text-left"}`}>
          <h1
            data-testid="companion-line"
            className={`font-display font-extrabold leading-[1.15] text-white [text-wrap:balance] ${isScale ? "max-w-[21ch] sm:max-w-none" : ""} ${exercise && view.phase === "demo" ? "text-[clamp(24px,4.4vmin,48px)]" : "text-[clamp(28px,5.6vmin,64px)]"}`}
          >
            <SpokenLine line={t.line} language={language} />
          </h1>
          {exercise && view.phase === "demo" && (
            <ol data-testid="companion-steps" className="flex w-full flex-col gap-[clamp(10px,1.8vmin,20px)] text-left">
              {exercise.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-3.5">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 grid aspect-square w-[clamp(32px,4.8vmin,46px)] shrink-0 place-items-center rounded-full bg-[#5eead4] text-[clamp(17px,2.6vmin,25px)] font-extrabold text-[#0f172a]"
                  >
                    {i + 1}
                  </span>
                  <span className="text-[clamp(19px,3vmin,31px)] font-semibold leading-[1.3] text-white">
                    <SpokenLine line={step} language={language} more={hindi} />
                  </span>
                </li>
              ))}
            </ol>
          )}
          {clock && <BigClock clock={clock} language={language} />}
          {t.sub && (
            <p data-testid="companion-sub" className="max-w-[32ch] text-[clamp(18px,3vmin,31px)] font-medium leading-[1.35] text-[#e2e8f0]">
              <SpokenLine line={t.sub} language={language} />
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
