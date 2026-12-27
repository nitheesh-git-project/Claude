"use client";

import { useId, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { createClient } from "@/lib/supabase/client";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";
import { forgetDraft } from "@/lib/textDrafts";
import ProfileRows from "@/components/profile/ProfileRows";
import { PROFILE_PRIMARY, PROFILE_SECONDARY } from "@/components/profile/profileButtons";

type FieldConfig = {
  name: string;
  label: string;
  type: "text" | "phone" | "textarea" | "select";
  options?: string[];
};

export default function InstantProfileFields({
  userId,
  fields,
  currentValues,
}: {
  userId: string;
  fields: FieldConfig[];
  currentValues: Record<string, string>;
}) {
  // Prop-derived base: reverts to the real props on failure (no refresh
  // happens), matches the new props on success once router.refresh() lands.
  const [optimisticValues, setOptimisticValues] = useOptimistic(currentValues);
  const [editing, setEditing] = useState(false);
  const baseId = useId();
  const [values, setValues] = useState<Record<string, string>>(currentValues);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const supabase = createClient();

  const isDirty = fields.some(
    (f) => (values[f.name] ?? "").trim() !== (currentValues[f.name] ?? "").trim()
  );

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isDirty) {
      setEditing(false);
      return;
    }
    setError(null);

    for (const f of fields) {
      const v = (values[f.name] ?? "").trim();
      if (f.type === "phone" && v && !isValidStoredPhone(v)) {
        setError(`Please enter a valid ${f.label.toLowerCase()}, or leave it blank.`);
        return;
      }
    }

    const updates: Record<string, string | null> = {};
    const newValues: Record<string, string> = {};
    for (const f of fields) {
      const trimmed = (values[f.name] ?? "").trim();
      updates[f.name] = trimmed || null;
      newValues[f.name] = trimmed;
    }

    startTransition(async () => {
      setOptimisticValues(newValues);
      const { error: updateError } = await supabase
        .from("profiles")
        .update(updates)
        .eq("id", userId);
      if (!updateError) {
        setEditing(false);
      fields.forEach((f) => forgetDraft(`profile:${userId}:${f.name}`));
        router.refresh();
      } else {
        setError("Could not save. Please try again.");
      }
    });
  }

  function handleCancel() {
    setValues(optimisticValues);
    setError(null);
    setEditing(false);
  }

  if (!editing) {
    return (
      <div className="space-y-3">
        <ProfileRows rows={fields.map((f) => ({ label: f.label, value: optimisticValues[f.name] }))} />
        <button type="button" onClick={() => setEditing(true)} className={PROFILE_SECONDARY}>
          Edit
        </button>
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
      {fields.map((f) => (
        <div key={f.name}>
          <label htmlFor={f.type === "phone" ? undefined : `${baseId}-${f.name}`} className="block font-semibold mb-1">
            {f.label}
          </label>
          {f.type === "textarea" ? (
            <textarea id={`${baseId}-${f.name}`} data-draft={`profile:${userId}:${f.name}`}
              rows={3}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300"
            />
          ) : f.type === "select" ? (
            <select
              id={`${baseId}-${f.name}`}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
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
              onChange={(v) => setValues((vals) => ({ ...vals, [f.name]: v }))}
              label=""
            />
          ) : (
            <input
              id={`${baseId}-${f.name}`}
              type={f.type}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300"
            />
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={isPending} className={PROFILE_PRIMARY}>
          {isPending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={handleCancel} disabled={isPending} className={PROFILE_SECONDARY}>
          Cancel
        </button>
      </div>
    </form>
  );
}
