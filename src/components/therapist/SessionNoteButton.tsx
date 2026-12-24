"use client";

import { useState } from "react";
import SessionNoteDialog from "@/components/therapist/SessionNoteDialog";
import type { CarryForward } from "@/lib/noteCarryForward";
import type { SessionNoteRow } from "@/lib/sessionNotes";
import type { SummaryForDialog } from "@/lib/sessionSummary";
import type { RecommendableOption } from "@/components/therapist/CarePlanFields";

/**
 * The entry point to a session note, rendered on the session card itself.
 *
 * Deliberately on the card rather than behind the patient's chart: the
 * moment a therapist is most able to write an accurate note is the moment
 * they finish the session and are still looking at it. Anything that costs
 * a navigation gets written later, or not at all.
 */
export default function SessionNoteButton({
  appointmentId,
  patientName,
  sessionLabel,
  note,
  editable,
  hoursLeft,
  patientId,
  sessionCompleted,
  recommendable = [],
  recommendationCategoryId = null,
  recommendationNeedsApproval = true,
  recommendationAwaitingClinic = false,
  summary,
  homeExercisePrefill = null,
  carryForward = null,
}: {
  appointmentId: string;
  patientName: string;
  sessionLabel: string;
  note: SessionNoteRow | null;
  /** Whether the note is still inside its 24-hour edit window. Decided on
   *  the server (the page already has a request-time clock) rather than
   *  from the browser's, so the two never disagree at hydration -- and the
   *  submit route re-checks anyway, which is the real enforcement. */
  editable: boolean;
  /** Hours left in that window, for the dialog's own warning line. */
  hoursLeft: number | null;
  patientId: string;
  /** Whether the session has been marked complete. Gates the optional
   *  recommend section inside the dialog -- a plan is written after seeing
   *  someone, and the submit route re-checks. */
  sessionCompleted: boolean;
  /** Programmes admin has cleared for recommendation, resolved server-side.
   *  Empty hides the section rather than showing an empty picker. */
  recommendable?: RecommendableOption[];
  /** The session's own condition, which a recommendation starts on. */
  recommendationCategoryId?: string | null;
  /** Whether the clinic reviews a recommendation before the patient sees
   *  it. Defaults to true, matching the setting it comes from -- the wrong
   *  default here would promise a therapist their patient can see something
   *  nobody has approved. */
  recommendationNeedsApproval?: boolean;
  /** This patient already has a recommendation in the clinic's queue. */
  recommendationAwaitingClinic?: boolean;
  /** The patient's summary of this session, written beside the note. */
  summary: SummaryForDialog;
  /** The active Home exercises as a line, for a new note's empty field. */
  homeExercisePrefill?: string | null;
  /** What the patient's last note carries into a new one. */
  carryForward?: CarryForward | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${
          note
            ? "border border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:text-teal-800"
            : "bg-teal-700 text-white hover:bg-teal-800"
        }`}
      >
        <i aria-hidden className={`fa-solid ${note ? "fa-file-lines" : "fa-pen-to-square"} text-[13px]`} />
        {note ? (editable ? "Edit session note" : "View session note") : "Add session note"}
      </button>

      {open && (
        <SessionNoteDialog
          appointmentId={appointmentId}
          patientName={patientName}
          sessionLabel={sessionLabel}
          existing={note}
          locked={!!note && !editable}
          hoursLeft={hoursLeft}
          patientId={patientId}
          sessionCompleted={sessionCompleted}
          recommendable={recommendable}
          recommendationCategoryId={recommendationCategoryId}
          recommendationNeedsApproval={recommendationNeedsApproval}
          recommendationAwaitingClinic={recommendationAwaitingClinic}
          summary={summary}
          homeExercisePrefill={homeExercisePrefill}
          carryForward={carryForward}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
