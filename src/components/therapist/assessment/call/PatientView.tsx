"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import ExercisePicture from "@/components/exercises/ExercisePicture";
import BigClock from "@/components/patient/session/BigClock";
import StepPicture from "@/components/patient/session/StepPicture";
import StepTrail from "@/components/patient/session/StepTrail";
import SpokenLine from "@/components/patient/session/SpokenLine";
import { useExerciseHindi } from "@/lib/useExerciseHindi";
import { useCallEngine } from "@/components/therapist/assessment/call/CallMeasure";
import { CALL_OFF } from "@/components/therapist/assessment/call/callEngine";
import { PHASE_TEXT, type LiveDisplayText, type LiveDisplayView } from "@/lib/assessmentRun";
import { PICTURE_ASPECT, VIEW_FRAME_RGB, VIEW_FRAME_SHARE } from "@/lib/callMeasure";
import { clockShown } from "@/lib/companionScreen";
import { counterInHindi, type SessionLanguage } from "@/lib/sessionHindi";
import { shownPicture } from "@/lib/stepPictures";

/**
 * The patient view: a bare window of its own, shared once in Meet and left up
 * for the whole check, so a patient with one phone sees everything inside the
 * call - the step's instruction, its picture and clock, and on a measured step
 * their own video with the angle on it. It shows the patient's own screen's
 * words (`text`, the whitelisted display) and nothing else of the check: the
 * cockpit itself holds clinical notes and is never the thing to share.
 *
 * Sizes are shares of the window, large: on a phone the whole window is drawn
 * about as wide as a hand. The solid frame is how our own view is known when
 * the call shows it back to us (callMeasure.ts findOwnView), so its colour and
 * thickness come from there.
 */
export default function PatientView({
  text,
  view,
  offsetMs,
  language,
}: {
  text: LiveDisplayText;
  view: LiveDisplayView | null;
  offsetMs: number;
  language: SessionLanguage;
}) {
  const engine = useCallEngine();
  const pictureRef = useCallback((canvas: HTMLCanvasElement | null) => engine.setPatientPicture(canvas), [engine]);
  const state = useSyncExternalStore(engine.subscribe, engine.getState, () => CALL_OFF);
  const win = state.patientView === "open" ? engine.patientWindow() : null;

  // The window's own timer: the cockpit's tab is often behind Meet, and a
  // browser slows a hidden tab's timers.
  const [now, setNow] = useState<number | null>(null);
  const ticking = !!win && !!view?.clock;
  useEffect(() => {
    if (!win || !ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = win.setInterval(tick, 250);
    return () => win.clearInterval(id);
  }, [win, ticking]);

  const demo = text.exercise;
  const hindi = useExerciseHindi(language, !!win && !!demo).hindi?.EXERCISE_HINDI;

  if (!win) return null;
  const clock = view && ticking && now !== null ? clockShown(view, now, offsetMs) : null;
  const name = demo && hindi?.[text.title];
  const measured = state.measuring && !demo;
  const number = state.taken ?? state.value;
  const isScale = !demo && !!shownPicture(text, view?.phase).scale;

  return createPortal(
    <div
      data-testid="patient-view"
      className="flex h-screen w-screen flex-col items-center justify-center overflow-hidden bg-[#0f172a] text-center font-display text-white"
      style={{ border: `${VIEW_FRAME_SHARE * 100}vw solid rgb(${VIEW_FRAME_RGB.join(" ")})`, gap: "min(2.4vw,3vh)" }}
    >
      {measured ? (
        <>
          <canvas
            ref={pictureRef}
            width={1224}
            height={1224 / PICTURE_ASPECT}
            role="img"
            aria-label="Your video, with the angle drawn on it"
            className="block w-full shrink-0"
          />
          <div className="flex min-h-0 w-full flex-1 items-center gap-[3vw] px-[3vw] pb-[2vh] text-left">
            {number !== null && <p className="shrink-0 text-[min(12vw,17vh)] font-extrabold leading-none tabular-nums">{Math.abs(number)}°</p>}
            <div className="min-w-0 space-y-[1vh]">
              <p className="text-[min(4.4vw,6vh)] font-extrabold leading-tight">
                <SpokenLine line={state.taken === null ? text.line : "Got it. You can relax."} language={language} />
              </p>
              {state.taken === null && !state.reading && (
                <p className="text-[min(3.8vw,5vh)] font-bold leading-tight text-[#5eead4]">
                  <SpokenLine line="Move so your whole leg is in the picture." language={language} />
                </p>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="w-full shrink-0 px-[3vw] pt-[2.4vh] text-left">
            <StepTrail progress={demo?.counter ?? text.progress} />
            <p className="mt-[1.4vh] text-[min(3.2vw,4.4vh)] font-bold leading-tight text-[#5eead4]">
              <Counter text={demo?.counter ?? text.progress} language={language} /> · {name ? <span lang="hi">{name}</span> : text.title}
            </p>
          </div>
          <div
            key={`${text.progress}-${demo?.key ?? ""}`}
            className={`mr-rise grid min-h-0 w-full flex-1 content-center items-center gap-[3vw] px-[3vw] pb-[2.4vh] ${isScale ? "justify-items-center" : "grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] text-left"}`}
          >
            <div className={isScale ? "order-2 w-full" : "mx-auto w-full max-w-[94vh]"}>
              {demo ? <ExercisePicture picture={demo.picture} name={text.title} playing={view?.phase !== "done"} /> : <StepPicture text={text} phase={view?.phase} />}
            </div>
            <div className={`flex min-w-0 flex-col gap-[2.6vh] ${isScale ? "items-center" : "items-start"}`}>
              <p className={`font-extrabold leading-[1.15] [text-wrap:balance] ${clock || demo ? "text-[min(4.6vw,6.4vh)]" : text.line.length > 48 ? "text-[min(5vw,7vh)]" : "text-[min(5.6vw,7.8vh)]"}`}>
                <SpokenLine line={text.line} language={language} />
              </p>
              {demo && text.line === PHASE_TEXT.demo.line && (
                <ol className="list-decimal space-y-[1.2vh] pl-[1.3em] text-[min(3.1vw,4.2vh)] font-semibold leading-snug marker:font-extrabold marker:text-[#5eead4]">
                  {demo.steps.map((step) => (
                    <li key={step}>
                      <SpokenLine line={step} language={language} more={hindi} />
                    </li>
                  ))}
                </ol>
              )}
              {clock && <BigClock clock={clock} language={language} size="min(27vw,38vh)" />}
              {text.sub && (
                <p className="text-[min(3.4vw,4.6vh)] font-semibold leading-snug text-[#e2e8f0]">
                  <SpokenLine line={text.sub} language={language} />
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </div>,
    win.document.body
  );
}

function Counter({ text, language }: { text: string; language: SessionLanguage }) {
  return language === "hi" ? <span lang="hi">{counterInHindi(text)}</span> : <>{text}</>;
}
