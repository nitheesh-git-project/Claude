"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { useSaveSetting } from "@/lib/useSaveSetting";

// The most cash one therapist may hold before it is flagged for remittance
// (cashHeldLimit.ts). Entered in rupees, stored in paise. Blank is the default
// and the undo -- no limit -- and zero is refused rather than read as "flag
// everyone", exactly as the pay-later ceiling beside it in the app does.

const MAX_LIMIT_INR = 1_000_000;

export default function CashLimitSetting({ limitPaise }: { limitPaise: number | null }) {
  const fieldId = useId();
  const router = useRouter();
  const saveSetting = useSaveSetting();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [value, setValue] = useState(limitPaise === null ? "" : String(Math.round(limitPaise / 100)));

  const trimmed = value.trim();
  const clearing = trimmed === "";
  const parsed = Number(trimmed);
  const usable = clearing || (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_LIMIT_INR);

  function handleSave() {
    setError(null);
    setSaved(false);
    if (!usable) {
      setError(`Enter a whole number of rupees between 1 and ${MAX_LIMIT_INR.toLocaleString("en-IN")}, or leave it blank for no limit.`);
      return;
    }
    startTransition(async () => {
      try {
        await saveSetting("therapist_cash_limit_paise", clearing ? null : parsed * 100);
        setSaved(true);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <label htmlFor={fieldId} className="block text-xs font-semibold text-slate-800">
          Most cash one therapist may hold
        </label>
        <p className="mt-0.5 text-[11px] text-slate-500">
          A therapist holding this much or more of the clinic&apos;s cash is flagged on the Cash Ledger and prompted on their
          own dashboard to hand it over. Leave blank for no limit.
        </p>
        {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
        {saved && !error && <p className="mt-1 text-[11px] text-teal-700">Saved.</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-slate-500">₹</span>
        <input
          id={fieldId}
          type="number"
          min={1}
          max={MAX_LIMIT_INR}
          step={1}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          placeholder="No limit"
          className="w-28 rounded-lg border border-slate-300 p-2 text-xs"
        />
        <button
          onClick={handleSave}
          disabled={isPending}
          className="rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}
