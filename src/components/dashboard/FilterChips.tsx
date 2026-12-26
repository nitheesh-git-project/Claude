"use client";

// A row of "show me only this" chips above a list. One component so every
// list's filter looks and behaves the same, whichever dashboard it is on --
// the same reason ListPager exists underneath them.
//
// Counts are part of the label rather than a separate badge: "Needs you 3"
// answers "is it worth switching to this?" before the switch, which is the
// whole point of showing a filter you have not selected.
export type FilterChoice<T extends string> = {
  key: T;
  label: string;
  count?: number;
};

export default function FilterChips<T extends string>({
  value,
  onChange,
  choices,
  label,
  className = "",
  menuOnPhone = false,
}: {
  value: T;
  onChange: (next: T) => void;
  choices: FilterChoice<T>[];
  /** Screen-reader name for the group, e.g. "Filter referrals". */
  label: string;
  className?: string;
  /** One drop-down on a phone, for a list with more choices than fit on a
   *  line: seven chips filled four rows before the first result. */
  menuOnPhone?: boolean;
}) {
  const chips = (
    <div
      role="group"
      aria-label={label}
      className={`mb-4 ${menuOnPhone ? "hidden sm:inline-flex" : "inline-flex"} flex-wrap gap-1 rounded-xl bg-slate-100 p-1 ${className}`}
    >
      {choices.map((choice) => (
        <button
          key={choice.key}
          type="button"
          onClick={() => onChange(choice.key)}
          aria-pressed={value === choice.key}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition [.dash-readable_&]:min-h-11 ${
            value === choice.key
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          {choice.label}
          {choice.count !== undefined && (
            <span className="ml-1.5 text-slate-600">
              {choice.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
  if (!menuOnPhone) return chips;
  return (
    <>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={`mb-4 min-h-11 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-base font-semibold text-slate-800 sm:hidden ${className}`}
      >
        {choices.map((choice) => (
          <option key={choice.key} value={choice.key}>
            {choice.count === undefined ? choice.label : `${choice.label} (${choice.count})`}
          </option>
        ))}
      </select>
      {chips}
    </>
  );
}
