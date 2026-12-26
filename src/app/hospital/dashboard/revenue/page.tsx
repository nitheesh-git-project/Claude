import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import { HospitalPayments, HospitalSessions } from "@/components/hospital/HospitalEarnings";
import RequestPayoutButton from "@/components/RequestPayoutButton";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import TabSummary from "@/components/dashboard/TabSummary";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { describePayout } from "@/lib/therapistEarnings";

export const metadata: Metadata = {
  title: "Earnings",
};

export default async function Page() {
  const d = await loadHospitalDashboard("revenue");
  const { balance, openRequest } = d;

  return (
    <HospitalDashboardShell data={d} title="Earnings" subtitle="Your share of what the patients you referred have paid, and what the clinic has paid you.">
      {balance ? (
        <TabSummary
          testId="hospital-balance"
          eyebrow="To be paid to you"
          tone="hero"
          title={formatInr(balance.toPayPaise)}
          detail={
            balance.overpaidPaise > 0
              ? `Part of a session already paid to you was refunded to the patient. ${formatInr(balance.overpaidPaise)} comes off your next payment.`
              : balance.toPayPaise <= 0
                ? "Nothing to pay right now. Your share is added here as soon as a session is completed."
                : openRequest
                  ? `You asked for this on ${formatClinicDate(openRequest.at)}. The clinic has your request.`
                  : balance.takenBackPaise > 0
                    ? `From completed sessions, less ${formatInr(balance.takenBackPaise)} refunded on one already paid to you.`
                    : "Your share of completed sessions the clinic has not paid you for yet."
          }
          control={
            <RequestPayoutButton
              payee="hospital"
              owedPaise={balance.toPayPaise}
              requestStatus={openRequest ? "pending" : "none"}
            />
          }
          facts={[
            { label: "Earned so far", value: formatInr(balance.earnedPaise) },
            { label: "Paid so far", value: formatInr(balance.paidPaise), tone: "green" },
            { label: "Sessions delivered", value: String(d.deliveredSessions.length) },
            { label: "Your current rate", value: `${d.sharePercent}%` },
          ]}
        />
      ) : (
        <SurfaceCard title="To be paid to you" icon="fa-indian-rupee-sign" className="mb-6">
          <EmptyState
            icon="fa-triangle-exclamation"
            title="We couldn't load all of your earnings"
            body="We show nothing rather than a figure that may be wrong. What you are owed has not changed. Refresh the page to try again."
          />
        </SurfaceCard>
      )}

      <div className="space-y-6">
      {d.payments.length > 0 && (
        <SurfaceCard id="payments" title="Payments to you" icon="fa-money-bill-transfer" subtitle="What the clinic has paid you, newest first.">
          <HospitalPayments
            payments={d.payments.map((p) => ({
              id: p.id,
              amountPaise: p.amount_paise,
              via: describePayout(p.method, p.note),
              at: p.created_at,
            }))}
          />
        </SurfaceCard>
      )}

      <SurfaceCard
        id="revenue"
        title="Sessions and your share"
        info="card:earnings"
        icon="fa-chart-line"
        subtitle="Completed sessions for the patients you referred. Each keeps the rate that applied on its own day."
      >
        {d.deliveredSessions.length === 0 ? (
          <EmptyState
            icon="fa-calendar-check"
            title="No sessions yet"
            body="Once a patient you referred completes a session, it appears here with your share of it."
          />
        ) : (
          <>
            <HospitalSessions
              sessions={d.deliveredSessions.map((s) => ({
                id: s.id,
                patient: d.patientMap.get(s.patientId)?.full_name ?? "Patient",
                when: s.slotTime ? formatSlotTime(s.slotTime, s.timezone) : "Date not recorded",
                code: s.sessionCode,
                sharePaise: s.partnerCutPaise,
                working:
                  s.sharePercent === null ? "Rate not recorded" : `${s.sharePercent}% of ${formatInr(s.netPaise)}`,
                pay: balance?.payBySession.get(s.id) ?? null,
              }))}
            />
            <p className="mt-4 text-sm text-slate-600">
              The clinic&apos;s share of these sessions is {formatInr(d.companyCutPaise)}.
            </p>
          </>
        )}
      </SurfaceCard>
      </div>
    </HospitalDashboardShell>
  );
}
