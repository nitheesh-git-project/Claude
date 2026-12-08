"use client";

import { useId, useState } from "react";
import { CHECK_MINUTES_AMBER, CHOSEN_TESTS_MAX, chosenMinutes, optionGroups, type CheckChoices, type CheckOption } from "@/lib/checkPlan";

/**
 * Today's tests, before Start ("Check, find, treat"): what is ticked, as one
 * line with the minutes, and Change to tick or untick. The ticked-for-you
 * tests are the protocol's own and the area's recommended ones; a test the
 * intake makes unsafe is never ticked and says why. The order is the list's
 * order, so the check runs top to bottom as it reads.
 */
export default function TodaysTests({
  choices,
  chosen,
  onChange,
}: {
  choices: CheckChoices;
  chosen: readonly string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const picked = new Set(chosen);
  const minutes = chosenMinutes(choices.options, chosen);
  const long = minutes > CHECK_MINUTES_AMBER;
  const full = chosen.length >= CHOSEN_TESTS_MAX;
  const byId = new Map(choices.options.map((o) => [o.id, o]));
  const names = chosen.map((id) => byId.get(id)?.title).filter((t): t is string => !!t);
  const isSuggested = chosen.length === choices.recommended.length && choices.recommended.every((id) => picked.has(id));

  // In the list's order, so ticking a test never reshuffles the check.
  function toggle(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else if (!full) next.add(id);
    onChange(choices.options.map((o) => o.id).filter((x) => next.has(x)));
  }

  const groups = optionGroups(choices.options);

  return (
    <section aria-labelledby={headingId} data-testid="todays-tests" className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-[15px] font-bold text-slate-900">
          Today{"'"}s tests
        </h2>
        <p data-testid="todays-tests-minutes" className={`text-sm font-semibold ${long ? "text-amber-800" : "text-slate-700"}`}>
          {chosen.length} {chosen.length === 1 ? "test" : "tests"} · about {minutes} min
        </p>
      </div>
      <p data-testid="todays-tests-line" className="mt-1 text-[15px] leading-snug text-slate-800">
        {names.length > 0 ? names.join(" · ") : "No tests: safety, the summary and home exercises only."}
      </p>
      {long && (
        <p className="mt-1.5 text-sm text-amber-900">Over {CHECK_MINUTES_AMBER} minutes. A long check tires people; keep the ones that answer today{"'"}s question.</p>
      )}
      <div className="mt-2 flex flex-wrap gap-x-4">
        <button
          type="button"
          data-testid="change-tests"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="min-h-[44px] rounded-lg px-1 text-[15px] font-semibold text-teal-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          {open ? "Done" : "Change tests"}
        </button>
        {open && !isSuggested && (
          <button
            type="button"
            data-testid="reset-tests"
            onClick={() => onChange([...choices.recommended])}
            className="min-h-[44px] rounded-lg px-1 text-[15px] font-semibold text-slate-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            Back to the suggested tests
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          {full && <p className="text-sm text-slate-700">That is the most one check can hold ({CHOSEN_TESTS_MAX}). Untick one to add another.</p>}
          {groups.map((g) => {
            const ticked = g.options.filter((o) => picked.has(o.id)).length;
            return (
              <details
                key={g.menu ?? "own"}
                open={g.menu === null || ticked > 0}
                className="rounded-lg border border-slate-200 bg-white"
                data-testid={`tests-group-${g.menu ?? "own"}`}
              >
                <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3 text-[15px] font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
                  <span>{g.label}</span>
                  <span className="text-sm font-normal text-slate-600">
                    {ticked} of {g.options.length}
                  </span>
                </summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {g.options.map((o) => (
                    <TestRow key={o.id} option={o} checked={picked.has(o.id)} disabled={full && !picked.has(o.id)} onToggle={() => toggle(o.id)} />
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TestRow({ option, checked, disabled, onToggle }: { option: CheckOption; checked: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <li>
      <label className={`flex min-h-[52px] items-start gap-3 px-3 py-2.5 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
          data-testid={`test-${option.id}`}
          className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold text-slate-900">{option.title}</span>
            <span className="shrink-0 text-sm text-slate-600">{option.minutes} min</span>
          </span>
          {option.finds && <span className="block text-sm leading-snug text-slate-700">Finds {option.finds}</span>}
          {option.needsHelper && <span className="block text-sm text-slate-600">Needs another adult beside them</span>}
          {option.caution && (
            <span className="mt-0.5 block text-sm font-semibold text-amber-900" data-testid={`caution-${option.id}`}>
              {option.caution}
            </span>
          )}
        </span>
      </label>
    </li>
  );
}
