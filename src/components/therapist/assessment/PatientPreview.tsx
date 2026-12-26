"use client";

import { useEffect, useState } from "react";
import type { LiveDisplayText, LiveDisplayView } from "@/lib/assessmentRun";
import { clockShown, type CompanionSeen } from "@/lib/companionScreen";
import { screenStatusLine } from "@/lib/cockpit";
import { shownPicture } from "@/lib/stepPictures";
import StepPicture from "@/components/patient/session/StepPicture";
import ExercisePicture from "@/components/exercises/ExercisePicture";
import SendScreenLink from "@/components/therapist/assessment/SendScreenLink";

export type PreviewStatus = "idle" | "sending" | "live" | "failed";


/**
 * "What the patient sees": a small preview of the display-only screen and
 * how to put it in front of the patient (share this one, or have them open
 * the page on a second device). What it shows is chosen from the sticky
 * action bar (get ready, go, done, rest: only a phase and whether the clock
 * starts, never words). Nothing on the patient's own screen can be pressed.
 */
export default function PatientPreview({
  firstName,
  text,
  view,
  serverOffsetMs,
  status,
  onRetry,
  seen = null,
  ended = false,
  onCall = false,
}: {
  firstName: string;
  text: LiveDisplayText;
  view: LiveDisplayView | null;
  serverOffsetMs: number;
  status: PreviewStatus;
  onRetry: () => void;
  /** Whether the patient's screen is open (E12); null while unknown or once ended. */
  seen?: CompanionSeen | null;
  /** The run has ended: no status line. */
  ended?: boolean;
  /** The patient view is open to share in Meet: they need no screen of their own. */
  onCall?: boolean;
}) {
  // The mini clock reads the same server-corrected time as the patient's own
  // screen. Read in an effect, never during render.
  const [now, setNow] = useState<number | null>(null);
  const ticking = !!view?.clock;
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [ticking]);
  const clock = view && now !== null ? clockShown(view, now, serverOffsetMs) : null;

  // The one short link everywhere (T7): the same one the start panel and the
  // patient's own dashboard bar give, printed once SendScreenLink reads it.
  const [link, setLink] = useState<{ display: string; href: string } | null>(null);
  const line = screenStatusLine(status, seen, firstName);

  return (
    <section aria-labelledby="preview-heading" className="rounded-2xl bg-[#0f172a] p-3.5 text-white">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 id="preview-heading" className="font-display text-base font-bold">
          What {firstName} sees
        </h3>
        <span
          role="status"
          data-testid="preview-status"
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            status === "failed" ? "bg-red-900 text-red-100" : "bg-[#1e293b] text-blue-200"
          }`}
        >
          {ended ? "All done" : onCall && status !== "failed" ? "Patient view is open" : line.text}
        </span>
      </div>

      <div data-testid="preview-card" className="rounded-xl bg-[#1e293b] p-4 text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
          {text.exercise ? `${text.exercise.counter} · ${text.title}` : text.progress}
        </div>
        {text.exercise && (
          <div className="mx-auto mt-2 w-28" data-testid="preview-exercise">
            <ExercisePicture picture={text.exercise.picture} name={text.title} />
          </div>
        )}
        {!text.exercise && view && (
          <div className={`mx-auto mt-2 ${shownPicture(text, view.phase).scale ? "w-full" : "max-w-[15rem]"}`} data-testid="preview-picture">
            <StepPicture text={text} phase={view.phase} playing={false} />
          </div>
        )}
        <div className="mt-1.5 font-display text-xl font-bold leading-snug">{text.line}</div>
        {text.sub && <div className="mt-1 text-sm text-slate-300">{text.sub}</div>}
        {clock && (
          <div className="mt-2" aria-hidden="true">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">{clock.label}</div>
            <div className={`font-display text-4xl font-extrabold leading-none ${clock.tone === "ready" ? "text-amber-300" : clock.tone === "finished" ? "text-teal-300" : "text-white"}`}>
              {clock.text}
            </div>
          </div>
        )}
      </div>

      {status === "failed" && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {firstName}{"'"}s screen could not be updated.{" "}
          <button type="button" onClick={onRetry} className="min-h-[44px] font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300">
            Try again
          </button>
        </p>
      )}

      <details className="mt-2">
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300">
          Send {firstName} the screen link
        </summary>
        <p className="text-[13px] leading-relaxed text-slate-300">
          {firstName} can open{" "}
          <span data-testid="preview-short-link" className="font-semibold text-white [overflow-wrap:anywhere]">{link?.display ?? "…"}</span> on a laptop, tablet or TV,
          signed in as themselves. It follows this page by itself; nothing on it can be pressed.
        </p>
        <div className="mt-2" data-testid="open-patient-screen">
          <SendScreenLink firstName={firstName} onLink={setLink} />
        </div>
      </details>
    </section>
  );
}
