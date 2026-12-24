"use client";

import { useMemo, useState } from "react";
import PeriodBar, { PeriodSelect } from "@/components/admin/PeriodBar";
import { CHART_COLOR, TrendBarChart } from "@/components/admin/TrendCharts";
import StatStrip from "@/components/dashboard/StatStrip";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import {
  bookingsByBucketFor,
  buildBuckets,
  computeCancellationRate,
  computeNoShowRate,
  computeRepeatBookingRate,
  computeTherapistUtilization,
  filterByDimension,
  filterBySlotRange,
  type MetricsAppointment,
  type Person,
} from "@/lib/adminMetrics";
import { usePeriod } from "@/lib/usePeriod";

const percent = (rate: number | null) => (rate === null ? "-" : `${Math.round(rate)}%`);
const sessions = (n: number) => `${n} session${n === 1 ? "" : "s"}`;

/** Sessions -> How it's going: counts and rates only, never an amount. */
export default function SessionNumbersTab({
  appointments,
  therapists,
  categories,
  nowMs,
}: {
  /** Already stripped of money for a desk that may not see it. */
  appointments: MetricsAppointment[];
  therapists: Person[];
  categories: { id: string; title: string }[];
  nowMs: number;
}) {
  const slotTimes = useMemo(() => appointments.map((a) => a.slot_time), [appointments]);
  const controls = usePeriod(nowMs, slotTimes);
  const { fromMs, toMs } = controls;
  const [category, setCategory] = useState("all");
  const [therapist, setTherapist] = useState("all");

  const narrowed = useMemo(() => filterByDimension(appointments, category, therapist, "all"), [appointments, category, therapist]);
  const inRange = useMemo(() => filterBySlotRange(narrowed, fromMs, toMs), [narrowed, fromMs, toMs]);
  const buckets = useMemo(() => buildBuckets(fromMs, toMs), [fromMs, toMs]);
  const done = useMemo(() => inRange.filter((a) => a.status === "completed"), [inRange]);
  const noShow = computeNoShowRate(done);
  const cancelled = computeCancellationRate(inRange);
  const repeat = computeRepeatBookingRate(narrowed);
  const perTherapist = useMemo(() => computeTherapistUtilization(done, therapists), [done, therapists]);
  const most = Math.max(1, ...perTherapist.map((t) => t.count));

  return (
    <div className="space-y-5" data-testid="session-numbers">
      <PeriodBar
        controls={controls}
        moreActive={category !== "all" || therapist !== "all"}
        more={
          <>
            <PeriodSelect
              label="Treatment"
              value={category}
              onChange={setCategory}
              options={[{ value: "all", label: "Every treatment" }, ...categories.map((c) => ({ value: c.id, label: c.title }))]}
            />
            <PeriodSelect
              label="Therapist"
              value={therapist}
              onChange={setTherapist}
              options={[
                { value: "all", label: "Every therapist" },
                ...therapists.map((t) => ({ value: t.id, label: t.full_name ?? "Unnamed therapist" })),
              ]}
            />
          </>
        }
      />
      <StatStrip
        cells={[
          { label: "Sessions done", value: String(done.length), note: "In these dates", accent: "bg-teal-500" },
          {
            label: "Didn't turn up",
            value: percent(noShow.rate),
            note: `${noShow.noShowCount} of ${sessions(noShow.completedCount)}`,
            accent: "bg-amber-500",
          },
          {
            label: "Cancelled",
            value: percent(cancelled.rate),
            note:
              cancelled.cancelledCount === 0
                ? "None in these dates"
                : `${sessions(cancelled.cancelledCount)}, ${cancelled.refundedCount} refunded`,
            accent: "bg-red-500",
          },
          {
            label: "Came back",
            value: percent(repeat),
            note: "Patients with a second session, ever",
            accent: "bg-emerald-500",
          },
        ]}
      />
      <SurfaceCard title="Sessions booked over time" subtitle="Every session in these dates, on the day it was for.">
        <TrendBarChart
          buckets={buckets}
          values={bookingsByBucketFor(inRange, buckets)}
          formatValue={(v) => String(v)}
          ariaLabel="Sessions booked over time"
        />
      </SurfaceCard>
      <SurfaceCard title="Sessions per therapist" subtitle="Sessions done in these dates.">
        {perTherapist.length === 0 ? (
          <EmptyState icon="fa-calendar-check" title="No sessions done in these dates" body="A session counts once the therapist marks it done." />
        ) : (
          <ul className="space-y-2.5">
            {perTherapist.map((t) => (
              <li key={t.id} className="flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0 truncate font-semibold text-slate-700" title={t.name}>
                  {t.name}
                </span>
                <span aria-hidden className="h-4 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-4 rounded-full" style={{ width: `${(t.count / most) * 100}%`, backgroundColor: CHART_COLOR }} />
                </span>
                <span className="w-8 text-right font-bold tabular-nums text-slate-900">{t.count}</span>
              </li>
            ))}
          </ul>
        )}
      </SurfaceCard>
    </div>
  );
}
