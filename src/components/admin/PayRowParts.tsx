import type { ReactNode } from "react";

/** The pieces a therapist's row and a hospital's row share on Money -> Who to
 *  pay, so the two read as one list. */
export function PayFigure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-24">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-display text-xl font-bold text-slate-900" : "font-semibold text-slate-700"}`}>
        {value}
      </dd>
    </div>
  );
}

export function PayRowDetails({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 hover:underline"
      >
        {open ? "Hide the details" : "See the details"}
        <i aria-hidden className={`fa-solid fa-chevron-down text-[10px] transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="mt-2 space-y-5 rounded-xl bg-slate-50 p-4">{children}</div>}
    </>
  );
}

/** "Hospital · 2 sessions done. Last paid ₹400 on 3 Jan 2027 (Cash)." */
export function payRowSummary(kind: "Therapist" | "Hospital", sessions: number, last: string | null) {
  return `${kind} · ${sessions} session${sessions === 1 ? "" : "s"} done. ${last ?? "Never paid yet."}`;
}
