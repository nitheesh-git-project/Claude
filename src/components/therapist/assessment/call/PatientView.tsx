"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import ExercisePicture from "@/components/exercises/ExercisePicture";
import PositionPicture from "@/components/patient/session/PositionPicture";
import SpokenLine from "@/components/patient/session/SpokenLine";
import { useExerciseHindi } from "@/lib/useExerciseHindi";
import { useCallEngine } from "@/components/therapist/assessment/call/CallMeasure";
import { CALL_OFF } from "@/components/therapist/assessment/call/callEngine";
import { PHASE_TEXT, type LiveDisplayText, type LiveDisplayView } from "@/lib/assessmentRun";
import { PICTURE_ASPECT, VIEW_FRAME_RGB, VIEW_FRAME_SHARE } from "@/lib/callMeasure";
import { clockShown } from "@/lib/companionScreen";
import { counterInHindi, type SessionLanguage } from "@/lib/sessionHindi";

const CLOCK_TONE = { ready: "#fcd34d", go: "#ffffff", finished: "#5eead4" } as const;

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
          <p className="text-[min(2.8vw,4vh)] font-bold text-[#5eead4]">
            <Counter text={demo?.counter ?? text.progress} language={language} /> · {name ? <span lang="hi">{name}</span> : text.title}
          </p>
          <p className="max-w-[88vw] text-[min(6.4vw,9vh)] font-extrabold leading-[1.15] [text-wrap:balance]">
            <SpokenLine line={text.line} language={language} />
          </p>
          <div className="flex items-center justify-center gap-[4vw]">
            {demo ? (
              <div className="w-[min(36vw,44vh)] shrink-0">
                <ExercisePicture picture={demo.picture} name={text.title} tone="dark" />
              </div>
            ) : (
              <PositionPicture picture={text.picture} phase={view?.phase} />
            )}
            {demo && text.line === PHASE_TEXT.demo.line && (
              <ol className="max-w-[44vw] list-decimal space-y-[1.2vh] pl-[4vw] text-left text-[min(3.2vw,4.4vh)] font-semibold leading-snug">
                {demo.steps.map((step) => (
                  <li key={step}>
                    <SpokenLine line={step} language={language} more={hindi} />
                  </li>
                ))}
              </ol>
            )}
            {clock && (
              <div role="timer" aria-label={clock.label}>
                <p className="text-[min(3vw,4vh)] font-bold text-[#94a3b8]">
                  <SpokenLine line={clock.label} language={language} />
                </p>
                <p className="text-[min(20vw,28vh)] font-extrabold leading-none tabular-nums" style={{ color: CLOCK_TONE[clock.tone] }}>
                  {clock.text}
                </p>
              </div>
            )}
          </div>
          {text.sub && (
            <p className="max-w-[86vw] text-[min(4vw,5.4vh)] font-semibold leading-snug text-[#e2e8f0]">
              <SpokenLine line={text.sub} language={language} />
            </p>
          )}
        </>
      )}
    </div>,
    win.document.body
  );
}

function Counter({ text, language }: { text: string; language: SessionLanguage }) {
  return language === "hi" ? <span lang="hi">{counterInHindi(text)}</span> : <>{text}</>;
}
