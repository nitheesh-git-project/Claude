"use client";

import { useEffect, useRef, useState } from "react";
import Spinner from "@/components/system/Spinner";
import { screenStatusLine, type PatientControl } from "@/lib/cockpit";
import type { PreviewStatus } from "@/components/therapist/assessment/PatientPreview";
import type { CompanionSeen } from "@/lib/companionScreen";
import { PATIENT_VIEW_TITLE } from "@/lib/callMeasure";

const SKIP_REASON = "This step cannot be skipped";

/**
 * The same three actions on every step, always on screen (sticky at the
 * bottom of every width): Stop test is an emergency stop (it stops the clock
 * and puts Rest on the patient's screen at once, then asks why), Skip leaves
 * the step out (only where the step may be left out), and one big Save and
 * next that stays disabled until the set-up is ticked and a result exists,
 * with the line underneath saying what is missing. A Skip that is off says
 * why in a line of its own (a title alone is read by neither a phone nor a
 * screen reader, and a disabled button cannot be focused to find it).
 *
 * Above them, one line says whether the patient can see their screen (one
 * dot, one sentence: `screenStatusLine`). The patient's screen follows the
 * test by itself - a step opens on Get ready, a timer's start is Go, its end
 * Done, a redo Get ready again, Stop test Rest - so the manual controls sit
 * folded behind "Patient screen: Auto", for the rare override. "Show it on
 * the call" opens the same screen as a window to share in Meet.
 *
 * What was just saved is said here, in the note's own row, not in a toast: on
 * a phone a toast lay over Stop test and Save for five seconds a step. Any
 * other toast is kept above the bar (--app-bottom-inset, globals.css).
 */
export default function ActionBar({
  skippable,
  canSave,
  saving,
  busy,
  primaryLabel,
  note,
  justSaved = null,
  another = null,
  onStop,
  onSkip,
  onSave,
  screen,
  keyHint,
}: {
  skippable: boolean;
  canSave: boolean;
  /** Save and next is working: it shows a spinner. */
  saving: boolean;
  /** Anything is working: the other two wait. */
  busy: boolean;
  primaryLabel: string;
  /** What is missing, or the reminder that Stop test keeps nothing. */
  note: string;
  /** The step just saved or skipped ("Pain score saved"), until the next one. */
  justSaved?: { step: string; how: "saved" | "skipped" } | null;
  /** Saves and stays, for a step with sides or several movements; null when
   *  one reading is the whole step or none is ready. */
  another?: { label: string; onClick: () => void } | null;
  onStop: () => void;
  onSkip: () => void;
  onSave: () => void;
  screen?: {
    firstName: string;
    controls: PatientControl[];
    active: string | null;
    status: PreviewStatus;
    onControl: (control: PatientControl) => void;
    onRetry: () => void;
    /** Whether the patient's screen is open (E12); null while not yet known. */
    seen: CompanionSeen | null;
    /** The window to share in Meet, so they see each step inside the call
     *  itself; null on a device that can't share one. */
    onCall: { state: "closed" | "open" | "blocked"; open: () => void; close: () => void } | null;
    /** Hindi on the shared window; null when the clinic has it off. */
    hindi: { on: boolean; onToggle: () => void } | null;
  };
  /** The one-line keyboard hint; shown from `md` up (a keyboard is likely). */
  keyHint?: string;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => document.body.style.setProperty("--app-bottom-inset", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty("--app-bottom-inset");
    };
  }, []);
  return (
    <div ref={barRef} data-notebook-avoid="" className="sticky bottom-0 z-20 -mx-3 space-y-1.5 bg-slate-50 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:-mx-1 sm:px-1">
      {screen && <ScreenRow screen={screen} />}
      <div role="group" aria-label="Step actions" className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-2 sm:gap-2.5">
        <button
          type="button"
          data-testid="action-stop"
          onClick={onStop}
          disabled={busy}
          className="min-h-[52px] flex-[1_1_5.5rem] rounded-xl border border-red-200 bg-red-50 text-base font-bold text-red-800 transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:opacity-60"
        >
          Stop test
        </button>
        <button
          type="button"
          data-testid="action-skip"
          onClick={onSkip}
          disabled={busy || !skippable}
          aria-describedby={skippable ? undefined : "action-skip-reason"}
          title={skippable ? undefined : SKIP_REASON}
          className="min-h-[52px] flex-[1_1_4.5rem] rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-900 transition hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Skip
        </button>
        <button
          type="button"
          data-testid="action-save"
          onClick={onSave}
          disabled={busy || !canSave}
          aria-describedby="action-note"
          className="inline-flex min-h-[52px] flex-[3_1_8rem] items-center justify-center gap-2 rounded-xl bg-teal-700 px-2 text-base sm:text-lg font-bold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {saving && <Spinner />}
          {saving ? "Saving…" : primaryLabel}
        </button>
      </div>
      {another && (
        <button
          type="button"
          data-testid="action-save-another"
          onClick={another.onClick}
          disabled={busy}
          className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl border border-teal-700 bg-white px-4 text-base font-bold text-teal-800 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {another.label}
        </button>
      )}
      {!skippable && (
        <p id="action-skip-reason" data-testid="action-skip-reason" className="px-1 text-center text-xs text-slate-700">
          {SKIP_REASON}.
        </p>
      )}
      <div aria-live="polite" className="flex flex-wrap items-baseline justify-center gap-x-4 px-1 text-center">
        {justSaved && (
          <p data-testid="action-saved" className={`text-[13px] font-bold ${justSaved.how === "saved" ? "text-teal-800" : "text-slate-700"}`}>
            {justSaved.how === "saved" && <i aria-hidden="true" className="fa-solid fa-check mr-1" />}
            {justSaved.step} {justSaved.how}
          </p>
        )}
        <p id="action-note" data-testid="action-note" className="text-[13px] text-slate-700">
          {note}
        </p>
        {keyHint && (
          <p data-testid="key-hint" className="hidden text-xs text-slate-600 md:block">
            {keyHint}
          </p>
        )}
      </div>
    </div>
  );
}

