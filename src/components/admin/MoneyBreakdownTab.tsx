"use client";

import { useMemo, useState } from "react";
import DataExportButtons from "@/components/admin/DataExportButtons";
import MoneySessionsModal, { type MoneySlice } from "@/components/admin/MoneySessionsModal";
import PeriodBar from "@/components/admin/PeriodBar";
import ListPager from "@/components/dashboard/ListPager";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import type { MetricsAppointment, MoneyRates, Person } from "@/lib/adminMetrics";
import type { CsvColumn } from "@/lib/csvExport";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { groupMoney, moneyMonth, type MoneyGroup } from "@/lib/moneyMonth";
import { rowActivationProps } from "@/lib/rowActivation";
import { usePagedList } from "@/lib/usePagedList";
import { usePeriod } from "@/lib/usePeriod";

function GroupTable({
  title,
  noun,
  groups,
  nameOf,
  datesLabel,
  onOpen,
}: {
  title: string;
  noun: string;
  groups: MoneyGroup[];
  nameOf: (id: string | null) => string;
  datesLabel: string;
  onOpen: (g: MoneyGroup, name: string) => void;
}) {
  const { rows, pager } = usePagedList(groups, { storageKey: `admin-money-by-${noun}` });
  const most = Math.max(1, ...groups.map((g) => g.cameInPaise));
  const columns: CsvColumn<MoneyGroup>[] = [
    { header: title.replace("By ", ""), value: (g) => nameOf(g.id) },
    { header: "Sessions", value: (g) => g.sessions },
    { header: "Came in (INR)", value: (g) => g.cameInPaise / 100 },
    { header: "Therapist (INR)", value: (g) => g.therapistPaise / 100 },
    { header: "Left (INR)", value: (g) => g.leftPaise / 100 },
  ];
  return (
    <SurfaceCard
      title={title}
      actions={
        groups.length > 0 ? (
          <DataExportButtons filename={`money-by-${noun}`} title={title} subtitle={datesLabel} rows={groups} columns={columns} />
        ) : undefined
      }
    >
      {groups.length === 0 ? (
        <EmptyState icon="fa-receipt" title="Nothing in these dates" body="Paid sessions show here on the day they take place." />
      ) : (
        <>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-3 font-semibold">{title.replace("By ", "").replace(/^./, (c) => c.toUpperCase())}</th>
                <th className="py-2 pr-3 text-right font-semibold">Sessions</th>
                <th className="py-2 pr-3 text-right font-semibold">Came in</th>
                <th className="hidden py-2 pr-3 text-right font-semibold sm:table-cell">Therapist</th>
                <th className="hidden py-2 text-right font-semibold sm:table-cell">Left</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr
                  key={g.id ?? "none"}
                  {...rowActivationProps(() => onOpen(g, nameOf(g.id)))}
                  className="cursor-pointer border-b border-slate-100 transition hover:bg-slate-50 focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-600"
                >
                  <td className="py-3 pr-3">
                    <span className="font-semibold text-slate-900">{nameOf(g.id)}</span>
                    {g.unsplitPaise > 0 && (
                      <span className="block text-slate-500">{formatInr(g.unsplitPaise)} not shared out yet</span>
                    )}
                    <span aria-hidden className="mt-1.5 block h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-slate-100">
                      <span className="block h-full rounded-full bg-teal-600" style={{ width: `${(g.cameInPaise / most) * 100}%` }} />
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums text-slate-600">{g.sessions}</td>
                  <td className="py-3 pr-3 text-right font-semibold tabular-nums text-slate-900">{formatInr(g.cameInPaise)}</td>
                  <td className="hidden py-3 pr-3 text-right tabular-nums text-slate-600 sm:table-cell">{formatInr(g.therapistPaise)}</td>
                  <td className="hidden py-3 text-right tabular-nums text-slate-600 sm:table-cell">{formatInr(g.leftPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ListPager pager={pager} noun={noun} />
        </>
      )}
    </SurfaceCard>
  );
}

/**
 * Money -> This month -> By treatment & therapist: the same sessions as the
 * page beside it, grouped three ways, so each list adds up to what came in.
 */
export default function MoneyBreakdownTab({
  appointments,
  therapists,
  patients,
  categories,
  gatewayFeePercent,
  rates,
  nowMs,
}: {
  appointments: MetricsAppointment[];
  therapists: Person[];
  patients: Person[];
  categories: { id: string; title: string }[];
  gatewayFeePercent: number;
  rates: MoneyRates;
  nowMs: number;
}) {
  const slotTimes = useMemo(() => appointments.map((a) => a.slot_time), [appointments]);
  const controls = usePeriod(nowMs, slotTimes);
  const { period, fromMs, toMs } = controls;
  const [slice, setSlice] = useState<MoneySlice | null>(null);

  const { lines, cameInPaise } = useMemo(
    () => moneyMonth({ appointments, expenses: [], gatewayFeePercent, rates, fromMs, toMs }),
    [appointments, gatewayFeePercent, rates, fromMs, toMs]
  );
  const groups = useMemo(
    () => ({
      category: groupMoney(lines, (l) => l.categoryId),
      therapist: groupMoney(lines, (l) => l.therapistId),
      patient: groupMoney(lines, (l) => l.patientId),
    }),
    [lines]
  );
  const names = useMemo(
    () => ({
      category: new Map(categories.map((c) => [c.id, c.title])),
      therapist: new Map(therapists.map((t) => [t.id, t.full_name ?? "Unnamed therapist"])),
      patient: new Map(patients.map((p) => [p.id, p.full_name ?? "Unnamed patient"])),
    }),
    [categories, therapists, patients]
  );
  const categoryName = (id: string | null) => (id ? names.category.get(id) ?? "Removed treatment" : "No treatment chosen");
  const therapistName = (id: string | null) => (id ? names.therapist.get(id) ?? "Unknown therapist" : "Nobody yet");
  const patientName = (id: string | null) => (id ? names.patient.get(id) ?? "Unknown patient" : "Unknown patient");
  const datesLabel = `${formatClinicDate(period.from)} to ${formatClinicDate(period.to)}`;

  const open = (g: MoneyGroup, name: string) =>
    setSlice({
      title: name,
      blurb: "The paid sessions in these dates, after any refund.",
      heading: "Came in",
      lines: g.lines,
      amount: (l) => l.paidPaise - l.refundPaise,
    });
  const shared = { datesLabel, onOpen: open };

  return (
    <div className="space-y-5" data-testid="money-breakdown">
      <PeriodBar controls={controls} />
      <p className="text-sm text-slate-600">
        <strong className="text-slate-800">{formatInr(cameInPaise)}</strong>{" "}
        came in. Each list below adds up to it. Tap a row for its sessions. &quot;Left&quot; is after the therapist and any
        hospital, before fees and your costs.
      </p>
      <GroupTable title="By treatment" noun="treatment" groups={groups.category} nameOf={categoryName} {...shared} />
      <GroupTable title="By therapist" noun="therapist" groups={groups.therapist} nameOf={therapistName} {...shared} />
      <GroupTable title="By patient" noun="patient" groups={groups.patient} nameOf={patientName} {...shared} />
      {slice && (
        <MoneySessionsModal
          slice={slice}
          patientName={patientName}
          therapistName={therapistName}
          datesLabel={datesLabel}
          onClose={() => setSlice(null)}
        />
      )}
    </div>
  );
}
