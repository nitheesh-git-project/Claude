"use client";

import { useState } from "react";
import AdminScreenLink from "@/components/admin/AdminScreenLink";
import { adminScreenHref, type InboxItem } from "@/lib/adminNav";

/** Rows shown before "Show more": a morning's worth. */
const SHOWN = 7;

/**
 * Home's one list of jobs (buildTodo). Every row is a link to the screen
 * already filtered to what it counted, the few to do first in red. It is the
 * only list of what needs the reader: the headline and the badges are its sum.
 */
export default function AdminTodoList({ items }: { items: InboxItem[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);

  return (
    <section
      aria-labelledby="home-todo"
      data-testid="admin-todo"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 id="home-todo" className="font-display text-lg font-bold text-slate-900">
        To do
      </h2>
      {items.length === 0 ? (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-3 text-sm font-semibold text-emerald-800">
          Nothing is waiting on you.
        </p>
      ) : (
        <>
          <TodoRows items={shown} />
          {items.length > SHOWN && (
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              aria-expanded={all}
              className="mt-2 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-teal-700 transition hover:bg-teal-50"
            >
              {all ? "Show fewer" : `Show ${items.length - SHOWN} more`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function TodoRows({ items }: { items: InboxItem[] }) {
  return (
    <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
      {items.map((job) => (
        <li key={`${job.section}:${job.tab}:${job.label}`} data-todo-urgent={job.urgent ? "" : undefined}>
          <AdminScreenLink
            href={adminScreenHref(job.section, job.tab, job.view)}
            className="flex min-h-14 items-center gap-3 bg-white px-3 py-3 transition hover:bg-slate-50 sm:px-4"
          >
            <span
              className={`flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg px-2 text-sm font-bold tabular-nums ${
                job.urgent ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"
              }`}
            >
              {job.count}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[15px] font-semibold text-slate-900 [overflow-wrap:anywhere]">{job.label}</span>
                {job.urgent && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">
                    Do first
                  </span>
                )}
              </span>
              {job.hint && <span className="mt-0.5 block text-[13px] leading-snug text-slate-600">{job.hint}</span>}
            </span>
            <i aria-hidden className="fa-solid fa-chevron-right text-xs text-slate-400" />
          </AdminScreenLink>
        </li>
      ))}
    </ul>
  );
}

/** On Approvals: what else waits for a yes, each opening where it is answered. */
export function ApprovalsElsewhere({ items }: { items: InboxItem[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="approvals-elsewhere"
      data-testid="approvals-elsewhere"
      className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 id="approvals-elsewhere" className="font-display text-lg font-bold text-slate-900">
        Also waiting for your yes
      </h2>
      <TodoRows items={items} />
    </section>
  );
}
