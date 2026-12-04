"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";

// How many days a Health Profile review may wait before it is marked overdue
// and the clinic is reminded once. The same number drives the red "waiting"
// text in the review queue, the count on admin Home and the reminder email.
export default function ReviewWaitSetting({ days }: { days: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(days));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function save() {
    const n = Number(value);
    if (!/^\d{1,2}$/.test(value.trim()) || !Number.isInteger(n) || n < 1 || n > 30) {
      setSaved(false);
      setError("Enter a whole number of days between 1 and 30.");
      return;
    }
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await fetch("/api/admin/update-setting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "health_profile_review_wait_days", value: n }),
      });
      if (res.ok) {
        setSaved(true);
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <h3 className="text-sm font-bold text-slate-700">How long a Health Profile review may wait</h3>
      <p className="mt-0.5 text-xs text-slate-500">
        A patient change or a therapist&apos;s access request that waits longer than this turns red in
        Today, counts as overdue on Home, and the clinic&apos;s contact address gets one reminder email
        for everything that crossed the limit.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor="review-wait-days" className="text-sm font-semibold text-slate-700">
          Days
        </label>
        <input
          id="review-wait-days"
          inputMode="numeric"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          className="w-20 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-full bg-teal-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {pending ? "Saving..." : "Save"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
          {error}
        </p>
      )}
      {saved && !error && <p className="mt-2 text-xs font-semibold text-emerald-600">Saved.</p>}
    </div>
  );
}
