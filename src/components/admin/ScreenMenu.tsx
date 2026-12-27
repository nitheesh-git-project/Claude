import type { AdminSubDef } from "@/lib/adminNav";

/**
 * The screens of a tab that holds many rarely opened ones (AdminTabDef.menu),
 * as a plain list under short headings: a name, what it is for, and whether it
 * needs somebody. Ten chips in a row said none of that.
 */
export default function ScreenMenu({
  subs,
  waiting,
  onOpen,
}: {
  /** Already narrowed to what this admin may open. */
  subs: AdminSubDef[];
  waiting: (subKey: string) => number;
  onOpen: (subKey: string) => void;
}) {
  const groups = [...new Set(subs.map((s) => s.group ?? ""))];
  return (
    <div className="space-y-6" data-testid="screen-menu">
      {groups.map((group) => (
        <section key={group}>
          {group && <h2 className="mb-2.5 text-base font-bold text-slate-900">{group}</h2>}
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
            {subs
              .filter((s) => (s.group ?? "") === group)
              .map((s) => {
                const n = waiting(s.key);
                return (
                  <li key={s.key}>
                    <button
                      type="button"
                      onClick={() => onOpen(s.key)}
                      className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-slate-900">{s.label}</span>
                        {s.blurb && <span className="block text-sm text-slate-500">{s.blurb}</span>}
                      </span>
                      {n > 0 && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-sm font-semibold text-amber-900">
                          {n} need{n === 1 ? "s" : ""} you
                        </span>
                      )}
                      <i aria-hidden className="fa-solid fa-chevron-right shrink-0 text-xs text-slate-400" />
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
