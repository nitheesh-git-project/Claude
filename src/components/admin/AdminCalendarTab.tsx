"use client";

import { sessionStatusStyle } from "@/lib/sessionStatusStyle";
import { useMemo, useState } from "react";
import SessionDetailDrawer, {
  type SessionDetailAppointment,
} from "@/components/admin/SessionDetailDrawer";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import JoinSessionButton from "@/components/JoinSessionButton";
import { formatSlotRange, istDateKey } from "@/lib/formatSlotRange";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import DateField from "@/components/system/DateField";
import { rowActivationProps } from "@/lib/rowActivation";
import type { ProgrammeTag } from "@/lib/programmeId";
import { awaitsPatientPayment, needsTherapist, type ProgrammePick } from "@/lib/sessionAssignQueue";
import TapToAssignChip from "@/components/admin/TapToAssignChip";

type Person = { id: string; full_name: string | null };
type Category = {
  id: string;
  title: string;
  price_paise: number;
  duration_minutes: number;
  active?: boolean;
};

function todayKey() {
  return istDateKey(new Date().toISOString());
}

export default function AdminCalendarTab({
  appointments,
  people,
  categories,
  therapists,
  homeVisits,
  canSeeMoney,
  canManageSessions,
  programmePicks = {},
  freeTherapists = {},
  programmeTags = {},
}: {
  appointments: SessionDetailAppointment[];
  people: Person[];
  categories: Category[];
  therapists: { id: string; full_name: string; active?: boolean }[];
  // Home-visit detail for the rows that have it, so a visit opened from the
  // calendar shows the same panel (address, travel fee, cash) it shows when
  // opened from All Sessions -- one session, one detail view, whichever
  // screen you arrived from.
  homeVisits: HomeVisitRow[];
  // Passed to SessionDetailDrawer, whose discretionary-refund form calls a
  // route guarded by requireAdminScope("money") -- a clinical admin can open
  // Sessions but not Money, so the form must not render for them.
  canSeeMoney: boolean;
  // Finance opens Sessions at `view`: they reconcile against what a session
  // was, and must not be able to cancel or reassign the sessions they are
  // reconciling. Every mutating control in the drawer already keys off this
  // flag, and requireAdminScope refuses them regardless -- this is the half
  // that stops them meeting a 403 with nothing explaining it.
  canManageSessions: boolean;
  // Unassigned programme sessions, keyed by appointment id: the programme's
  // therapist to pre-pick, and why they can't take it if the roster says so
  // (built on the server from rows the page already has -- see
  // programmeTherapistFor). The row's chip names them; the drawer offers
  // them as one tap.
  programmePicks?: Record<string, ProgrammePick>;
  /** Per unassigned session, who the roster says can take its time. */
  freeTherapists?: Record<string, string[]>;
  // The programme each session was drawn from (PED_PKG001-2/6), for the
  // drawer's "Part of" line.
  programmeTags?: Record<string, ProgrammeTag>;
}) {
  const peopleMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.full_name ?? "Unknown"])),
    [people]
  );
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const homeVisitMap = useMemo(() => new Map(homeVisits.map((v) => [v.id, v])), [homeVisits]);

  const initial = todayKey();
  const [year, monthStr] = initial.split("-");
  const [viewYear, setViewYear] = useState(Number(year));
  const [viewMonth, setViewMonth] = useState(Number(monthStr) - 1); // 0-indexed
  const [selectedDate, setSelectedDate] = useState(initial);
  // The id, not the row: a copy taken when the pop-up opened kept showing the
  // old price and history after Approve, Assign or Goodwill refreshed the
  // page, until the screen was reloaded. The row is looked up in the props,
  // which a refresh replaces.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedAppointment: SessionDetailAppointment | null =
    (selectedId ? appointments.find((a) => a.id === selectedId) : null) ?? null;
  const setSelectedAppointment = (a: SessionDetailAppointment | null) => setSelectedId(a ? a.id : null);

  // Cancelled sessions are excluded from the dot count - the dot means
  // "something's still actually happening this day", not "something was
  // once booked". They still show up in the day's session list below with
  // their cancelled badge, since that's still useful context once you've
  // drilled into a specific date.
  const countByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of appointments) {
      if (!a.slot_time || a.status === "cancelled") continue;
      const key = istDateKey(a.slot_time);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [appointments]);

  const sessionsForSelectedDate = useMemo(
    () =>
      appointments
        .filter((a) => a.slot_time && istDateKey(a.slot_time) === selectedDate)
        .sort((a, b) => new Date(a.slot_time!).getTime() - new Date(b.slot_time!).getTime()),
    [appointments, selectedDate]
  );

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  // Pinned to Asia/Kolkata (matching istDateKey, which selectedDate is
  // keyed by) rather than left to the runtime's local timezone -- without
  // an explicit zone, these can render a different calendar date on the
  // server (SSR) vs the admin's browser (hydration).
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const selectedDateLabel = new Date(`${selectedDate}T00:00:00+05:30`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  function goToMonth(offset: number) {
    const d = new Date(viewYear, viewMonth + offset, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }

  function dateKeyFor(day: number) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${viewYear}-${pad(viewMonth + 1)}-${pad(day)}`;
  }

  function handleDatePickerChange(value: string) {
    if (!value) return;
    setSelectedDate(value);
    const [y, m] = value.split("-");
    setViewYear(Number(y));
    setViewMonth(Number(m) - 1);
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <div className="flex items-center justify-between mb-1 flex-wrap gap-3">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-800">Calendar</h2>
          <p className="text-xs text-slate-500 mt-1">
            Select a date to see every session booked that day.
          </p>
        </div>
        <DateField
          value={selectedDate}
          onChange={handleDatePickerChange}
          ariaLabel="Jump to date"
          clearable={false}
          className="w-44"
        />
      </div>

      <div className="flex items-center justify-between mt-4 mb-3">
        <button
          onClick={() => goToMonth(-1)}
          aria-label="Previous month"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <i aria-hidden="true" className="fa-solid fa-chevron-left"></i>
        </button>
        <p className="font-bold text-slate-800 text-sm">{monthLabel}</p>
        <button
          onClick={() => goToMonth(1)}
          aria-label="Next month"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <i aria-hidden="true" className="fa-solid fa-chevron-right"></i>
        </button>
      </div>

      <div aria-hidden="true" className="mb-1 grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-slate-600 sm:gap-2">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {/* The month starts under its own weekday, Monday first. */}
        {Array.from({ length: (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7 }, (_, i) => (
          <span key={`before-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
          const key = dateKeyFor(day);
          const count = countByDate.get(key) ?? 0;
          const isSelected = key === selectedDate;
          const isToday = key === todayKey();
          return (
            <button
              key={day}
              onClick={() => setSelectedDate(key)}
              aria-pressed={isSelected}
              className={`relative min-h-11 rounded-lg border text-sm font-semibold transition ${
                isSelected
                  ? "bg-teal-700 text-white border-teal-700"
                  : isToday
                  ? "border-teal-400 text-slate-800"
                  : "border-slate-200 text-slate-700 hover:border-teal-300"
              }`}
            >
              {day}
              {count > 0 && (
                <span
                  className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                    isSelected ? "bg-white" : "bg-teal-500"
                  }`}
                ></span>
              )}
            </button>
          );
        })}
      </div>

      <p className="text-sm font-semibold text-slate-700 mt-6">
        Showing sessions for {selectedDateLabel}
        {(viewYear !== Number(selectedDate.split("-")[0]) ||
          viewMonth !== Number(selectedDate.split("-")[1]) - 1) && (
          <span className="text-slate-500 font-normal"> (not in the month shown above)</span>
        )}
      </p>

      {/* A phone gets a card a session: the seven-column table hid the time and
          who it was with behind a sideways scroll. */}
      <ul className="mt-3 space-y-2 md:hidden" data-testid="calendar-day-cards">
        {sessionsForSelectedDate.length === 0 && (
          <li className="py-6 text-center text-sm text-slate-600">No sessions booked for this date.</li>
        )}
        {sessionsForSelectedDate.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => setSelectedAppointment(a)}
              className="flex w-full flex-col gap-1 rounded-xl border border-slate-200 p-3 text-left transition hover:border-teal-400"
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {formatSlotRange(a.slot_time, a.duration_minutes ?? BASE_DURATION_MINUTES)}
                </span>
                <span className={`rounded-full px-2 py-1 text-xs font-semibold capitalize ${sessionStatusStyle(a.status)}`}>
                  {a.status}
                </span>
              </span>
              <span className="text-base text-slate-900">{peopleMap.get(a.patient_id) ?? "Unknown"}</span>
              <span className="text-sm text-slate-600">
                {a.therapist_id ? `With ${peopleMap.get(a.therapist_id) ?? "Unknown"}` : "No therapist yet"}
                {a.category_id && categoryMap.get(a.category_id)?.title ? ` · ${categoryMap.get(a.category_id)?.title}` : ""}
              </span>
              {needsTherapist(a, homeVisitMap.has(a.id)) && <TapToAssignChip pick={programmePicks[a.id]} />}
              {awaitsPatientPayment(a, homeVisitMap.has(a.id)) && (
                <span className="text-xs font-semibold text-slate-600">Awaiting payment</span>
              )}
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-2 hidden overflow-x-auto md:block">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3 font-semibold">Session ID</th>
              <th className="py-2 pr-3 font-semibold">Therapist</th>
              <th className="py-2 pr-3 font-semibold">Time</th>
              <th className="py-2 pr-3 font-semibold">Patient</th>
              <th className="py-2 pr-3 font-semibold">Treatment</th>
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 pr-3 font-semibold">Join</th>
            </tr>
          </thead>
          <tbody>
            {sessionsForSelectedDate.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-500">
                  No sessions booked for this date.
                </td>
              </tr>
            ) : (
              sessionsForSelectedDate.map((a) => (
                <tr
                  key={a.id}
                  {...rowActivationProps(() => setSelectedAppointment(a))}
                  className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition focus:outline-none focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-600"
                >
                  <td className="py-2 pr-3 text-slate-500 font-mono">{a.session_code ?? "-"}</td>
                  <td className="py-2 pr-3 font-bold text-slate-900">
                    {a.therapist_id ? peopleMap.get(a.therapist_id) ?? "Unknown" : "Unassigned"}
                    {needsTherapist(a, homeVisitMap.has(a.id)) && (
                      // Same affordance as the All Sessions row: the click
                      // that opens the drawer is also the click that leads
                      // to the assignment, so say so rather than leaving
                      // "Unassigned" as a bare statement of fact.
                      <TapToAssignChip pick={programmePicks[a.id]} />
                    )}
                    {awaitsPatientPayment(a, homeVisitMap.has(a.id)) && (
                      // Not work yet: it assigns itself once paid.
                      <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        Awaiting payment
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">
                    {formatSlotRange(
                      a.slot_time,
                      a.duration_minutes ?? BASE_DURATION_MINUTES
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-600">
                    {peopleMap.get(a.patient_id) ?? "Unknown"}
                  </td>
                  <td className="py-2 pr-3 text-slate-500">
                    {a.category_id ? categoryMap.get(a.category_id)?.title ?? "-" : "-"}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`capitalize font-semibold px-2 py-1 rounded-full ${
                        sessionStatusStyle(a.status)
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                    <JoinSessionButton
                      meetLink={a.meet_link}
                      slotTime={a.slot_time}
                      status={a.status}
                      durationMinutes={a.duration_minutes}
                      alwaysActive
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedAppointment && (
        <SessionDetailDrawer
          canSeeMoney={canSeeMoney}
          canManageSessions={canManageSessions}
          appointment={selectedAppointment}
          peopleMap={peopleMap}
          categoryMap={categoryMap}
          therapists={therapists}
          categories={categories}
          homeVisit={homeVisitMap.get(selectedAppointment.id) ?? null}
          programmePick={programmePicks[selectedAppointment.id] ?? null}
          freeTherapistIds={freeTherapists[selectedAppointment.id] ?? null}
          programmeTag={programmeTags[selectedAppointment.id] ?? null}
          onClose={() => setSelectedAppointment(null)}
        />
      )}
    </div>
  );
}
