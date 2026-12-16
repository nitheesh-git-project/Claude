"use client";

import { motion } from "motion/react";
import type { ConditionFilterKey, ConditionFilterOption } from "@/lib/conditionFilter";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";

/**
 * The chip row over a long condition grid (/conditions, /home-visit): one
 * toggle per group the list actually has (conditionFilterOptions), a count
 * on each, and a polite line saying how many are showing. A row with nothing
 * to choose between is not drawn by the caller (empty options).
 */
export default function ConditionFilterChips({
  options,
  value,
  onChange,
  shown,
  idPrefix,
}: {
  options: ConditionFilterOption[];
  value: ConditionFilterKey;
  onChange: (next: ConditionFilterKey) => void;
  /** How many cards the current chip leaves on screen. */
  shown: number;
  /** Keeps two rows on one page (or a layoutId) from colliding. */
  idPrefix: string;
}) {
  const reduce = useHydrationSafeReducedMotion();
  return (
    <div className="mb-8 flex flex-col items-center gap-3">
      <div role="group" aria-label="Filter by what you need help with" className="flex flex-wrap justify-center gap-2">
        {options.map((option) => {
          const on = option.key === value;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(option.key)}
              className={`relative inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 active:scale-95 ${
                on ? "border-teal-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-teal-400 hover:text-slate-900"
              }`}
              data-testid={`${idPrefix}-filter-${option.key}`}
            >
              {on && (
                <motion.span
                  layoutId={reduce ? undefined : `${idPrefix}-filter-pill`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-teal-700"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative">{option.label}</span>
              <span
                className={`relative rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white text-teal-800" : "bg-slate-100 text-slate-600"}`}
              >
                {option.count}
              </span>
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="text-xs text-slate-600">
        {value === "all" ? `All ${shown} shown` : `${shown} shown`}
      </p>
    </div>
  );
}
