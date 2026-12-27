import PayLaterWidget from "@/components/patient/PayLaterWidget";
import { paymentCheckWorkingDays } from "@/lib/clinicPromises";
import type { Metadata } from "next";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import ReceiptsSection from "@/components/ReceiptsSection";
import { buildPatientReceipts } from "@/lib/receipts";
import RedeemTrustedCodeCard from "@/components/patient/RedeemTrustedCodeCard";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readPayLaterEnabled } from "@/lib/payLaterSettingsServer";
import TabSummary from "@/components/dashboard/TabSummary";
import { paymentsSummary } from "@/lib/tabSummaries";
import { formatInr } from "@/lib/formatMoney";
import { formatClinicDate } from "@/lib/formatDateTime";

export const metadata: Metadata = {
  title: "Payments",
};

export default async function Page() {
  const d = await loadPatientDashboard("receipts");

  // A trusted-patient code is offered only while the clinic offers pay later
  // and this account is not on it already. Either read failing hides it.
  const showTrustedCode = await (async () => {
    try {
      const {
        data: { user },
      } = await (await createClient()).auth.getUser();
      if (!user) return false;
      const admin = createAdminClient();
      const [enabled, { data: me }] = await Promise.all([
        readPayLaterEnabled(admin),
        admin.from("profiles").select("pay_later_enabled, referred_by_hospital_id").eq("id", user.id).maybeSingle(),
      ]);
      return enabled && !!me && me.pay_later_enabled === false && !me.referred_by_hospital_id;
    } catch {
      return false;
    }
  })();

  // Confirmed pay-later payments are receipts too -- "Payment received" the
  // day the clinic confirms it, listing the sessions it closed. They were
  // built for and never passed in, so a patient who paid ahead of a session
  // had no receipt at all. A session a payment closed carries that payment's
  // id, so it is listed inside it rather than a second time.
  const settledBy = d.payLater?.settledBy ?? {};
  const receipts = buildPatientReceipts(
    (d.appointments ?? []).map((a) => (settledBy[a.id] ? { ...a, pay_later_payment_id: settledBy[a.id] } : a)),
    d.allPackagePurchases ?? [],
    d.paymentFailures ?? [],
    d.categoryTitleMap,
    d.payLater?.settlements ?? []
  );
  const summary = paymentsSummary(receipts);

  return (
    <PatientDashboardShell data={d} title="Payments" subtitle="Every payment, refund and failed attempt on your account.">
      <TabSummary
        testId="payments-summary"
        eyebrow="Last payment"
        title={
          summary.latest ? (summary.latest.amountPaise > 0 ? formatInr(summary.latest.amountPaise) : "Nothing to pay") : "No payments yet"
        }
        detail={
          summary.latest
            ? `${summary.latest.title} · ${formatClinicDate(summary.latest.date)}`
            : "Receipts appear here once you make a payment."
        }
      >
        {/* The list under it counts the payments. Only what a patient might
            worry about is said here, and only when there is some of it. */}
        {(summary.refunds > 0 || summary.failed > 0) && (
          <p className="mt-3 text-base font-semibold text-slate-800">
            {[
              summary.refunds > 0 ? `${summary.refunds} ${summary.refunds === 1 ? "refund" : "refunds"}` : null,
              summary.failed > 0 ? `${summary.failed} ${summary.failed === 1 ? "payment that" : "payments that"} didn't go through` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <p className="mt-3 flex items-start gap-2 text-sm text-slate-600">
          <i aria-hidden className="fa-solid fa-lock mt-1 text-[13px]" />
          Card and UPI details are entered with Razorpay, never stored by the clinic.
        </p>
      </TabSummary>
      {showTrustedCode && (
        <div className="mt-8">
          <RedeemTrustedCodeCard />
        </div>
      )}
      {/* Completed sessions that are still owed. Receipts list what was paid,
          so a delivered pay-later session nobody had settled yet appeared
          nowhere on this screen. Absent when nothing is owed. */}
      {d.payLater && (
        <div id="owed" className="mt-8">
          <PayLaterWidget
            owedPaise={d.payLater.owedPaise}
            sessions={d.payLater.sessions}
            unallocatedPaise={d.payLater.unallocatedPaise}
            pendingDeclaration={d.payLater.pendingDeclaration}
            lastRejection={d.payLater.lastRejection}
            upcoming={d.payLater.upcoming}
            razorpayKeyId={process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? null}
            // No settings column yet: the default promise (clinicPromises.ts).
            paymentCheckDays={paymentCheckWorkingDays()}
          />
        </div>
      )}
      {/* None yet: the summary has said so, and an empty list under it would
          only say it again. */}
      {receipts.length > 0 && (
        <div id="receipts" className="mt-8">
          <ReceiptsSection
            receipts={receipts}
            sessionCodeByAppointmentId={Object.fromEntries(
              d.appointments.map((a) => [a.id, a.session_code])
            )}
          />
        </div>
      )}
    </PatientDashboardShell>
  );
}
