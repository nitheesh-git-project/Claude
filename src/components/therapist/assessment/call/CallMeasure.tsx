"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { CALL_OFF, PATIENT_VIEW_TITLE, createCallEngine, type CallEngine } from "@/components/therapist/assessment/call/callEngine";
import { PICTURE_ASPECT } from "@/lib/callMeasure";
import type { Side } from "@/lib/poseMeasure";

const CallContext = createContext<CallEngine | null>(null);

/** Round the whole cockpit, so the call's tab is picked once per check and
 *  not again on every step; leaving the cockpit lets go of it. */
export function CallMeasureProvider({ children }: { children: ReactNode }) {
  const [engine] = useState(createCallEngine);
  useEffect(() => () => engine.stop(), [engine]);
  return <CallContext.Provider value={engine}>{children}</CallContext.Provider>;
}

const never = () => () => {};
const canCapture = () => typeof navigator.mediaDevices?.getDisplayMedia === "function";

/** Whether this screen can read the call's tab: a guided check open in a
 *  browser that can share a tab (a laptop; no phone browser can). */
export function useCanMeasureOnCall(): boolean {
  const engine = useContext(CallContext);
  const able = useSyncExternalStore(never, canCapture, () => false);
  return able && engine !== null;
}

const button =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const quiet = `${button} border border-slate-300 bg-white text-slate-800 hover:border-teal-500`;

/** The picture has just arrived under a long form: bring all of it on screen. */
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/**
 * "Measure on the call": the patient's video from the Meet tab, here beside
 * the reading box, with the limb's lines and the live angle on it. When they
 * hold still the number is held, and "Use this" puts it in the box; nothing
 * is saved until the step's own Save. "Show the patient" opens the patient
 * view, a window with only their picture and the angle, to present in Meet.
 */
export default function CallMeasure({ movement, side, onUse }: { movement: string; side: Side | null; onUse: (value: number) => void }) {
  const engine = useContext(CallContext)!;
  const { subscribe, getState, setPanel, start, stop, take, switchPerson, openPatientView } = engine;
  const state = useSyncExternalStore(subscribe, getState, () => CALL_OFF);

  const [used, setUsed] = useState<number | null>(null);

  useEffect(() => {
    engine.setTarget(side ? { movement, side } : null);
    return () => engine.setTarget(null);
  }, [engine, movement, side]);

  if (state.phase !== "on") {
    return (
      <div data-testid="call-measure" data-phase={state.phase} className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
        <button
          type="button"
          data-testid="call-measure-start"
          onClick={() => void start()}
          disabled={!side || state.phase === "starting"}
          className={`${button} bg-teal-700 text-white hover:bg-teal-800`}
        >
          <i aria-hidden className="fa-solid fa-video" /> {state.phase === "starting" ? "Starting… a few seconds" : "Measure on the call"}
        </button>
        <p className="mt-1.5 text-sm text-slate-700">
          {side
            ? "Pick the Google Meet tab when your browser asks. The angle is then drawn on the patient, live. Tell them first: \u201cI\u2019ll measure on the video. Nothing is recorded.\u201d"
            : "Choose the side first."}
        </p>
        {state.problem && (
          <p role="alert" className="mt-1 text-sm font-semibold text-red-800">
            {state.problem}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      ref={bringIntoView}
      data-testid="call-measure"
      data-phase="on"
      className="scroll-mb-60 scroll-mt-20 space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3"
    >
      {/* Picture and number side by side, so both are on screen together with
          the step's own buttons under them. */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <canvas
          ref={setPanel}
          width={1024}
          height={1024 / PICTURE_ASPECT}
          role="img"
          aria-label="The patient on the call, with the angle drawn on them"
          className="block w-full min-w-0 self-start rounded-lg bg-slate-900 sm:w-auto sm:flex-[2_1_0]"
        />
        <div className="flex min-w-0 flex-col gap-2 sm:flex-[1_1_0]">
          <p className="flex items-baseline gap-2 text-slate-900">
            <span data-testid="call-measure-live" className="min-w-[3ch] font-display text-5xl font-extrabold tabular-nums">
              {state.value === null ? "–" : `${state.value}°`}
            </span>
            <span className="text-sm text-slate-700">now</span>
          </p>
          <div role="status" aria-live="polite">
            {state.held !== null ? (
              <button
                type="button"
                data-testid="call-measure-use"
                onClick={() => {
                  onUse(state.held!);
                  setUsed(state.held);
                  take();
                }}
                className={`${button} min-h-[52px] w-full bg-teal-700 text-base text-white hover:bg-teal-800`}
              >
                Use this: {state.held}°
              </button>
            ) : (
              <p className="flex min-h-[52px] items-center text-sm font-semibold text-slate-700">
                {used === null ? "Ask them to hold still at the end." : `${used}° is in the box. Save it, or measure again.`}
              </p>
            )}
          </div>
          <button type="button" data-testid="call-measure-show" onClick={openPatientView} className={quiet}>
            <i aria-hidden className="fa-solid fa-up-right-from-square" /> Show the patient
          </button>
          {state.people > 1 && (
            <button type="button" data-testid="call-measure-switch" onClick={switchPerson} className={quiet}>
              Wrong person? Switch
            </button>
          )}
          <button type="button" data-testid="call-measure-stop" onClick={stop} className={quiet}>
            Stop measuring
          </button>
        </div>
      </div>
      {state.advice && (
        <p data-testid="call-measure-advice" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {state.advice}
        </p>
      )}
      {state.patientView === "open" && (
        <p data-testid="call-measure-present" className="text-sm text-slate-800">
          In Meet, press <strong>Share screen</strong> and pick <strong>{PATIENT_VIEW_TITLE}</strong>. They see only their own video and the angle. Keep that window open.
        </p>
      )}
      {state.patientView === "blocked" && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          Your browser blocked the new window. Allow pop-ups for this site, then press Show the patient again.
        </p>
      )}
      <p className="text-xs text-slate-600">An estimate. Use it only when the lines sit on the leg. The video is read on this computer only and is not recorded.</p>
    </div>
  );
}
