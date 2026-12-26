import AdminScreenLink from "@/components/admin/AdminScreenLink";
import { adminScreenHref } from "@/lib/adminNav";
import { formatClinicTime } from "@/lib/formatDateTime";

export type TodaySession = {
  id: string;
  slotTime: string;
  patient: string;
  therapist: string | null;
  homeVisit: boolean;
  needsTherapist: boolean;
  /** Its time came with nobody on it. */
  missed: boolean;
  completed: boolean;
  durationMinutes: number;
  /** Opens this session in All sessions. */
  view?: string;
};

const SHOWN = 6;

/** Home's second card: today's sessions in clinic time, each opening itself. */
export default function AdminTodaySessions({ sessions, nowMs }: { sessions: TodaySession[]; nowMs: number }) {
  const ordered = [...sessions].sort((a, b) => a.slotTime.localeCompare(b.slotTime));

  return (
    <section
      aria-labelledby="home-today"
      data-testid="admin-today-sessions"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="home-today" className="font-display text-lg font-bold text-slate-900">
          Today&apos;s sessions
        </h2>
        <AdminScreenLink
          href={adminScreenHref("sessions", "schedule")}
          className="-my-2 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-teal-700 hover:underline"
        >
          Calendar
        </AdminScreenLink>
      </div>
      {ordered.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">No sessions are booked for today.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
          {ordered.slice(0, SHOWN).map((s) => {
            const started = new Date(s.slotTime).getTime() <= nowMs;
            const over = new Date(s.slotTime).getTime() + s.durationMinutes * 60_000 <= nowMs;
            const status = s.completed
              ? { text: "Done", cls: "bg-emerald-50 text-emerald-800" }
              : s.needsTherapist
                ? { text: "No therapist", cls: "bg-red-50 text-red-700" }
                : s.missed
                  ? { text: "Missed", cls: "bg-red-50 text-red-700" }
                : over
                  ? { text: "Not marked done", cls: "bg-amber-50 text-amber-800" }
                : started
                  ? { text: "On now", cls: "bg-teal-50 text-teal-800" }
                  : { text: "Upcoming", cls: "bg-slate-100 text-slate-700" };
            const row = (
              <>
                <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-slate-700">
                  {formatClinicTime(s.slotTime)}
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">{s.patient}</span>
                  <span className="block text-[13px] text-slate-600">
                    {s.homeVisit ? "Home visit" : "Video"}
                    {s.therapist ? ` · ${s.therapist}` : ""}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${status.cls}`}>
                  {status.text}
                </span>
              </>
            );
            return (
              <li key={s.id}>
                {s.view ? (
                  <AdminScreenLink
                    href={adminScreenHref("sessions", "all", s.view)}
                    className="flex min-h-14 items-center gap-3 px-3 py-2.5 transition hover:bg-slate-50 sm:px-4"
                  >
                    {row}
                  </AdminScreenLink>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 px-3 py-2.5 sm:px-4">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {ordered.length > SHOWN && (
        <p className="mt-2 text-sm text-slate-600">and {ordered.length - SHOWN} more in the calendar.</p>
      )}
    </section>
  );
}