type ScreenProps = NonNullable<Parameters<typeof ActionBar>[0]["screen"]>;

/** The status line and the folded manual controls for the patient's screen. */
function ScreenRow({ screen }: { screen: ScreenProps }) {
  const [open, setOpen] = useState(false);
  const shared = screen.onCall?.state === "open";
  const line =
    shared && screen.status !== "failed"
      ? { tone: "ok" as const, text: `Share the window \u201c${PATIENT_VIEW_TITLE}\u201d in Meet, and leave it up.` }
      : screenStatusLine(screen.status, screen.seen, screen.firstName);
  const DOT: Record<typeof line.tone, string> = { ok: "bg-emerald-600", wait: "bg-amber-500", bad: "bg-red-600", idle: "bg-slate-400" };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-2 py-1 sm:px-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p data-testid="bar-screen-status" className={`flex min-h-[40px] min-w-0 items-center gap-2 text-[13px] font-semibold ${line.tone === "bad" ? "text-red-800" : "text-slate-800"}`}>
          <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[line.tone]}`} />
          <span className="min-w-0">{line.text}</span>
          {screen.status === "failed" && (
            <button type="button" onClick={screen.onRetry} className="min-h-[44px] font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600">
              Try again
            </button>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-x-1">
        {shared && screen.hindi && (
          <button
            type="button"
            lang="hi"
            data-testid="patient-view-hindi"
            aria-pressed={screen.hindi.on}
            onClick={screen.hindi.onToggle}
            className={`min-h-[44px] rounded-lg px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              screen.hindi.on ? "bg-teal-700 text-white" : "text-slate-800 hover:bg-slate-100"
            }`}
          >
            हिन्दी
          </button>
        )}
        {screen.onCall && (
          <button
            type="button"
            data-testid="patient-view-toggle"
            onClick={shared ? screen.onCall.close : screen.onCall.open}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-bold text-teal-900 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <i aria-hidden="true" className="fa-solid fa-up-right-from-square" /> {shared ? "Close patient view" : "Show it on the call"}
          </button>
        )}
        <button
          type="button"
          data-testid="patient-screen-toggle"
          aria-expanded={open}
          aria-controls="patient-screen-controls"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[44px] rounded-lg px-2 text-[13px] font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          Patient screen: Auto <span aria-hidden="true">{open ? "▴" : "▾"}</span>
        </button>
        </div>
      </div>
      {screen.onCall?.state === "blocked" && (
        <p role="alert" className="pb-1.5 text-sm font-semibold text-red-800">
          Your browser blocked the new window. Allow pop-ups for this site, then press Show it on the call again.
        </p>
      )}
      {open && (
        <div
          id="patient-screen-controls"
          role="group"
          aria-label={`${screen.firstName}'s screen`}
          data-testid="patient-screen-controls"
          className="mb-1 flex min-w-0 overflow-x-auto rounded-xl border border-slate-300 bg-slate-100 p-0.5"
        >
          {screen.controls.map((c) => (
            <button
              key={c.key}
              type="button"
              data-testid={`patient-${c.key}`}
              aria-pressed={screen.active === c.key}
              onClick={() => screen.onControl(c)}
              className={`min-h-[44px] flex-1 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                screen.active === c.key ? "bg-teal-700 text-white" : "text-slate-900 hover:bg-white"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
