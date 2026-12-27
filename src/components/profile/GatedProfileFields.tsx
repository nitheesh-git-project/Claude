"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { createClient } from "@/lib/supabase/client";
import PhoneNumberField from "@/components/PhoneNumberField";
import { validateProfileChanges } from "@/lib/profileChangeValidation";
import { formatClinicDate } from "@/lib/formatDateTime";
import ProfileRows from "@/components/profile/ProfileRows";
import { PROFILE_PRIMARY, PROFILE_SECONDARY } from "@/components/profile/profileButtons";

type FieldConfig = {
  name: string;
  label: string;
  type: "text" | "date" | "number" | "select" | "phone" | "email";
  options?: string[];
  min?: string | number;
  max?: string | number;
};

export type FieldStatusMap = Record<
  string,
  | { status: "pending"; requestId: string; newValue: unknown }
  | { status: "declined"; notes: string | null }
>;

export default function GatedProfileFields({
  userId,
  fields,
  currentValues,
  fieldStatus,
  readFirst = false,
}: {
  userId: string;
  fields: FieldConfig[];
  currentValues: Record<string, string>;
  fieldStatus: FieldStatusMap;
  /** Show the details as they stand, with one Edit button, instead of opening
   *  as a form (the patient's profile). */
  readFirst?: boolean;
}) {
  const [editing, setEditing] = useState(!readFirst);
  const baseId = useId();
  const [values, setValues] = useState<Record<string, string>>(currentValues);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const supabase = createClient();

  // Prop-derived base: reverts to the real fieldStatus prop on failure (no
  // refresh happens), matches the new prop on success once router.refresh()
  // lands. Overlay entries use `null` to optimistically unlock a field
  // (withdraw) rather than set a status.
  const [optimisticFieldStatus, setOptimisticFieldStatus] = useOptimistic(
    fieldStatus,
    (state, overlay: Record<string, FieldStatusMap[string] | null>) => {
      const next = { ...state };
      for (const [name, value] of Object.entries(overlay)) {
        if (value === null) delete next[name];
        else next[name] = value;
      }
      return next;
    }
  );

  // Fields the user has actually edited this session. handleSubmit only
  // ever diffs these against fresh server data - never every editable
  // field - so a stale local draft for an untouched field (e.g. one that
  // got approved elsewhere between this mount and now) can never be
  // silently resubmitted or reverted.
  const touchedRef = useRef<Set<string>>(new Set());

  // currentValues is a new snapshot on every router.refresh() (after our
  // own submit/withdraw, but potentially after any other server refetch
  // too). Resync any field the user hasn't touched to that fresh value -
  // otherwise `values` would keep whatever was there at mount forever,
  // since useState's initializer only runs once.
  useEffect(() => {
    setValues((prev) => {
      const next = { ...currentValues };
      for (const name of touchedRef.current) {
        if (name in prev) next[name] = prev[name];
      }
      return next;
    });
  }, [currentValues]);

  function setField(name: string, value: string) {
    touchedRef.current.add(name);
    setValues((v) => ({ ...v, [name]: value }));
  }

  const editableFields = fields.filter((f) => optimisticFieldStatus[f.name]?.status !== "pending");

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setJustSubmitted(false);

    // Each changed field becomes its own request row (rather than one row
    // holding every change) so it can later be withdrawn or reviewed on
    // its own - a single shared row would mean withdrawing any one field
    // deletes the whole row and silently withdraws the others with it.
    const rows: { user_id: string; changes: Record<string, string | number | null> }[] = [];
    const submittedNames: string[] = [];
    for (const f of editableFields) {
      if (!touchedRef.current.has(f.name)) continue;
      const rawNew = (values[f.name] ?? "").trim();
      const rawOld = (currentValues[f.name] ?? "").trim();
      if (rawNew === rawOld) continue;

      let value: string | number | null;
      if (f.type === "number") {
        const n = rawNew === "" ? null : Number(rawNew);
        value = n === null || Number.isNaN(n) ? null : n;
      } else {
        value = rawNew === "" ? null : rawNew;
      }
      rows.push({ user_id: userId, changes: { [f.name]: value } });
      submittedNames.push(f.name);
    }

    if (rows.length === 0) {
      setError("You haven't changed anything yet.");
      return;
    }

    // The same value rules the approval applies, checked before sending --
    // a change the clinic cannot approve is better caught here than left in
    // the queue for an admin to refuse.
    for (const row of rows) {
      const verdict = validateProfileChanges(row.changes);
      if (!verdict.ok) {
        setError(verdict.error.replace(/^The new /, "Your new "));
        return;
      }
    }

    startTransition(async () => {
      const { data, error: insertError } = await supabase
        .from("profile_change_requests")
        .insert(rows)
        .select("id");

      if (insertError || !data) {
        setError("Could not submit your request. Please try again.");
        return;
      }

      const overlay: Record<string, FieldStatusMap[string] | null> = {};
      rows.forEach((row, i) => {
        const name = submittedNames[i];
        const id = data[i]?.id;
        if (id) {
          overlay[name] = { status: "pending", requestId: id, newValue: row.changes[name] };
        }
      });
      setOptimisticFieldStatus(overlay);

      // Only untouch the fields actually submitted -- not every touched field.
      // A blanket clear() here would also un-mark a *different* field the user
      // started editing while this request was in flight, letting the
      // post-submit router.refresh() silently overwrite that unsaved edit with
      // stale server data (the resync effect above only preserves values for
      // names still in touchedRef).
      for (const name of submittedNames) {
        touchedRef.current.delete(name);
      }
      setJustSubmitted(true);
      if (readFirst) setEditing(false);
      router.refresh();
    });
  }

  function handleWithdraw(requestId: string, fieldName: string) {
    setError(null);
    startTransition(async () => {
      setWithdrawingId(requestId);
      setOptimisticFieldStatus({ [fieldName]: null });
      const { error: deleteError } = await supabase
        .from("profile_change_requests")
        .delete()
        .eq("id", requestId);
      setWithdrawingId(null);
      if (deleteError) {
        setError("Could not withdraw the request. Please try again.");
        return;
      }
      router.refresh();
    });
  }

  function handleCancel() {
    touchedRef.current.clear();
    setValues(currentValues);
    setError(null);
    setEditing(false);
  }

  const shown = (f: FieldConfig, value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return f.type === "date" && text ? formatClinicDate(text) : text;
  };

  const withdrawButton = (requestId: string, name: string) => (
    <button
      type="button"
      onClick={() => handleWithdraw(requestId, name)}
      disabled={withdrawingId === requestId}
      className="inline-flex min-h-11 shrink-0 items-center rounded px-1 text-sm font-semibold text-red-700 underline underline-offset-2 disabled:opacity-60"
    >
      {withdrawingId === requestId ? "Taking it back…" : "Take it back"}
    </button>
  );

  const sentNote = justSubmitted && (
    <div role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-teal-800">
      Sent. The clinic will check it, and it shows here once they have.
    </div>
  );

  if (!editing) {
    return (
      <div className="space-y-3 text-sm">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</div>}
        {sentNote}
        <ProfileRows
          rows={fields.map((f) => {
            const status = optimisticFieldStatus[f.name];
            return {
              label: f.label,
              value: shown(f, currentValues[f.name]),
              note:
                status?.status === "pending" ? (
                  <span className="flex flex-wrap items-center justify-between gap-x-3 text-amber-900">
                    <span>
                      You asked to change this to <strong>{shown(f, status.newValue) || "nothing"}</strong>. The clinic is checking.
                    </span>
                    {withdrawButton(status.requestId, f.name)}
                  </span>
                ) : status?.status === "declined" && status.notes ? (
                  <span className="text-red-700">
                    <span className="font-semibold">Your last change wasn&apos;t accepted:</span> {status.notes}
                  </span>
                ) : null,
            };
          })}
        />
        {editableFields.length > 0 && (
          <button type="button" onClick={() => { setJustSubmitted(false); setEditing(true); }} className={PROFILE_SECONDARY}>
            Edit
          </button>
        )}
      </div>
    );
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-3 text-sm">
      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
          {error}
        </div>
      )}
      {sentNote}
      {fields.map((f) => {
        const status = optimisticFieldStatus[f.name];
        const isLocked = status?.status === "pending";
        return (
          <div key={f.name}>
            <label htmlFor={isLocked || f.type === "phone" ? undefined : `${baseId}-${f.name}`} className="flex items-center gap-2 font-semibold mb-1">
              {f.label}
              {isLocked && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[13px] font-semibold text-amber-800">
                  Clinic is checking
                </span>
              )}
            </label>

            {isLocked ? (
              <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                <span className="text-slate-700 font-semibold">
                  {status.newValue === null || status.newValue === undefined || status.newValue === ""
                    ? "-"
                    : shown(f, status.newValue)}
                </span>
                {withdrawButton(status.requestId, f.name)}
              </div>
            ) : f.type === "select" ? (
              <select
                id={`${baseId}-${f.name}`}
                value={values[f.name] ?? ""}
                onChange={(e) => setField(f.name, e.target.value)}
                className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="" disabled hidden>
                  Select {f.label}
                </option>
                {f.options?.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : f.type === "phone" ? (
              <PhoneNumberField
                value={values[f.name] ?? ""}
                onChange={(v) => setField(f.name, v)}
                label=""
              />
            ) : (
              <input
                id={`${baseId}-${f.name}`}
                type={f.type}
                value={values[f.name] ?? ""}
                min={f.min}
                max={f.max}
                onChange={(e) => setField(f.name, e.target.value)}
                className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300"
              />
            )}

            {status?.status === "declined" && status.notes && (
              <p className="text-red-600 mt-1">
                <span className="font-semibold">Your last change wasn&apos;t accepted:</span> {status.notes}
              </p>
            )}
          </div>
        );
      })}
      {editableFields.length > 0 && (
        <>
          <p className="text-sm text-slate-600">The clinic checks a change here before it shows.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={isPending} className={PROFILE_PRIMARY}>
              {isPending ? "Sending…" : "Send to the clinic"}
            </button>
            {readFirst && (
              <button type="button" onClick={handleCancel} disabled={isPending} className={PROFILE_SECONDARY}>
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </form>
  );
}
