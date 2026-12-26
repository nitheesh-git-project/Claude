"use client";

import { useEffect, useState } from "react";
import SessionNoteDialog from "@/components/therapist/SessionNoteDialog";
import type { CarryForward } from "@/lib/noteCarryForward";
import { debugNow } from "@/lib/debugNow";
import type { SessionNoteRow } from "@/lib/sessionNotes";
import type { SummaryForDialog } from "@/lib/sessionSummary";
import type { RecommendableOption } from "@/components/therapist/CarePlanFields";

/**
 * The therapist's Done. It no longer closes a session on its own: it opens
 * the session note with the Pain Map step, and saving that note is what
 * finishes the session (the complete-session route refuses a therapist's
 * Done without both). Rating follows on the completed card.
 *
 * Before the start time there is no Done (and no No Show beside it) at all,
 * only a quiet line saying when they open: a primary button on a session
 * weeks away that could only answer "not yet" was a trap. The first render
 * judges by the server's clock (`serverNowMs`), so server and browser agree;
 * after mount the debug bar's clock decides, and it is re-checked every 30s
 * so a card left open turns into Done when the session starts. A click that
 * still lands early (a clock between checks) says so inline, on a full row
 * of its own (`basis-full`).
 */
export default function FinishSessionButton({
  appointmentId,
  slotTime,
  patientName,
  sessionLabel,
  note,
  editable,
  hoursLeft,
  patientId,
  recommendable = [],
  recommendationCategoryId = null,
  recommendationNeedsApproval = true,
  recommendationAwaitingClinic = false,
  summary,
  homeExercisePrefill = null,
  carryForward = null,
  beside,
  serverNowMs,
}: {
  /** The server's clock at render, for the first paint's "has it started". */
  serverNowMs?: number;
  /** Rendered next to Done in one unbreakable pair (the card's No Show), so
   *  a long Join label in the same row can never push it under Done. */
  beside?: React.ReactNode;
  appointmentId: string;
  slotTime: string | null;
  patientName: string;
  sessionLabel: string;
  note: SessionNoteRow | null;
  editable: boolean;
  hoursLeft: number | null;
  patientId: string;
  recommendable?: RecommendableOption[];
  /** The session's own condition, which a recommendation starts on. */
  recommendationCategoryId?: string | null;
  recommendationNeedsApproval?: boolean;
  recommendationAwaitingClinic?: boolean;
  /** The patient's summary of this session, written beside the note. */
  summary: SummaryForDialog;
  /** The active Home exercises as a line, for a new note's empty field. */
  homeExercisePrefill?: string | null;
  /** What the patient's last note carries into a new one. */
  carryForward?: CarryForward | null;
}) {
  const [open, setOpen] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const slotMs = slotTime ? Date.parse(slotTime) : NaN;
  const [ahead, setAhead] = useState(
    () => Number.isFinite(slotMs) && serverNowMs !== undefined && slotMs > serverNowMs
  );
  // Days ahead there is nothing to say about Done yet; the line comes in with
  // the Join one, half a day before.
  const [soon, setSoon] = useState(() => serverNowMs === undefined || slotMs - serverNowMs < 12 * 3_600_000);
  useEffect(() => {
    if (!Number.isFinite(slotMs)) return;
    const check = () => {
      setAhead(slotMs > debugNow());
      setSoon(slotMs - debugNow() < 12 * 3_600_000);
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [slotMs]);

  function handleClick() {
    // Judged against the debug bar's clock, the same one the route reads.
    if (slotTime && new Date(slotTime).getTime() > debugNow()) {
      setNotYet(true);
      return;
    }
    setNotYet(false);
    setOpen(true);
  }

  if (ahead && !soon) return null;
  if (ahead) {
    return (
      <p data-testid="finish-not-yet" className="flex items-center gap-2 text-sm text-slate-600">
        <i aria-hidden className="fa-solid fa-clock" />
        Done and No Show open at the start time.
      </p>
    );
  }

  return (
    <>
      <span className="inline-flex max-w-full items-center gap-2 whitespace-nowrap">
        <button
          type="button"
          onClick={handleClick}
          aria-label="Done"
          aria-describedby={`finish-help-${appointmentId}`}
          className="inline-flex min-h-[44px] min-w-0 flex-col items-start justify-center rounded-lg bg-teal-700 px-3.5 py-1.5 text-left text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          <span className="text-sm font-semibold leading-tight">Done</span>
          {/* What Done does, on the button: the note (and the condition
              type's exam, where it needs one), then the session closes. */}
          {/* On a phone it may wrap (the row around it does not): at 360px,
              Done with this line beside No Show was 5px wider than the card. */}
          <span id={`finish-help-${appointmentId}`} className="whitespace-normal sm:whitespace-nowrap text-[13px] font-normal leading-tight text-teal-50">
            Note and exam, then it closes
          </span>
        </button>
        {beside}
      </span>
      {notYet && (
        <span role="status" className="order-last basis-full text-[13px] text-red-700">
          This session hasn&apos;t started yet. You can mark it done once it&apos;s under way.
        </span>
      )}
      {open && (
        <SessionNoteDialog
          appointmentId={appointmentId}
          patientName={patientName}
          sessionLabel={sessionLabel}
          existing={note}
          locked={!!note && !editable}
          hoursLeft={hoursLeft}
          patientId={patientId}
          sessionCompleted={false}
          recommendable={recommendable}
          recommendationCategoryId={recommendationCategoryId}
          recommendationNeedsApproval={recommendationNeedsApproval}
          recommendationAwaitingClinic={recommendationAwaitingClinic}
          summary={summary}
          homeExercisePrefill={homeExercisePrefill}
          carryForward={carryForward}
          completeOnSave
          sessionStartIso={slotTime}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
