import Link from "next/link";
import { formatInr } from "@/lib/formatMoney";
import { formatClinicTime } from "@/lib/formatDateTime";
import {
  STATS_RANGES,
  formatInrCompact,
  type StatsChange,
  type StatsRangeKey,
  type StatsSnapshot,
  type StatsTab,
} from "@/lib/statsOverview";
import StatsBars from "./StatsBars";
import StatsCloseDoor from "./StatsCloseDoor";

// The stats page behind the door: the clinic at a glance, for someone who
// wants to understand it rather than operate it. Two tabs and four ranges,
// all plain links, so the page is a server render with one button of script
// (closing the door). Every figure is one Admin -> Money -> Summary shows for
// the same dates; statsOverview.ts is where that is made true.

const TABS: { key: StatsTab; label: string; icon: string }[] = [
  { key: "overview", label: "Overview", icon: "fa-house-chimney-medical" },
  { key: "money", label: "Money", icon: "fa-indian-rupee-sign" },
];

// The three parts money splits into, in this order everywhere it is drawn.
// Indigo / amber / teal: checked with the dataviz validator for colour-blind
// separation (adjacent pairs ΔE ≥ 16), and each is named in the legend, never
// left to colour alone.
const SPLIT = {
  therapists: { label: "Therapists", swatch: "bg-indigo-500" },
  hospitals: { label: "Partner hospitals", swatch: "bg-amber-500" },
  clinic: { label: "Clinic keeps", swatch: "bg-teal-600" },
  unsplit: { label: "Not split yet", swatch: "bg-slate-300" },
} as const;

function href(tab: StatsTab, range: StatsRangeKey) {
  return `/stats?tab=${tab}&range=${range}`;
}

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

function percentText(value: number | null) {
  if (value === null) return "-";
  return `${Math.round(value)}%`;
}

