import type { ReactNode } from "react";

/**
 * One line that says what a thing is and where it stands now, opening to the
 * thing itself. For the parts of a screen a person needs once a month: they
 * stay findable, and stop standing between them and what they need today.
 */
export default function Fold({
  title,
  now,
  icon,
  id,
  defaultOpen = false,
  bare = false,
  children,
}: {
  title: string;
  /** Where it stands today, in a few words: "On, up to 12 hours before". */
  now?: ReactNode;
  icon?: string;
  /** Anchor for a link that opens this one. */
  id?: string;
  defaultOpen?: boolean;
  /** The content already draws its own cards, so it gets no padding. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} open={defaultOpen} data-testid="fold" className="group/fold scroll-mt-24 rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 transition hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
        {icon && <i aria-hidden className={`fa-solid ${icon} w-5 shrink-0 text-center text-teal-700`} />}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">{title}</span>
          {now !== undefined && now !== null && <span className="block text-sm text-slate-500">{now}</span>}
        </span>
        <i aria-hidden className="fa-solid fa-chevron-down shrink-0 text-xs text-slate-400 transition group-open/fold:rotate-180" />
      </summary>
      <div className={bare ? "border-t border-slate-100" : "border-t border-slate-100 px-4 py-5 sm:px-5"}>{children}</div>
    </details>
  );
}

/** A short heading over a few folds, on a screen with more than six. */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-base font-bold text-slate-900">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
