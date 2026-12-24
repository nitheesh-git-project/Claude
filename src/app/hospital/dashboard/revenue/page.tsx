import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatInr as formatRupees } from "@/lib/formatMoney";

export const metadata: Metadata = {
  title: "Earnings",
};

export default async function Page() {
  const d = await loadHospitalDashboard("revenue");

  return (
    <HospitalDashboardShell data={d} title="Earnings" subtitle="What the patients you referred have paid, and your share of it.">
      <SurfaceCard
        id="revenue"
        title="Sessions and your share"
        info="card:earnings"
        icon="fa-chart-line"
        subtitle="Completed sessions for the patients you referred, and your share of each. A session keeps the rate that applied on the day it was delivered."
      >
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="bg-teal-50 rounded-xl p-3 text-center">
            <p className="text-sm text-slate-600">Your share</p>
            <p className="text-lg font-bold text-teal-700">
              {formatRupees(Math.round(d.hospitalCut * 100))}
            </p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 text-center">
            <p className="text-sm text-slate-600">Your current rate</p>
            <p className="text-lg font-bold text-slate-900">{d.sharePercent}%</p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 text-center">
            {/*
              "Sessions delivered", not "Paid Sessions". The figure counts
              completed sessions, because that is what a commission is earned
              on -- and the old word was wrong twice over: it included
              sessions paid for and not yet held, and excluded every session
              delivered on pay-later terms, which is never `paid`.
            */}
            <p className="text-sm text-slate-600">Sessions delivered</p>
            <p className="text-lg font-bold text-slate-900">
              {d.deliveredSessions.length}
            </p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 text-center">
            <p className="text-sm text-slate-600">Clinic&apos;s share</p>
            <p className="text-lg font-bold text-slate-900">
              {formatRupees(Math.round(d.companyCut * 100))}
            </p>
          </div>
        </div>

        {d.deliveredSessions.length === 0 ? (
          <EmptyState
            icon="fa-calendar-check"
            title="No sessions yet"
            body="Once a patient you referred completes a session, it appears here with your share of it."
          />
        ) : (
          // Completed sessions only, and never a way into the session
          // itself: a consultation is private to the patient and their
          // therapist, so a partner sees what was delivered and what it
          // earned them -- not the call link, not what is coming up.
          <ul className="space-y-2 text-sm">
            {d.deliveredSessions.map((s) => (
              <li
                key={s.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3"
              >
                <div className="min-w-0">
                  <p className="text-base font-bold text-slate-900 [overflow-wrap:anywhere]">
                    {d.patientMap.get(s.patientId)?.full_name ?? "Patient"}
                  </p>
                  <p className="flex flex-wrap gap-x-2 text-slate-500">
                    <span>{s.slotTime ? formatSlotTime(s.slotTime, s.timezone) : "Date not recorded"}</span>
                    {s.sessionCode && (
                      <span className="font-mono text-slate-500">{s.sessionCode}</span>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-base font-bold text-teal-700">{formatRupees(s.partnerCutPaise)}</p>
                  <p className="text-slate-500">
                    {s.sharePercent === null
                      ? "Rate not recorded"
                      : `${s.sharePercent}% of ${formatRupees(s.netPaise)}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SurfaceCard>
    </HospitalDashboardShell>
  );
}
