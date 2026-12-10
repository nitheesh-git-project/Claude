import { TIME_OF_DAY_LABELS, WEEKDAY_LABELS, type StatsSessions } from "@/lib/statsPeopleSessions";
import { Card, Eyebrow, RowBars, SplitBar, countText, plural } from "./StatsParts";

// Sessions: what became of every booking, how people were seen, and when and
// what for. Counts by slot date, the same dates the Money tab uses.
export default function StatsSessionsTab({ x, rangeNoun }: { x: StatsSessions; rangeNoun: string }) {
  const done = x.online + x.homeVisit;
  const busiest = Math.max(0, ...x.byWeekday);
  return (
    <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card label="Every booking" className="lg:col-span-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow icon="fa-calendar-check">{`Every booking · last ${rangeNoun}`}</Eyebrow>
            <p className="mt-3 text-5xl font-semibold tracking-tight text-slate-900" data-testid="stats-sessions-total">
              {countText(x.total)}
            </p>
            <p className="mt-1 text-sm text-slate-600">bookings dated in these days, and what became of them</p>
          </div>
        </div>
        <div className="mt-6">
          <SplitBar
            summaryLabel="Bookings by what became of them"
            format={countText}
            legendColumns={4}
            parts={[
              { key: "done", label: "Done", value: x.states.done, swatch: "bg-teal-600" },
              { key: "booked", label: "Booked, not done yet", value: x.states.booked, swatch: "bg-indigo-600", lightText: true },
              { key: "unpaid", label: "Waiting on payment", value: x.states.unpaid, swatch: "bg-amber-500" },
              { key: "cancelled", label: "Cancelled", value: x.states.cancelled, swatch: "bg-slate-300" },
            ]}
          />
        </div>
      </Card>

      <Card label="Online or at home">
        <Eyebrow icon="fa-house-laptop">Online or at home</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">{`Sessions done in the last ${rangeNoun}.`}</p>
        <div className="mt-5">
          {done > 0 ? (
            <SplitBar
              summaryLabel="Sessions done by how they happened"
              format={countText}
              parts={[
                { key: "online", label: "Video call", value: x.online, swatch: "bg-teal-600" },
                { key: "home", label: "Home visit", value: x.homeVisit, swatch: "bg-indigo-600", lightText: true },
              ]}
            />
          ) : (
            <p className="text-sm text-slate-500">No sessions done in these dates yet.</p>
          )}
        </div>
      </Card>

      <Card label="Busiest days" className="lg:col-span-2">
        <Eyebrow icon="fa-calendar-week">Busiest days</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">{`Sessions done on each day of the week, last ${rangeNoun}.`}</p>
        <ul aria-label="Sessions done by day of the week" className="mt-5 grid h-44 grid-cols-7 items-end gap-2">
          {WEEKDAY_LABELS.map((day, i) => {
            const value = x.byWeekday[i];
            const top = busiest > 0 && value === busiest;
            return (
              <li key={day} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className="text-sm font-semibold tabular-nums text-slate-900">{countText(value)}</span>
                <span
                  aria-hidden="true"
                  className={`w-full max-w-[24px] rounded-t-[4px] ${top ? "bg-teal-600" : "bg-teal-200"}`}
                  style={{ height: value > 0 && busiest > 0 ? `max(${(value / busiest) * 100}%, 2px)` : "0" }}
                />
                <span className="text-xs text-slate-600">{day}</span>
              </li>
            );
          })}
        </ul>
        <div aria-hidden="true" className="border-t border-slate-200" />
      </Card>

      <Card label="Time of day">
        <Eyebrow icon="fa-clock">Time of day</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">Morning is before noon, evening from 5 pm, in IST.</p>
        <div className="mt-5">
          <RowBars
            label="Sessions done by time of day"
            format={countText}
            rows={TIME_OF_DAY_LABELS.map((label, i) => ({ label, value: x.byTimeOfDay[i] }))}
          />
        </div>
      </Card>

      <Card label="Top treatments" className="lg:col-span-2">
        <Eyebrow icon="fa-notes-medical">Top treatments</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">{`What sessions done in the last ${rangeNoun} were for.`}</p>
        <div className="mt-5">
          {x.topTreatments.length > 0 ? (
            <RowBars label="Sessions done by treatment" format={countText} rows={x.topTreatments.map((t) => ({ label: t.title, value: t.count }))} />
          ) : (
            <p className="text-sm text-slate-500">No sessions done in these dates yet.</p>
          )}
        </div>
        {done > 0 && <p className="mt-4 text-xs text-slate-500">{`${plural(done, "session", "sessions")} done in all`}</p>}
      </Card>
    </div>
  );
}
