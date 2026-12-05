"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { createClient } from "@/lib/supabase/client";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";
import { forgetDraft } from "@/lib/textDrafts";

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

  return (
    <form onSubmit={handleSubmit} className="space-y-3 text-xs">
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
          {error}
        </div>
      )}
      {fields.map((f) => (
        <div key={f.name}>
          <label className="block font-semibold mb-1">{f.label}</label>
          {!editing ? (
            <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
              {optimisticValues[f.name] || "Not set"}
            </p>
          ) : f.type === "textarea" ? (
            <textarea data-draft={`profile:${userId}:${f.name}`}
              rows={3}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          ) : f.type === "select" ? (
            <select
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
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
              type={f.type}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          )}
        </div>
      ))}
      {!editing ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold px-4 py-2.5 rounded-xl transition"
        >
          Edit
        </button>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold px-4 py-2.5 rounded-xl transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold px-4 py-2.5 rounded-xl transition"
          >
            {isPending ? "Saving..." : "Save"}
          </button>
        </div>
      )}
    </form>
  );
}