export default function StatsBoard({
  snapshot,
  tab,
  belowDebugBar = false,
  nowMs,
}: {
  /** Null when the figures could not be read: the page says so instead of showing zeros. */
  snapshot: StatsSnapshot | null;
  tab: StatsTab;
  belowDebugBar?: boolean;
  nowMs: number;
}) {
  const range = snapshot?.range ?? "30d";
  return (
    <div className="bg-slate-50" style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}>
      <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10" data-testid="stats-board">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">MoveRestore</p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Clinic stats</h1>
            <p className="mt-1 text-sm text-slate-600">{`Live from the clinic's records · updated ${formatClinicTime(nowMs)} IST`}</p>
          </div>
          <StatsCloseDoor />
        </header>

        <nav aria-label="Stats" className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            {TABS.map((t) => {
              const active = t.key === tab;
              return (
                <Link
                  key={t.key}
                  href={href(t.key, range)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 ${
                    active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <i aria-hidden="true" className={`fa-solid ${t.icon} text-xs`}></i>
                  {t.label}
                </Link>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dates">
            {STATS_RANGES.map((r) => {
              const active = r.key === range;
              return (
                <Link
                  key={r.key}
                  href={href(tab, r.key)}
                  aria-current={active ? "true" : undefined}
                  className={`inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 ${
                    active
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                  }`}
                >
                  {r.label}
                </Link>
              );
            })}
          </div>
        </nav>

        {snapshot === null ? (
          <div role="status" className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
            <p className="font-semibold">
              <i aria-hidden="true" className="fa-solid fa-triangle-exclamation mr-2"></i>
              We couldn&apos;t read the figures just now.
            </p>
            <p className="mt-1 text-sm">Refresh to try again. Nothing is shown rather than numbers that might be wrong.</p>
          </div>
        ) : tab === "money" ? (
          <MoneyTab s={snapshot} />
        ) : (
          <OverviewTab s={snapshot} />
        )}
      </div>
    </div>
  );
}

function Card({ children, className = "", label }: { children: React.ReactNode; className?: string; label: string }) {
  return (
    <section aria-label={label} className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${className}`}>
      {children}
    </section>
  );
}

function Eyebrow({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-slate-600">
      <i aria-hidden="true" className={`fa-solid ${icon} w-4 text-center text-teal-700`}></i>
      {children}
    </p>
  );
}

/** "▲ 12% vs the 30 days before": the arrow and the words carry it, not the colour. */
function Change({ change, noun, upIsGood = true }: { change: StatsChange; noun: string; upIsGood?: boolean }) {
  const before = `vs the ${noun} before`;
  if (change.percent === null) {
    return (
      <p className="text-xs text-slate-500">
        {change.direction === "up" ? `Nothing in the ${noun} before` : `Nothing in either period`}
      </p>
    );
  }
  if (change.direction === "flat") {
    return <p className="text-xs text-slate-500">{`About the same ${before}`}</p>;
  }
  const good = (change.direction === "up") === upIsGood;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
          good ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
        }`}
      >
        <i aria-hidden="true" className={`fa-solid ${change.direction === "up" ? "fa-arrow-up" : "fa-arrow-down"} text-[10px]`}></i>
        <span className="sr-only">{change.direction === "up" ? "Up" : "Down"}</span>
        {`${Math.round(Math.abs(change.percent))}%`}
      </span>
      {before}
    </p>
  );
}

function countText(n: number) {
  return n.toLocaleString("en-IN");
}

function OverviewTab({ s }: { s: StatsSnapshot }) {
  const showedUp = s.sessions.noShowRate === null ? null : 100 - s.sessions.noShowRate;
  return (
    <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      <Card label="Money in" className="md:col-span-2 lg:row-span-2">
        <Eyebrow icon="fa-indian-rupee-sign">{`Money in · last ${s.rangeNoun}`}</Eyebrow>
        <p className="mt-3 text-5xl font-semibold tracking-tight text-slate-900 sm:text-6xl" data-testid="stats-money-in">
          {formatInr(s.money.netPaise)}
        </p>
        <p className="mt-2 text-base text-slate-700">
          {`from ${plural(s.money.paidSessions, "paid session", "paid sessions")}, after refunds`}
        </p>
        <div className="mt-2">
          <Change change={s.money.change} noun={s.rangeNoun} />
        </div>
        <div className="mt-6">
          <StatsBars title="Money in, by period" values={s.money.netByBucket} buckets={s.buckets} format={formatInrCompact} tableId="overview-money-table" />
        </div>
      </Card>

      <Card label="Sessions done">
        <Eyebrow icon="fa-person-walking">Sessions done</Eyebrow>
        <p className="mt-2 text-4xl font-semibold text-slate-900">{countText(s.sessions.completed)}</p>
        <div className="mt-1">
          <Change change={s.sessions.change} noun={s.rangeNoun} />
        </div>
        <div className="mt-4">
          <StatsBars title="Sessions done, by period" values={s.sessions.completedByBucket} buckets={s.buckets} format={countText} size="sm" tableId="overview-sessions-table" />
        </div>
      </Card>

      <Card label="New patients">
        <Eyebrow icon="fa-user-plus">New patients</Eyebrow>
        <p className="mt-2 text-4xl font-semibold text-slate-900">{countText(s.patients.newCount)}</p>
        <div className="mt-1">
          <Change change={s.patients.change} noun={s.rangeNoun} />
        </div>
        <div className="mt-4">
          <StatsBars title="New patients, by period" values={s.patients.newByBucket} buckets={s.buckets} format={countText} size="sm" tone="slate" tableId="overview-patients-table" />
        </div>
      </Card>

      <Card label="Patient rating">
        <Eyebrow icon="fa-star">Patient rating</Eyebrow>
        {s.rating.average === null ? (
          <>
            <p className="mt-2 text-4xl font-semibold text-slate-300">-</p>
            <p className="mt-1 text-xs text-slate-500">No ratings in these dates yet</p>
          </>
        ) : (
          <>
            <p className="mt-2 text-4xl font-semibold text-slate-900">
              {s.rating.average.toFixed(1)}
              <span className="text-lg font-medium text-slate-500"> / 5</span>
            </p>
            <Stars average={s.rating.average} />
            <p className="mt-1 text-xs text-slate-500">{`from ${plural(s.rating.count, "rating", "ratings")}`}</p>
          </>
        )}
      </Card>

      <Card label="Coming up">
        <Eyebrow icon="fa-calendar-day">Coming up</Eyebrow>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <div>
            <p className="text-4xl font-semibold text-slate-900">{countText(s.sessions.today)}</p>
            <p className="text-xs text-slate-500">today</p>
          </div>
          <div>
            <p className="text-4xl font-semibold text-slate-900">{countText(s.sessions.next7Days)}</p>
            <p className="text-xs text-slate-500">next 7 days</p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">Booked sessions, paid or on agreed terms</p>
      </Card>

      <Card label="How sessions went" className="md:col-span-2 lg:col-span-4">
        <Eyebrow icon="fa-clipboard-check">{`How sessions went · last ${s.rangeNoun}`}</Eyebrow>
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <Meter
            label="Patients who showed up"
            value={showedUp}
            fill="bg-teal-600"
            track="bg-teal-100"
            note={`of ${plural(s.sessions.completed, "session", "sessions")} done`}
          />
          <Meter
            label="Bookings cancelled"
            value={s.sessions.cancellationRate}
            fill="bg-slate-500"
            track="bg-slate-200"
            note="of sessions that were done or cancelled"
          />
        </div>
      </Card>
    </div>
  );
}

function Stars({ average }: { average: number }) {
  return (
    <div aria-hidden="true" className="relative mt-2 inline-block text-lg leading-none">
      <div className="flex gap-0.5 text-slate-200">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className="fa-solid fa-star"></i>
        ))}
      </div>
      <div className="absolute inset-0 flex gap-0.5 overflow-hidden text-amber-500" style={{ width: `${(average / 5) * 100}%` }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className="fa-solid fa-star shrink-0"></i>
        ))}
      </div>
    </div>
  );
}

