"use client";

import { useId, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "@/lib/useRouter";
import { useSaveSetting } from "@/lib/useSaveSetting";
import { useConfirm } from "@/lib/useConfirm";
import { settingRowProblem } from "@/lib/settingRows";

/**
 * The two ways a setting is changed anywhere in Settings: a short list of
 * boxes with one Save under it, and a switch that saves itself. Every rule on
 * a screen used to be its own card with its own Save and its own paragraph;
 * these keep one line of words each and one button for the group.
 */
export type SettingRow = {
  settingKey: string;
  title: string;
  /** One line: what changes for a patient or for you. */
  help?: ReactNode;
  /** The box's spoken name, when the title alone is not enough. */
  label?: string;
} & (
  | { kind?: "number"; value: number; unit: string; min?: number; max?: number }
  | { kind: "text"; value: string; rows?: number; maxLength?: number; placeholder?: string }
);

const BOX = "rounded-lg border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600";

export default function SettingRows({
  rows,
  warn,
  testId,
}: {
  rows: SettingRow[];
  /** Said under the list, from what is typed rather than what is saved. */
  warn?: (typed: Record<string, string>) => ReactNode;
  testId?: string;
}) {
  const saveSetting = useSaveSetting();
  const router = useRouter();
  const baseId = useId();
  // Only what somebody has typed; the rest reads from what is saved, so a
  // refresh (or another admin's change) shows without a remount.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<{ key: string | null; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // Synchronous: `disabled` lands a render too late for a double tap.
  const savingRef = useRef(false);

  const current = Object.fromEntries(rows.map((r) => [r.settingKey, typed[r.settingKey] ?? String(r.value)]));
  const changed = rows.filter((r) => current[r.settingKey].trim() !== String(r.value));
  const warning = warn?.(current);

  function save() {
    if (savingRef.current) return;
    setSaved(false);
    for (const r of changed) {
      const problem = r.kind === "text" ? null : settingRowProblem(current[r.settingKey], r.min, r.max);
      if (problem) {
        setError({ key: r.settingKey, text: problem });
        return;
      }
    }
    setError(null);
    savingRef.current = true;
    startTransition(async () => {
      // One at a time, so a refusal names the row it belongs to and the ones
      // before it are kept.
      for (const r of changed) {
        try {
          await saveSetting(r.settingKey, r.kind === "text" ? current[r.settingKey] : Number(current[r.settingKey]));
        } catch (e) {
          setError({ key: r.settingKey, text: e instanceof Error ? e.message : "Could not save. Please try again." });
          savingRef.current = false;
          // No refresh: with the connection gone it would replace the whole
          // page. A row saved before this one is still in its box, and
          // sending it again changes nothing.
          return;
        }
      }
      savingRef.current = false;
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div data-testid={testId}>
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const id = `${baseId}-${r.settingKey}`;
          const wrong = error?.key === r.settingKey;
          const shared = {
            id,
            value: current[r.settingKey],
            "aria-label": r.label,
            "aria-describedby": r.help ? `${id}-help` : undefined,
            "aria-invalid": wrong || undefined,
            onChange: (e: { target: { value: string } }) => {
              setTyped((t) => ({ ...t, [r.settingKey]: e.target.value }));
              setSaved(false);
              if (wrong) setError(null);
            },
          };
          return (
            <li key={r.settingKey} className={r.kind === "text" ? "py-4 first:pt-0" : "flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4 first:pt-0"}>
              <div className={r.kind === "text" ? "" : "min-w-0 flex-1 basis-72"}>
                <label htmlFor={id} className="block text-sm font-semibold text-slate-900">
                  {r.title}
                </label>
                {r.help && (
                  <p id={`${id}-help`} className="mt-0.5 max-w-2xl text-sm text-slate-600">
                    {r.help}
                  </p>
                )}
                {wrong && (
                  <p role="alert" className="mt-1 text-sm font-semibold text-red-700">
                    {error.text}
                  </p>
                )}
              </div>
              {r.kind === "text" ? (
                (r.rows ?? 1) > 1 ? (
                  <textarea {...shared} data-draft={`admin-setting:${r.settingKey}`} rows={r.rows} maxLength={r.maxLength} placeholder={r.placeholder} className={`${BOX} mt-2 w-full py-2.5`} />
                ) : (
                  <input {...shared} type="text" maxLength={r.maxLength} placeholder={r.placeholder} className={`${BOX} mt-2 h-11 w-full`} />
                )
              ) : (
                <div className="flex items-center gap-2">
                  <input {...shared} type="number" inputMode="numeric" min={r.min ?? 0} max={r.max} step={1} className={`${BOX} h-11 w-24 text-right`} />
                  <span className="w-28 text-sm text-slate-600">{r.unit}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {warning && <div className="mb-3 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">{warning}</div>}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={save}
          disabled={isPending || changed.length === 0}
          className="min-h-11 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500"
        >
          {isPending ? "Saving…" : "Save"}
        </button>
        <span role="status" className="text-sm text-slate-600">
          {saved && changed.length === 0 ? (
            <span className="font-semibold text-teal-700">Saved.</span>
          ) : changed.length > 0 ? (
            "Not saved yet."
          ) : (
            ""
          )}
        </span>
        {error && !error.key && <span className="text-sm text-red-700">{error.text}</span>}
      </div>
    </div>
  );
}

/** A switch that saves the moment it is tapped. */
export function SettingSwitch({
  settingKey,
  save,
  title,
  help,
  value,
  note,
  confirmOff,
  confirmOn,
  testId,
}: {
  /** One of these two: a key `update-setting` knows, or a route of its own. */
  settingKey?: string;
  save?: (next: boolean) => Promise<void>;
  title: string;
  help?: ReactNode;
  /** Null: it could not be read, so there is nothing true to switch. */
  value: boolean | null;
  /** A standing fact about it, shown whether or not it is touched. */
  note?: ReactNode;
  /** Asked only before it goes off, for a switch that takes something away. */
  confirmOff?: string | null;
  confirmOn?: string | null;
  testId?: string;
}) {
  const saveSetting = useSaveSetting();
  const router = useRouter();
  const helpId = useId();
  const { confirm, dialog } = useConfirm();
  const [shown, setShown] = useOptimistic(value);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (shown === null) return;
    const next = !shown;
    const ask = next ? confirmOn : confirmOff;
    // Asked before the transition: a dialog waiting inside one never paints.
    if (ask && !(await confirm(ask))) return;
    setError(null);
    startTransition(async () => {
      setShown(next);
      try {
        if (save) await save(next);
        else if (settingKey) await saveSetting(settingKey, next);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="flex items-center justify-between gap-5 py-4 first:pt-0 last:pb-0">
      {dialog}
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        {help && (
          <p id={helpId} className="mt-0.5 max-w-2xl text-sm text-slate-600">
            {help}
          </p>
        )}
        {note && <div className="mt-1 max-w-2xl text-sm text-amber-800">{note}</div>}
        {shown === null && <p className="mt-1 text-sm text-amber-800">We couldn&apos;t read this just now. Refresh to try again.</p>}
        {error && (
          <p role="alert" className="mt-1 text-sm font-semibold text-red-700">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={isPending || shown === null}
        aria-pressed={shown ?? false}
        aria-label={title}
        aria-describedby={help ? helpId : undefined}
        data-testid={testId}
        className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-60 ${shown ? "bg-teal-700" : "bg-slate-300"}`}
      >
        <span className="absolute -inset-2.5" aria-hidden />
        <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${shown ? "left-[22px]" : "left-0.5"}`} aria-hidden />
      </button>
    </div>
  );
}
