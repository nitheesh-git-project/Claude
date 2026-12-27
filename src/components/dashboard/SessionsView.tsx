"use client";

import { useMemo, useState, type ReactNode } from "react";
import SessionFilterList, { type FilterableSession } from "@/components/dashboard/SessionFilterList";
import SessionCalendarTab from "@/components/dashboard/SessionCalendarTab";

/**
 * Sessions as a list or as a month grid, over the same rows.
 *
 * Calendar used to be its own sidebar entry, which made "when is my next
 * session?" a question with two answers in two places - the same mistake
 * the two-delivery-mode split made before SessionFilterList merged it.
 * A calendar is a *view* of your sessions, not a different set of them, so
 * it lives here as a view switch instead.
 *
 * Cards are rendered by the server and passed in by id, so both views show
 * the identical card for a given session.
 */
export default function SessionsView({
  sessions,
  cardsById,
  emptyTitle,
  emptyBody,
  nowMs,
  showMotivation,
  openOnPast,
  open = false,
  writeUpIds,
  startOnWriteUp,
  onlyId,
  actions,
}: {
  sessions: FilterableSession[];
  cardsById: Record<string, ReactNode>;
  emptyTitle: string;
  emptyBody: string;
  nowMs: number;
  showMotivation?: boolean;
  /** See SessionFilterList. */
  openOnPast?: boolean;
  /** Straight on the page rather than inside a card (the patient's Sessions):
   *  the calendar then brings its own card, and an empty Cancelled tab is
   *  left out. */
  open?: boolean;
  /** See SessionFilterList. */
  writeUpIds?: string[];
  startOnWriteUp?: boolean;
  onlyId?: string | null;
  /** Beside the List / Calendar switch. */
  actions?: ReactNode;
}) {
  const [view, setView] = useState<"list" | "calendar">("list");

  // The calendar's shape uses the DB column names; the filter list's uses
  // camelCase. One prop in, mapped here, so a caller never passes the same
  // sessions twice in two shapes and risks them disagreeing.
  const calendarSessions = useMemo(
    () =>
      sessions.map((s) => ({
        id: s.id,
        slot_time: s.slotTime,
        status: s.status,
        no_show: s.noShow,
      })),
    [sessions]
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className={`inline-flex rounded-xl p-1 ${open ? "bg-slate-200/70" : "bg-slate-100"}`}>
        {(
          [
            ["list", "List", "fa-list"],
            ["calendar", "Calendar", "fa-calendar"],
          ] as const
        ).map(([key, label, icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`min-h-11 rounded-lg px-3 text-xs font-semibold transition lg:min-h-9 ${
              view === key ? "bg-white text-slate-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <i className={`fa-solid ${icon} mr-1.5`}></i>
            {label}
          </button>
        ))}
      </div>
      {actions}
      </div>

      {view === "list" ? (
        <SessionFilterList
          sessions={sessions}
          cardsById={cardsById}
          nowMs={nowMs}
          emptyTitle={emptyTitle}
          emptyBody={emptyBody}
          openOnPast={openOnPast}
          open={open}
          writeUpIds={writeUpIds}
          startOnWriteUp={startOnWriteUp}
          onlyId={onlyId}
        />
      ) : (
        <div className={open ? "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" : undefined}>
          <SessionCalendarTab
            sessions={calendarSessions}
            cardsById={cardsById}
            showMotivation={showMotivation}
            nowMs={nowMs}
          />
        </div>
      )}
    </div>
  );
}
