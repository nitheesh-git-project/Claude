"use client";

import { useState, type ReactNode } from "react";

/**
 * One row of a People -> Hospitals list: a line that says who and what it is
 * waiting for, and everything else a tap away. Three lists on that screen use
 * it, so they read alike.
 *
 * What is inside is drawn when the row is first opened, not before: a
 * referral's form asks the server for a therapist's free hours as it appears,
 * and a list of ten would ask ten times for forms nobody looked at. Once
 * drawn it stays, so closing a row loses nothing half-typed.
 */
export default function FoldRow({
  summary,
  children,
  testId,
}: {
  summary: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  const [drawn, setDrawn] = useState(false);
  return (
    <details
      data-testid={testId}
      data-opens-on-focus
      onToggle={(e) => {
        if (e.currentTarget.open) setDrawn(true);
      }}
      className="group/fold rounded-xl border border-slate-200 bg-white"
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 transition hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
        {summary}
        <i
          aria-hidden
          className="fa-solid fa-chevron-down shrink-0 text-xs text-slate-400 transition group-open/fold:rotate-180"
        />
      </summary>
      {drawn && <div className="space-y-5 border-t border-slate-100 px-4 py-4 text-sm">{children}</div>}
    </details>
  );
}
