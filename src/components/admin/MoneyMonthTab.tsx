"use client";

import { useMemo, useState } from "react";
import AdminScreenLink from "@/components/admin/AdminScreenLink";
import MoneySessionsModal, { type MoneySlice } from "@/components/admin/MoneySessionsModal";
import MoneySplitBar, { type SplitKey } from "@/components/admin/MoneySplitBar";
import PaidAheadNote from "@/components/admin/PaidAheadNote";
import PeriodBar from "@/components/admin/PeriodBar";
import { TrendBarChart } from "@/components/admin/TrendCharts";
import StatStrip from "@/components/dashboard/StatStrip";
import SurfaceCard from "@/components/dashboard/SurfaceCard";
import ProgressLink from "@/components/system/ProgressLink";
import { comparePeriod, unsplitGroups, type MetricsAppointment, type MoneyLine, type MoneyRates, type Person } from "@/lib/adminMetrics";
import { adminScreenHref } from "@/lib/adminNav";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { moneyMonth, programmesSold, type SoldProgramme } from "@/lib/moneyMonth";
import { PERIOD_LABEL } from "@/lib/moneyPeriod";
import type { ExpenseRow } from "@/lib/operatingCosts";
import { usePeriod } from "@/lib/usePeriod";

const LINK = "inline-flex min-h-11 items-center gap-1.5 font-semibold text-teal-700 hover:underline";

/** Whose percentage to set, by name: the note's own list of fixes. */
function UnsplitList({
  lines,
  therapistName,
  patientName,
}: {
  lines: MoneyLine[];
  therapistName: (id: string | null) => string;
  patientName: (id: string) => string;
}) {
  const groups = unsplitGroups(lines);
  const shown = groups.slice(0, 8);
  return (
    <ul className="mt-2 space-y-1.5">
      {shown.map((g) => {
        const amount = `${g.sessions} session${g.sessions === 1 ? "" : "s"}, ${formatInr(g.paidPaise)}`;
        if (g.reason === "no_therapist" || !g.personId) {
          return (
            <li key="none">
              No therapist chosen yet ({amount}).{" "}
              <AdminScreenLink href={adminScreenHref("sessions", "all")} className="font-semibold text-teal-700 underline underline-offset-2">
                Choose one
              </AdminScreenLink>
            </li>
          );
        }
        const therapist = g.reason === "therapist_share";
        return (
          <li key={`${g.reason}-${g.personId}`}>
            <ProgressLink
              href={`/admin/dashboard/${therapist ? "therapists" : "patients"}/${g.personId}`}
              className="font-semibold text-teal-700 underline underline-offset-2"
            >
              {therapist ? therapistName(g.personId) : patientName(g.personId)}
            </ProgressLink>{" "}
            {therapist ? "has no share set" : "came from a hospital with no commission set"} ({amount}).
          </li>
        );
      })}
      {groups.length > shown.length && <li>And {groups.length - shown.length} more.</li>}
    </ul>
  );
}

/**
 * Money -> This month: one sentence, one bar, what is owed right now, and one
 * chart. Every figure is `moneyMonth`, so the sessions behind a part always
 * add up to it, and the accountant's page starts from the same "You kept".
 */
