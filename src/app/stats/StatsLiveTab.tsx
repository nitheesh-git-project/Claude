import { formatClinicTime } from "@/lib/formatDateTime";
import { istMidnight } from "@/lib/statsOverview";
import { startsIn, timeAgo, timelineLanes, type StatsLive, type StatsLiveSession } from "@/lib/statsPeopleSessions";
import StatsLiveRefresh from "./StatsLiveRefresh";
import { Card, Eyebrow, countText, plural } from "./StatsParts";

// Live: the clinic at this minute. Not tied to a date range -- it is always
// today, in IST -- and it re-reads itself once a minute.

const HOUR_MS = 3_600_000;

const STATE: Record<StatsLiveSession["state"], { label: string; block: string }> = {
  done: { label: "Done", block: "bg-teal-600" },
  now: { label: "On now", block: "bg-indigo-600 ring-4 ring-indigo-200" },
  later: { label: "Still to come", block: "bg-white border-2 border-slate-400" },
  late: { label: "Not marked done yet", block: "bg-amber-500" },
};

export default function StatsLiveTab({ live }: { live: StatsLive }) {
  const onNow = live.inProgress.online + live.inProgress.homeVisit;
  const counts = { done: 0, now: 0, later: 0, late: 0 } as Record<StatsLiveSession["state"], number>;
  for (const s of live.today) counts[s.state] += 1;

  // The day's track: 7 am to 9 pm, stretched to fit anything earlier or later.
  const dayStart = istMidnight(live.nowMs);
  const hourOf = (t: number) => (t - dayStart) / HOUR_MS;
  const firstHour = Math.min(7, ...live.today.map((s) => Math.floor(hourOf(s.startMs))), Math.floor(hourOf(live.nowMs)));
  const lastHour = Math.max(21, ...live.today.map((s) => Math.ceil(hourOf(s.endMs))), Math.ceil(hourOf(live.nowMs)));
  const span = Math.max(1, lastHour - firstHour);
  const at = (t: number) => `${Math.min(100, Math.max(0, ((hourOf(t) - firstHour) / span) * 100))}%`;
  const ticks: number[] = [];
  for (let h = Math.ceil(firstHour / 3) * 3; h <= lastHour; h += 3) ticks.push(h);
  // Sessions that overlap in time get their own row rather than hiding each other.
  const { lanes, count: laneCount } = timelineLanes(live.today);
  const ROW = 28;
  const GAP = 6;
  const trackHeight = laneCount * ROW + (laneCount - 1) * GAP + 2 * 12;

  return (
    <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      <StatsLiveRefresh />

      <Card label="Right now">
        <Eyebrow icon="fa-tower-broadcast">Right now</Eyebrow>
        <p className="mt-3 flex items-center gap-3 text-5xl font-semibold text-slate-900" data-testid="stats-live-now">
          {onNow > 0 && (
            <span aria-hidden="true" className="relative flex h-3 w-3">
              <span className="sd-live-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-indigo-600" />
            </span>
          )}
          {countText(onNow)}
        </p>
        <p className="mt-1 text-sm text-slate-600">
          {onNow === 0
            ? "No session is running at this minute"
            : `${plural(onNow, "session", "sessions")} running · ${live.inProgress.online} by video, ${live.inProgress.homeVisit} at home`}
        </p>
      </Card>

      <Card label="Next session">
        <Eyebrow icon="fa-forward">Next session</Eyebrow>
        {live.next ? (
          <>
            <p className="mt-3 text-5xl font-semibold text-slate-900">{formatClinicTime(live.next.startMs)}</p>
            <p className="mt-1 text-sm text-slate-600">
              {`${startsIn(live.next.startMs, live.nowMs)} · ${live.next.homeVisit ? "home visit" : "video call"}`}
            </p>
          </>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Nothing else is booked yet.</p>
        )}
      </Card>

      <Card label="Today so far" className="md:col-span-2 lg:col-span-1">
        <Eyebrow icon="fa-sun">Today so far</Eyebrow>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          {(["done", "now", "later", "late"] as const).map((key) => (
            <div key={key}>
              <dt className="flex items-center gap-2 text-xs text-slate-600">
                <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${STATE[key].block}`} />
                {STATE[key].label}
              </dt>
              <dd className="text-2xl font-semibold text-slate-900">{countText(counts[key])}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-500">{`${plural(live.todayCancelled, "booking", "bookings")} cancelled today`}</p>
      </Card>

      <Card label="Today's sessions" className="md:col-span-2 lg:col-span-3">
        <Eyebrow icon="fa-timeline">{`Today's sessions · ${formatClinicTime(live.nowMs)} now`}</Eyebrow>
        {live.today.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No sessions booked for today.</p>
        ) : (
          <>
            <div aria-hidden="true" className="relative mt-8" style={{ height: trackHeight }}>
              {ticks.map((h) => (
                <div key={h} className="absolute top-0 h-full" style={{ left: at(dayStart + h * HOUR_MS) }}>
                  <div className="h-full border-l border-slate-100" />
                  <span
                    className={`absolute -top-6 whitespace-nowrap text-[11px] text-slate-500 ${h >= lastHour ? "-translate-x-full" : "-translate-x-1/2"} ${h % 6 === 0 ? "" : "hidden sm:inline"}`}
                  >
                    {formatClinicTime(dayStart + h * HOUR_MS)}
                  </span>
                </div>
              ))}
              {live.today.map((s, i) => (
                <div
                  key={`${s.startMs}-${i}`}
                  title={`${formatClinicTime(s.startMs)} · ${STATE[s.state].label} · ${s.homeVisit ? "home visit" : "video call"}`}
                  className={`absolute rounded-[4px] ${STATE[s.state].block}`}
                  style={{
                    top: 12 + lanes[i] * (ROW + GAP),
                    height: ROW,
                    left: at(s.startMs),
                    width: `max(calc(${at(s.endMs)} - ${at(s.startMs)} - 2px), 6px)`,
                  }}
                />
              ))}
              <div className="absolute -bottom-1 top-0 w-0.5 bg-rose-500" style={{ left: at(live.nowMs) }}>
                <span className="absolute -bottom-5 -translate-x-1/2 text-[11px] font-semibold text-rose-700">Now</span>
              </div>
            </div>
            <details className="mt-8">
              <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 [&::-webkit-details-marker]:hidden">
                <i aria-hidden="true" className="fa-solid fa-table-list text-[10px]"></i>
                {"See today's list"}
              </summary>
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {live.today.map((s, i) => (
                  <li key={`${s.startMs}-${i}`} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                    <span className="tabular-nums text-slate-900">{formatClinicTime(s.startMs)}</span>
                    <span className="text-slate-600">{`${STATE[s.state].label} · ${s.homeVisit ? "home visit" : "video call"}`}</span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </Card>

      <Card label="Just happened" className="md:col-span-2 lg:col-span-3">
        <Eyebrow icon="fa-bolt">Just happened</Eyebrow>
        {live.feed.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nothing yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100" data-testid="stats-live-feed">
            {live.feed.map((f, i) => (
              <li key={`${f.atMs}-${i}`} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                <span className="text-slate-800">{f.text}</span>
                <span className="shrink-0 text-xs text-slate-500">{timeAgo(f.atMs, live.nowMs)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">Updates every minute. Who did it is never shown here.</p>
      </Card>
    </div>
  );
}
