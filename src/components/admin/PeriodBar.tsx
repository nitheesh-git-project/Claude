"use client";

import type { ReactNode } from "react";
import DateField from "@/components/system/DateField";
import { formatClinicDate } from "@/lib/formatDateTime";
import { PERIOD_CHOICES, PERIOD_LABEL, type PeriodKey } from "@/lib/moneyPeriod";
import type { PeriodControls } from "@/lib/usePeriod";

/**
 * Which dates a figures screen is showing: one row of plain choices, the date
 * boxes only when somebody wants their own, and any narrower filters folded
 * away. The same bar on every figures screen, sharing one choice (usePeriod).
 */
export default function PeriodBar({
  controls,
  choices = PERIOD_CHOICES,
  more,
  moreActive = false,
}: {
  controls: PeriodControls;
  choices?: PeriodKey[];
  /** Narrower filters, folded under "More filters". */
  more?: ReactNode;
  /** One of them is on, so the fold says so while it is shut. */
  moreActive?: boolean;
}) {
  const { period, pick, setFrom, setTo, own } = controls;
  const chip = (on: boolean) =>
    `min-h-11 rounded-xl border px-3.5 text-sm font-semibold transition ${
      on ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
    }`;
  return (
    <section aria-label="Dates shown" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="period-bar">
      <div role="group" aria-label="Choose the dates" className="flex flex-wrap gap-2">
        {choices.map((key) =>
          key === "custom" ? null : (
            <button key={key} type="button" aria-pressed={period.key === key} onClick={() => pick(key)} className={chip(period.key === key)}>
              {PERIOD_LABEL[key]}
            </button>
          )
        )}
        <button type="button" aria-pressed={period.key === "custom"} onClick={own} className={chip(period.key === "custom")}>
          Pick dates
        </button>
      </div>
      {period.key === "custom" ? (
        <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-slate-600">From</span>
            <DateField value={period.from} onChange={setFrom} ariaLabel="From date" className="w-40" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-slate-600">To</span>
            <DateField value={period.to} onChange={setTo} ariaLabel="To date" className="w-40" />
          </div>
        </div>
      ) : (
        <p className="mt-2.5 text-sm text-slate-500">
          {formatClinicDate(period.from)} to {formatClinicDate(period.to)}
        </p>
      )}
      {more && (
        <details className="group mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-teal-700 [&::-webkit-details-marker]:hidden">
            <i aria-hidden className="fa-solid fa-chevron-down text-[10px] transition group-open:rotate-180" />
            More filters
            {moreActive && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">On</span>}
          </summary>
          <div className="flex flex-wrap items-end gap-3 pt-2 text-sm">{more}</div>
        </details>
      )}
    </section>
  );
}

/** One labelled drop-down for the "More filters" fold. */
export function PeriodSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="font-semibold text-slate-600">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 max-w-60 rounded-xl border border-slate-300 bg-white px-3"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