export default function MoneyMonthTab({
  appointments,
  therapists,
  patients,
  expenses,
  gatewayFeePercent,
  rates,
  programmes,
  owedToTherapistsPaise,
  owedToHospitalsPaise,
  patientsOwePaise,
  unusedPaidSessionsPaise,
  nowMs,
}: {
  /** With the home-visit and payout columns: without them a visit's travel
   *  drops out of the therapist's part and reads as kept. */
  appointments: MetricsAppointment[];
  therapists: Person[];
  patients: Person[];
  expenses: ExpenseRow[];
  gatewayFeePercent: number;
  rates: MoneyRates;
  programmes: SoldProgramme[];
  owedToTherapistsPaise: number;
  /** Null when it could not be worked out; left out with no hospital partners. */
  owedToHospitalsPaise?: number | null;
  patientsOwePaise: number;
  /** Paid for and not had yet, across programmes and home-visit packs. */
  unusedPaidSessionsPaise: number;
  nowMs: number;
}) {
  const slotTimes = useMemo(() => appointments.map((a) => a.slot_time), [appointments]);
  const controls = usePeriod(nowMs, slotTimes);
  const { period, fromMs, toMs, compare, setTo } = controls;
  const [slice, setSlice] = useState<MoneySlice | null>(null);

  const month = useMemo(
    () => moneyMonth({ appointments, expenses, gatewayFeePercent, rates, fromMs, toMs }),
    [appointments, expenses, gatewayFeePercent, rates, fromMs, toMs]
  );
  const change = useMemo(() => {
    if (!compare) return null;
    const before = moneyMonth({ appointments, expenses, gatewayFeePercent, rates, fromMs: compare.fromMs, toMs: compare.toMs });
    if (before.cameInPaise === 0 && month.cameInPaise === 0) return null;
    return comparePeriod(month.cameInPaise, before.cameInPaise, compare.name);
  }, [appointments, expenses, gatewayFeePercent, rates, compare, month.cameInPaise]);
  const sold = useMemo(() => programmesSold(programmes, fromMs, toMs), [programmes, fromMs, toMs]);

  const names = useMemo(
    () => ({
      patient: new Map(patients.map((p) => [p.id, p.full_name ?? "Unnamed patient"])),
      therapist: new Map(therapists.map((t) => [t.id, t.full_name ?? "Unnamed therapist"])),
    }),
    [patients, therapists]
  );
  const patientName = (id: string) => names.patient.get(id) ?? "Unknown patient";
  const therapistName = (id: string | null) => (id ? names.therapist.get(id) ?? "Unknown therapist" : "Nobody yet");

  const datesLabel = `${formatClinicDate(period.from)} to ${formatClinicDate(period.to)}`;
  const periodLabel = period.key === "custom" ? datesLabel : PERIOD_LABEL[period.key];

  function see(key: SplitKey) {
    const by: Partial<Record<SplitKey, MoneySlice>> = {
      therapists: {
        title: "What therapists earned",
        blurb: "Each therapist's share of the sessions they gave.",
        heading: "Therapist",
        lines: month.lines.filter((l) => l.therapistCutPaise > 0),
        amount: (l) => l.therapistCutPaise,
      },
      partners: {
        title: "Hospital commission",
        blurb: "Sessions with patients a partner hospital sent.",
        heading: "Hospital",
        lines: month.lines.filter((l) => l.hospitalCutPaise > 0),
        amount: (l) => l.hospitalCutPaise,
      },
      kept: {
        title: "What each session left you",
        blurb: "After the therapist and any hospital, and before payment fees and your costs.",
        heading: "Left",
        lines: month.lines.filter((l) => !l.excluded),
        amount: (l) => l.clinicSharePaise,
      },
    };
    setSlice(by[key] ?? null);
  }

  const arrow = <i aria-hidden className="fa-solid fa-arrow-right text-[10px]" />;
  function detail(key: SplitKey) {
    const sessions = (
      <button type="button" onClick={() => see(key)} className={LINK}>
        See the sessions {arrow}
      </button>
    );
    switch (key) {
      case "therapists":
        return (
          <p className="flex flex-wrap gap-x-5">
            {sessions}
            <AdminScreenLink href={adminScreenHref("money", "payouts")} className={LINK}>
              Pay them {arrow}
            </AdminScreenLink>
          </p>
        );
      case "partners":
        return (
          <p className="flex flex-wrap gap-x-5">
            {sessions}
            <AdminScreenLink href={adminScreenHref("money", "hospital-payouts")} className={LINK}>
              Pay them {arrow}
            </AdminScreenLink>
          </p>
        );
      case "costs":
        return (
          <AdminScreenLink href={adminScreenHref("money", "costs")} className={LINK}>
            See or add costs {arrow}
          </AdminScreenLink>
        );
      case "unsplit":
        return <UnsplitList lines={month.lines} therapistName={therapistName} patientName={patientName} />;
      case "fees":
        return null;
      case "kept":
        return (
          <>
            {month.costEntries === 0 && (
              <p className="mt-1 text-amber-800">
                You haven&apos;t recorded any costs for these dates, so the real figure is lower.{" "}
                <AdminScreenLink href={adminScreenHref("money", "costs")} className="font-semibold underline underline-offset-2">
                  Add your costs
                </AdminScreenLink>
              </p>
            )}
            {sessions}
          </>
        );
      default:
        return sessions;
    }
  }

  return (
    <div className="space-y-5">
      <PeriodBar controls={controls} />
      <MoneySplitBar month={month} periodLabel={periodLabel} change={change} detail={detail} />
      <PaidAheadNote appointments={appointments} rangeEndMs={toMs} onInclude={setTo} />
      {sold.count > 0 && (
        <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600" data-testid="programmes-sold">
          You also sold <strong className="text-slate-800">{formatInr(sold.paise)}</strong> of programmes and home-visit
          packs ({sold.count}). That money is counted above session by session, as each one takes place.
        </p>
      )}

      <section aria-labelledby="money-right-now">
        <h2 id="money-right-now" className="mb-2.5 font-display text-lg font-bold text-slate-800">
          Right now
        </h2>
        <StatStrip
          cells={[
            {
              label: "You owe therapists",
              value: formatInr(owedToTherapistsPaise),
              note: owedToTherapistsPaise > 0 ? "Less any cash they hold" : "Everyone is paid",
              accent: owedToTherapistsPaise > 0 ? "bg-amber-500" : "bg-emerald-500",
              href: adminScreenHref("money", "payouts"),
            },
            ...(owedToHospitalsPaise === undefined
              ? []
              : [
                  {
                    label: "You owe hospitals",
                    value: owedToHospitalsPaise === null ? "-" : formatInr(owedToHospitalsPaise),
                    note:
                      owedToHospitalsPaise === null
                        ? "Couldn't be worked out"
                        : owedToHospitalsPaise > 0
                          ? "Their share of sessions done"
                          : "Everyone is paid",
                    accent:
                      owedToHospitalsPaise === null ? "bg-slate-400" : owedToHospitalsPaise > 0 ? "bg-amber-500" : "bg-emerald-500",
                    href: adminScreenHref("money", "hospital-payouts"),
                  },
                ]),
            {
              label: "Patients owe you",
              value: formatInr(patientsOwePaise),
              note: patientsOwePaise > 0 ? "Treated first, paying later" : "Nobody owes anything",
              accent: patientsOwePaise > 0 ? "bg-amber-500" : "bg-emerald-500",
              href: adminScreenHref("money", "owing"),
            },
            {
              label: "Paid, not used yet",
              value: formatInr(unusedPaidSessionsPaise),
              note: "Programme sessions still to give",
              accent: "bg-slate-300",
              href: adminScreenHref("sessions", "programmes", undefined, "all"),
            },
          ]}
        />
      </section>

      <SurfaceCard title="What came in over time" subtitle="After refunds, on the day of each session.">
        <TrendBarChart buckets={month.buckets} values={month.cameInByBucket} formatValue={formatInr} ariaLabel="What came in over time" />
      </SurfaceCard>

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
