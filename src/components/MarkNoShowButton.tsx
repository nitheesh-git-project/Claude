"use client";

import { recordFinishedSession } from "@/lib/sessionChangeSignal";
import { useOptimistic, useState, useTransition } from "react";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/useRouter";
import { useConfirm } from "@/lib/useConfirm";
import { debugNow, debugNowHeaders } from "@/lib/debugNow";

export default function MarkNoShowButton({
  appointmentId,
  slotTime,
  large = false,
}: {
  appointmentId: string;
  /** The therapist's session card: a full-size target beside Done. */
  large?: boolean;
  /** The session's start. Before it a no-show cannot be marked (the route
   *  refuses it, and so does this button -- it used to open its confirmation
   *  for a session still ahead and only fail afterwards). */
  slotTime?: string | null;
}) {
  // The parent only renders this button while status === "confirmed", so a
  // real success unmounts it via router.refresh() before this optimistic
  // overlay would ever need to clear on its own -- a failure just reverts
  // to the base `false` and the button reappears for a retry. See
  // PatientActiveToggle's comment for the general pattern.
  const [optimisticDone, setOptimisticDone] = useOptimistic(false);
  const { show } = useToast();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { confirm, dialog } = useConfirm();

  async function handleMarkNoShow() {
    if (slotTime && Date.parse(slotTime) > debugNow()) {
      setError("A no-show can only be marked once the session's time has passed.");
      return;
    }
    if (
      !(await confirm(
        "Mark this session as a no-show? The patient didn't attend. This won't change payout eligibility - the therapist still held the slot, same as a completed session."
      ))
    )
      return;
    setError(null);
    startTransition(async () => {
      setOptimisticDone(true);
      let res: Response;
      try {
        res = await fetch("/api/appointments/complete-session", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...debugNowHeaders() },
          body: JSON.stringify({ appointmentId, noShow: true }),
        });
      } catch {
        // Thrown out of the transition, a dropped connection reached the
        // error page; it is a sentence instead.
        setOptimisticDone(false);
        setError("We couldn't reach the server. Check the connection and try again.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not update. Please try again.");
        // "Not late enough yet" changed nothing, so the card stays as it is.
        if (res.status === 409 && !data.notYet) {
          // Someone else already changed this session (marked it done, or
          // the patient cancelled it) - refresh so this stops showing it as
          // still actionable.
          router.refresh();
        }
        return;
      }
      recordFinishedSession(appointmentId);
      show("Marked as a no-show.");
      router.refresh();
    });
  }

  if (optimisticDone) {
    return <span className="text-[11px] font-semibold text-slate-500">Marked as no-show</span>;
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleMarkNoShow}
        disabled={isPending}
        className={`bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-semibold rounded-lg transition ${
          large ? "min-h-[44px] px-4 text-sm" : "px-3 py-1.5 text-[11px]"
        }`}
      >
        No-Show
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
      {dialog}
    </div>
  );
}
