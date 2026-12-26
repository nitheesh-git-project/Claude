"use client";

import { useId } from "react";
import OverlayPortal from "@/components/system/OverlayPortal";
import { useDialogChrome } from "@/lib/useDialogChrome";

/**
 * Asked by "Cancel Session" before anything else, when the same session could
 * be moved instead (`patientRescheduleBlock` allowed it). Three answers, not
 * two: moving, going on to cancel, and changing nothing. Escape and the
 * backdrop are the third -- never "cancel", because a key press must not be
 * the thing that gives a booking up.
 */
export default function MoveInsteadDialog({
  message,
  onMove,
  onCancelAnyway,
  onKeep,
}: {
  message: string;
  onMove: () => void;
  onCancelAnyway: () => void;
  onKeep: () => void;
}) {
  const messageId = useId();
  const { panelRef, dialogProps } = useDialogChrome({
    onClose: onKeep,
    labelledBy: messageId,
    alert: true,
  });
  return (
    <OverlayPortal>
      {/* z-[80], the confirmation layer (docs/rules/frontend.md). */}
      <div
        className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
        onClick={onKeep}
      >
        <div
          ref={panelRef}
          {...dialogProps}
          data-testid="move-instead-dialog"
          className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 id={messageId} className="mb-2 font-display text-xl font-bold text-slate-900">
            Move it instead?
          </h2>
          <p className="text-base text-slate-700 leading-relaxed">
            {message}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={onMove}
              className="min-h-11 rounded-xl bg-teal-700 px-4 text-base font-semibold text-white hover:bg-teal-800"
            >
              Pick a new time
            </button>
            <button
              type="button"
              onClick={onCancelAnyway}
              className="min-h-11 rounded-xl px-4 text-base font-semibold text-red-700 hover:bg-red-50"
            >
              No, cancel it
            </button>
            <button
              type="button"
              onClick={onKeep}
              className="min-h-11 rounded-xl bg-slate-100 px-4 text-base font-semibold text-slate-800 hover:bg-slate-200"
            >
              Keep my session as it is
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
