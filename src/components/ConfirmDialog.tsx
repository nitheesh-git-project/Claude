"use client";

import { useId } from "react";
import OverlayPortal from "@/components/system/OverlayPortal";
import { useDialogChrome } from "@/lib/useDialogChrome";
// A small in-app Yes/No confirmation, for actions that shouldn't use the
// browser's own window.confirm() (inconsistent styling, blocks the render
// thread, can't be restyled/localized). Not the same component as
// admin/Modal.tsx -- that one is a large scrollable content panel; this is
// a compact two-button prompt.
export default function ConfirmDialog({
  message,
  confirmLabel = "Yes",
  cancelLabel = "No",
  confirming = false,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirming?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const messageId = useId();
  // alertdialog, not dialog: this interrupts to ask a question, and the
  // message is the dialog's name -- there is no heading to point at.
  const { panelRef, dialogProps } = useDialogChrome({
    onClose: onCancel,
    labelledBy: messageId,
    alert: true,
  });
  return (
    <OverlayPortal>
      {/* z-[80]: a confirmation is always the top layer. It is asked from
          inside other overlays too (the notebook is z-[70]), and at z-50 it
          opened *behind* the notebook: the screen dimmed and the question
          was hidden. Still under the session-timeout warning (z-[100]). */}
      <div
        className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
        onClick={onCancel}
      >
        <div
          ref={panelRef}
          {...dialogProps}
          className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <p id={messageId} className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            {message}
          </p>
          <div className="flex justify-end gap-2 mt-6">
            <button
              type="button"
              onClick={onCancel}
              disabled={confirming}
              className="bg-slate-200 hover:bg-slate-300 disabled:opacity-60 text-slate-800 min-h-11 text-sm font-semibold px-4 py-2 rounded-xl transition"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={confirming}
              className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white min-h-11 text-sm font-semibold px-4 py-2 rounded-xl transition"
            >
              {confirming ? "Saving..." : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
