"use client";

import { useId, useState } from "react";
import OverlayPortal from "@/components/system/OverlayPortal";
import { useDialogChrome } from "@/lib/useDialogChrome";

// In-app replacement for window.prompt() -- same rationale as
// ConfirmDialog.tsx (inconsistent native styling, blocks the render thread,
// can't be restyled/localized). Returns the typed text on submit, or lets
// the caller treat a cancel the same way window.prompt's null return does.
export default function PromptDialog({
  message,
  defaultValue = "",
  placeholder,
  confirmLabel = "OK",
  cancelLabel = "Cancel",
  title,
  fieldLabel,
  keepFirst = false,
  submitting = false,
  onSubmit,
  onCancel,
}: {
  message: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** The question as a heading; `message` is then the detail under it. */
  title?: string;
  /** What the box is for, when `message` does not ask for it. */
  fieldLabel?: string;
  /** Going ahead costs the person something: not going ahead is then the
   *  main button, and going ahead a red one beside it. */
  keepFirst?: boolean;
  submitting?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const messageId = useId();
  const titleId = useId();
  const fieldId = useId();
  const { panelRef, dialogProps } = useDialogChrome({
    onClose: onCancel,
    labelledBy: title ? titleId : messageId,
    alert: true,
  });

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
        onClick={onCancel}
      >
        <div
          ref={panelRef}
          {...dialogProps}
          className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6"
          onClick={(e) => e.stopPropagation()}
        >
          {title && (
            <h2 id={titleId} className="mb-2 font-display text-xl font-bold text-slate-900">
              {title}
            </h2>
          )}
          <p
            id={messageId}
            className={`text-base leading-relaxed ${
              keepFirst ? "rounded-xl bg-red-50 px-3 py-2.5 font-semibold text-red-900" : "text-slate-700"
            }`}
          >
            {message}
          </p>
          {fieldLabel && (
            <p id={fieldId} className="mt-4 text-sm font-semibold text-slate-800">
              {fieldLabel}
            </p>
          )}
          <textarea
            aria-labelledby={fieldLabel ? fieldId : messageId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            rows={2}
            className="w-full mt-2 p-2.5 text-base rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <div className={`mt-4 flex flex-wrap justify-end gap-2 ${keepFirst ? "flex-row-reverse" : ""}`}>
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className={`min-h-11 rounded-xl px-4 text-base font-semibold transition disabled:opacity-60 ${
                keepFirst
                  ? "bg-teal-700 text-white hover:bg-teal-800 max-sm:w-full"
                  : "bg-slate-200 text-slate-800 hover:bg-slate-300"
              }`}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={() => onSubmit(value)}
              disabled={submitting}
              className={`min-h-11 rounded-xl px-4 text-base font-semibold transition disabled:opacity-60 ${
                keepFirst
                  ? "border border-red-300 text-red-700 hover:bg-red-50 max-sm:w-full"
                  : "bg-teal-700 text-white hover:bg-teal-800"
              }`}
            >
              {submitting ? "Saving..." : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
