"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import AngleStage from "@/components/profile/progress/angle/AngleStage";
import { CALL_OFF, createCallEngine, type CallEngine, type CallShot, type CallState } from "@/components/therapist/assessment/call/callEngine";
import { angleMovementFor, meaningLine, measureAngle, type Pt } from "@/lib/angleMeasure";
import { IDENTITY } from "@/lib/angleView";
import { PICTURE_ASPECT } from "@/lib/callMeasure";
import type { Side } from "@/lib/poseMeasure";

const CallContext = createContext<CallEngine | null>(null);

/** Round the whole cockpit, so the call's tab is picked once per check and
 *  not again on every step; leaving the cockpit lets go of it. */
export function CallMeasureProvider({ children }: { children: ReactNode }) {
  const [engine] = useState(createCallEngine);
  useEffect(() => () => engine.close(), [engine]);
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

/** The patient view, for whoever offers it: null where it can't be shared
 *  into the call (no phone browser can share a window). */
export function usePatientView(): { state: CallState["patientView"]; open: () => void; close: () => void } | null {
  const engine = useCallEngine();
  const able = useSyncExternalStore(never, canCapture, () => false);
  const state = useSyncExternalStore(engine.subscribe, () => engine.getState().patientView, () => CALL_OFF.patientView);
  return able ? { state, open: engine.openPatientView, close: engine.closePatientView } : null;
}

export function useCallEngine(): CallEngine {
  return useContext(CallContext)!;
}

const button =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const quiet = `${button} border border-slate-300 bg-white text-slate-800 hover:border-teal-500`;

/** The picture has just arrived under a long form: bring all of it on screen. */
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** Puts a reading in the step's box; `instead`: in place of that earlier one. */
type UseReading = (value: number, instead?: number) => void;

/** The live picture's own shape and place, so nothing jumps when it freezes. */
const STAGE = "aspect-[2/1] min-h-[220px] w-full min-w-0 self-start sm:w-auto sm:flex-[2_1_0]";
const nothing = () => {};

/**
 * The picture the reading came from, with its dots. The tracker can put a dot
 * on the other knee, or read a soft picture ten degrees out, and a number alone
 * does not show it: here the physiotherapist sees each dot and drags one that
 * is off, and the number in the box follows. Right already, it asks nothing.
 */
function CheckDots({ shot, movement, rough, onUse, onAgain, onStop }: { shot: CallShot; movement: string; rough: boolean; onUse: UseReading; onAgain: () => void; onStop: () => void }) {
  const def = angleMovementFor(movement)!;
  const [points, setPoints] = useState<readonly Pt[]>(shot.points);
  const [active, setActive] = useState<number | null>(null);
  const [opposite, setOpposite] = useState(false);
  // Which way the knee went matters at straight, never at the end of a bend.
  const pastStraight = movement === "knee_extension" ? def.oppositeLabel : null;
  const moved = points !== shot.points || opposite;
  const image = { width: shot.picture.width, height: shot.picture.height };
  const result = moved ? measureAngle({ movement, points: [...points], image, opposite }) : null;
  const value = result === null ? shot.value : result.ok ? result.value : null;

  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  // What the box holds from here, so a correction replaces it and nothing else.
  const inBox = useRef(shot.value);
  useEffect(() => {
    if (value === null || value === inBox.current) return;
    onUse(value, inBox.current);
    inBox.current = value;
  }, [value, onUse]);

  return (
    <div
      ref={bringIntoView}
      data-testid="call-measure"
      data-phase="checking"
      className="scroll-mb-60 scroll-mt-20 space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3"
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className={STAGE}>
          <AngleStage
            img={shot.picture}
            original={image}
            matrix={IDENTITY}
            points={points.map((pt, i) => ({ pt, tone: "landmark", label: `Dot ${i + 1}, the ${def.landmarks[i].label.toLowerCase()}` }))}
            activeIndex={active}
            vertexIndex={1}
            armIndices={[0, 2]}
            referenceIndices={null}
            uprightFrom={null}
            onBegin={nothing}
            onPlace={nothing}
            onMove={(i, pt) => setPoints((all) => all.map((p, j) => (j === i ? pt : p)))}
            onSelect={setActive}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-[1_1_0]">
          <p data-testid="call-measure-used" className="font-display text-5xl font-extrabold tabular-nums text-slate-900">
            {value === null ? "–" : `${value}°`}
          </p>
          {pastStraight && value !== null && <p className="text-sm font-semibold text-slate-800">{meaningLine(movement, value)}</p>}
          <h4 ref={headingRef} tabIndex={-1} className="text-base font-bold text-slate-900 outline-none">
            Is each dot on the joint?
          </h4>
          <p className="text-sm text-slate-700">
            {result && !result.ok
              ? result.message
              : rough
                ? "Look closely: on this computer the dots are less exact. Drag any that is off."
                : "Drag one if it is off. The number in the box follows."}
          </p>
          <p role="status" className="sr-only">
            {value === null ? "" : `${meaningLine(movement, value) ?? `${value} degrees.`} It is in the box.`}
          </p>
          {pastStraight && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
              <input type="checkbox" checked={opposite} onChange={(e) => setOpposite(e.target.checked)} className="h-4 w-4 accent-teal-700" />
              {pastStraight}
            </label>
          )}
          <button type="button" data-testid="call-measure-again" onClick={onAgain} className={quiet}>
            Take another reading
          </button>
          <button type="button" data-testid="call-measure-stop" onClick={onStop} className={quiet}>
            Stop measuring
          </button>
        </div>
      </div>
      <p className="text-xs text-slate-600">An estimate. This picture is on this computer only, and is gone when you move on.</p>
    </div>
  );
}

/**
 * "Measure on the call": the patient's video from the Meet tab, here beside
 * the reading box, with the limb's lines and the live angle on it. When they
 * hold still the number is held, and "Use this" puts it in the box and keeps
 * the picture it was read from up to be checked (CheckDots); nothing
 * is saved until the step's own Save. The patient sees it too when the
 * patient view is shared in Meet (PatientView.tsx).
 */
export default function CallMeasure({ movement, side, onUse }: { movement: string; side: Side | null; onUse: UseReading }) {
  const engine = useContext(CallContext)!;
  const { subscribe, getState, setPanel, start, stop, take, again, switchPerson } = engine;
  const state = useSyncExternalStore(subscribe, getState, () => CALL_OFF);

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

  if (state.checking) {
    return <CheckDots shot={state.checking} movement={movement} rough={state.rough} onUse={onUse} onAgain={again} onStop={stop} />;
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
                  take();
                }}
                className={`${button} min-h-[52px] w-full bg-teal-700 text-base text-white hover:bg-teal-800`}
              >
                Use this: {state.held}°
              </button>
            ) : (
              <p className="flex min-h-[52px] items-center text-sm font-semibold text-slate-700">
                Ask them to hold still at the end, arms off the leg.
              </p>
            )}
          </div>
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
      <p className="text-xs text-slate-600">An estimate. Use it only when the lines sit on the leg. The video is read on this computer only and is not recorded.</p>
    </div>
  );
}