function Meter({
  label,
  value,
  fill,
  track,
  note,
}: {
  label: string;
  value: number | null;
  fill: string;
  track: string;
  note: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-slate-800">{label}</p>
        <p className="text-2xl font-semibold text-slate-900">{percentText(value)}</p>
      </div>
      {/* A meter with nothing to measure is no meter: the words below say so. */}
      <div
        {...(value === null
          ? { "aria-hidden": true }
          : {
              role: "meter",
              "aria-label": label,
              "aria-valuemin": 0,
              "aria-valuemax": 100,
              "aria-valuenow": Math.round(value),
              "aria-valuetext": `${Math.round(value)}%`,
            })}
        className={`mt-2 h-2.5 w-full overflow-hidden rounded-full ${track}`}
      >
        {value !== null && value > 0 && <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.min(100, value)}%` }} />}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">{value === null ? "No sessions to measure yet" : note}</p>
    </div>
  );
}

function MoneyTab({ s }: { s: StatsSnapshot }) {
  const m = s.money;
  // The split bar's whole is money in; whatever has no split worked out
  // (a rate not set yet) is drawn as its own grey part rather than guessed.
  const unsplit = Math.max(0, m.netPaise - m.therapistsPaise - m.hospitalsPaise - m.clinicPaise);
  const parts = [
    { key: "therapists", value: m.therapistsPaise },
    { key: "hospitals", value: m.hospitalsPaise },
    { key: "clinic", value: m.clinicPaise },
    { key: "unsplit", value: unsplit },
  ] as const;
  const whole = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const share = (value: number) => (whole > 0 ? (Math.max(0, value) / whole) * 100 : 0);
  const splitSummary = parts
    .filter((p) => p.value > 0)
    .map((p) => `${SPLIT[p.key].label} ${formatInr(p.value)} (${Math.round(share(p.value))}%)`)
    .join(", ");

  const costRows = [
    { label: "Clinic keeps", value: m.clinicPaise, sign: "", bar: "bg-teal-600" },
    { label: "Payment gateway fees", value: m.gatewayFeePaise, sign: "−", bar: "bg-slate-400" },
    { label: "Expenses recorded", value: m.expensesPaise, sign: "−", bar: "bg-slate-400" },
  ];
  const costScale = Math.max(1, m.clinicPaise, m.gatewayFeePaise, m.expensesPaise, Math.abs(m.afterCostsPaise));

  return (
    <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card label="Money in" className="lg:col-span-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow icon="fa-indian-rupee-sign">{`Money in · last ${s.rangeNoun}`}</Eyebrow>
            <p className="mt-3 text-5xl font-semibold tracking-tight text-slate-900 sm:text-6xl" data-testid="stats-money-net">
              {formatInr(m.netPaise)}
            </p>
            <div className="mt-2">
              <Change change={m.change} noun={s.rangeNoun} />
            </div>
          </div>
          <dl className="flex gap-6 text-sm">
            <div>
              <dt className="text-slate-500">Paid for sessions</dt>
              <dd className="font-semibold text-slate-900">{formatInr(m.grossPaise)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Refunded</dt>
              <dd className="font-semibold text-slate-900">{m.refundsPaise > 0 ? `−${formatInr(m.refundsPaise)}` : formatInr(0)}</dd>
            </div>
          </dl>
        </div>
        <div className="mt-6">
          <StatsBars title="Money in, by period" values={m.netByBucket} buckets={s.buckets} format={formatInrCompact} tableId="money-net-table" />
        </div>
      </Card>

      <Card label="Where the money went" className="lg:col-span-2">
        <Eyebrow icon="fa-chart-pie">Where the money went</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">{`Every rupee in, split the way payouts are worked out.`}</p>
        {whole > 0 ? (
          <>
            <div role="img" aria-label={`Money in split: ${splitSummary}`} className="mt-5 flex h-7 w-full gap-[2px]">
              {parts
                .filter((p) => p.value > 0)
                .map((p) => {
                  const pct = share(p.value);
                  const darkText = p.key === "hospitals" || p.key === "unsplit";
                  return (
                    <div
                      key={p.key}
                      title={`${SPLIT[p.key].label}: ${formatInr(p.value)}`}
                      className={`flex h-full items-center rounded-[4px] px-2 ${SPLIT[p.key].swatch}`}
                      style={{ width: `${pct}%` }}
                    >
                      {pct >= 9 && (
                        <span aria-hidden="true" className={`text-xs font-semibold ${darkText ? "text-slate-900" : "text-white"}`}>
                          {`${Math.round(pct)}%`}
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
            <ul className="mt-5 grid grid-cols-2 gap-3">
              {parts
                .filter((p) => p.key !== "unsplit" || p.value > 0)
                .map((p) => (
                  <li key={p.key} className="flex items-start gap-3">
                    <span aria-hidden="true" className={`mt-1 h-3 w-3 shrink-0 rounded-[3px] ${SPLIT[p.key].swatch}`} />
                    <div>
                      <p className="text-lg font-semibold text-slate-900">{formatInr(p.value)}</p>
                      <p className="text-sm text-slate-600">{SPLIT[p.key].label}</p>
                    </div>
                  </li>
                ))}
            </ul>
            {m.unsplitCount > 0 && (
              <p className="mt-4 text-xs text-slate-500">
                {`${plural(m.unsplitCount, "session isn't", "sessions aren't")} split yet because a therapist's or hospital's share isn't set.`}
              </p>
            )}
          </>
        ) : (
          <p className="mt-5 text-sm text-slate-500">No money in for these dates yet.</p>
        )}
      </Card>

      <Card label="After costs">
        <Eyebrow icon="fa-scale-balanced">After costs</Eyebrow>
        <ul className="mt-4 space-y-3">
          {costRows.map((row) => (
            <li key={row.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700">{row.label}</span>
                <span className="font-semibold tabular-nums text-slate-900">{`${row.value > 0 ? row.sign : ""}${formatInr(row.value)}`}</span>
              </div>
              <div aria-hidden="true" className="mt-1 h-2 w-full rounded-full bg-slate-100">
                {row.value > 0 && <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${(row.value / costScale) * 100}%` }} />}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-5 border-t border-slate-200 pt-4">
          <p className="text-sm text-slate-600">Left over</p>
          <p className={`text-3xl font-semibold ${m.afterCostsPaise < 0 ? "text-rose-700" : "text-slate-900"}`} data-testid="stats-after-costs">
            {m.afterCostsPaise < 0 ? `−${formatInr(-m.afterCostsPaise)}` : formatInr(m.afterCostsPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {m.marginPercent === null ? "No money in to measure against" : `${m.marginPercent < 0 ? "−" : ""}${Math.abs(Math.round(m.marginPercent))}% of money in`}
          </p>
        </div>
      </Card>

      <Card label="Session packs sold" className="lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Eyebrow icon="fa-box-open">Session packs sold</Eyebrow>
            <p className="mt-1 text-sm text-slate-600">Paid up front in these dates, counted on its own.</p>
          </div>
          <p className="text-3xl font-semibold text-slate-900">{formatInr(m.packagesPaise)}</p>
        </div>
      </Card>

      <p className="text-xs text-slate-500 lg:col-span-3">
        <i aria-hidden="true" className="fa-solid fa-circle-info mr-1.5"></i>
        {"The same figures the clinic's books show for these dates. Dates run to the end of today, in IST."}
      </p>
    </div>
  );
}
