"use client";

import ProgressLink from "@/components/system/ProgressLink";
import { adminScreenHref } from "@/lib/adminNav";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import CopyText from "@/components/system/CopyText";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import Modal from "@/components/admin/Modal";
import {
  buildPatientTransactions,
  computePatientPaymentSummary,
  buildTherapistPayoutTransactions,
  computeTherapistPayoutHistorySummary,
  type PaymentAppointment,
  type PackagePurchase,
  type PatientTransaction,
  type SettlementPayment,
  type TherapistPayoutTransaction,
} from "@/lib/paymentHistory";
import {
  buildPatientReceipts,
  buildTherapistPayoutReceipts,
  receiptReferences,
  type PatientReceipt,
  type PayoutReceipt,
  type BookingReceiptStage,
  type PaymentFailureRow,
  type PayoutBatchRow,
} from "@/lib/receipts";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import { programmeQueryMatches, type ProgrammeTag } from "@/lib/programmeId";
import { formatSlotTime } from "@/lib/formatSlotTime";
import type { CsvColumn } from "@/lib/csvExport";
import DataExportButtons from "@/components/admin/DataExportButtons";
import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import DateField from "@/components/system/DateField";
import { formatRupees } from "@/lib/formatMoney";
import { formatClinicDateTimeWithZone } from "@/lib/formatDateTime";
import { refundsFor, type PaymentRefunds } from "@/lib/paymentRefunds";

type Patient = { id: string; full_name: string | null; code?: string | null };
type Therapist = { id: string; full_name: string | null; code?: string | null };
type Category = { id: string; title: string };

function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

// Pinned to Asia/Kolkata -- this tab's summary tables (unlike its Modals,
// which only ever mount after a client click) are part of the initial
// render, going through a real SSR pass and then hydration. An unpinned
// zone renders using the Node server's TZ first and the admin's browser TZ
// second, which mismatch on any host that doesn't run in IST -- the same
// hydration-mismatch class of bug already fixed elsewhere in this codebase
// (AdminMetricsTab, AdminRosterTab, AdminCalendarTab).
function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

const RECEIPT_STAGE_LABEL: Record<BookingReceiptStage, string> = {
  payment_confirmed: "Payment Confirmed",
  service_completed: "Service Completed",
  cancelled: "Cancelled",
  refunded: "Refunded",
  refund_failed: "Refund Failed",
};

const RECEIPT_TYPE_OPTIONS = [
  "Payment Confirmed",
  "Service Completed",
  "Cancelled",
  "Refunded",
  "Refund Failed",
  "Payment Failed",
  "Payout",
] as const;

type AdminReceiptRow = {
  key: string;
  date: string;
  personId: string;
  personRole: "patient" | "therapist";
  personName: string;
  typeLabel: string;
  amountPaise: number | null;
  detail: PatientReceipt | PayoutReceipt;
  // null for payout receipts -- a single settlement batch can cover many
  // sessions, so there's no one session_code that fits (see each session's
  // own code inside the payout detail modal instead).
  sessionCode: string | null;
  /** The programme the money was for (PED_PKG001-2/6): the purchase itself,
   *  or the programme a session was drawn from. */
  programme: ProgrammeTag | null;
  /** Refunds against this row's Razorpay payment, null where there is no
   *  payment to refund (a payout, a failed attempt, a package-covered visit). */
  refunds: PaymentRefunds | null;
};

/** The Refunded column: what went back, what is still on its way, or a
 *  failed attempt. A dash when nothing was refunded. */
function RefundedCell({ refunds }: { refunds: PaymentRefunds | null }) {
  if (!refunds || (refunds.refundedPaise === 0 && refunds.inProgressPaise === 0 && !refunds.failed)) {
    return <span className="text-slate-400">-</span>;
  }
  return (
    <span className="flex flex-col items-end gap-0.5">
      {refunds.refundedPaise > 0 && (
        <span className="font-semibold text-amber-700">−{formatInr(refunds.refundedPaise)}</span>
      )}
      {refunds.inProgressPaise > 0 && (
        <span className="text-[11px] text-slate-500">{formatInr(refunds.inProgressPaise)} on its way</span>
      )}
      {refunds.failed && (
        // The bank turned it down and the patient has not been paid back.
        // Money -> Refunds holds the row with the steps for it.
        <ProgressLink
          href={adminScreenHref("money", "transactions", undefined, "refunds")}
          className="text-[11px] font-semibold text-red-700 underline decoration-red-300 underline-offset-2 hover:text-red-800"
        >
          Refund failed - what to do
        </ProgressLink>
      )}
    </span>
  );
}

function PatientTransactionTable({
  transactions,
  programmeTagsByPurchase,
  refundsByPaymentId,
}: {
  transactions: PatientTransaction[];
  programmeTagsByPurchase: Record<string, ProgrammeTag>;
  refundsByPaymentId: Map<string, PaymentRefunds>;
}) {
  if (transactions.length === 0) {
    return (
      <EmptyState
        icon="fa-receipt"
        title="No payments yet"
        body="Every completed, refunded and failed payment attempt lands here."
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="pb-2 pr-3 font-semibold">Date</th>
            <th className="pb-2 pr-3 font-semibold">Session ID</th>
            <th className="pb-2 pr-3 font-semibold">Transaction ID</th>
            <th className="pb-2 pr-3 font-semibold">Mode of Payment</th>
            <th className="pb-2 pr-3 font-semibold text-right">Amount</th>
            <th className="pb-2 pr-3 font-semibold text-right">Refunded</th>
            <th className="pb-2 pr-3 font-semibold">Session / Purpose</th>
            <th className="pb-2 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <tr key={t.id} className="border-b border-slate-100">
              <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap">{formatDateTime(t.date)}</td>
              <td className="py-2.5 pr-3 text-slate-500 font-mono">
                {t.sessionCode ??
                  (t.packagePurchaseId && programmeTagsByPurchase[t.packagePurchaseId] ? (
                    <ProgrammeIdChip tag={programmeTagsByPurchase[t.packagePurchaseId]} size="xs" />
                  ) : (
                    "-"
                  ))}
              </td>
              <td className="py-2.5 pr-3 text-slate-500">
                {t.transactionId ? <CopyText value={t.transactionId} label="Copy payment ID" /> : "-"}
              </td>
              <td className="py-2.5 pr-3 text-slate-700">{t.modeOfPayment}</td>
              <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">{formatInr(t.amountPaise)}</td>
              <td className="py-2.5 pr-3 text-right">
                <RefundedCell
                  refunds={t.transactionId ? refundsFor(refundsByPaymentId, t.transactionId) : null}
                />
              </td>
              <td className="py-2.5 pr-3 text-slate-700">{t.purpose}</td>
              <td className="py-2.5">
                <span className="font-semibold text-green-700 bg-green-50 px-2.5 py-1 rounded-full">
                  {t.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TherapistTransactionTable({ transactions }: { transactions: TherapistPayoutTransaction[] }) {
  if (transactions.length === 0) {
    return (
      <EmptyState
        icon="fa-money-bill-transfer"
        title="No payouts settled yet"
        body={"Once you settle a therapist’s earnings, the batch appears here."}
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="pb-2 pr-3 font-semibold">Date</th>
            <th className="pb-2 pr-3 font-semibold">Session ID</th>
            <th className="pb-2 pr-3 font-semibold">Method</th>
            <th className="pb-2 pr-3 font-semibold text-right">Amount</th>
            <th className="pb-2 pr-3 font-semibold">Session / Purpose</th>
            <th className="pb-2 pr-3 font-semibold">Note</th>
            <th className="pb-2 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <tr key={t.id} className="border-b border-slate-100">
              <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap">{formatDateTime(t.date)}</td>
              <td className="py-2.5 pr-3 text-slate-500 font-mono">{t.sessionCode ?? "-"}</td>
              <td className="py-2.5 pr-3 text-slate-700">{t.method}</td>
              <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">{formatInr(t.amountPaise)}</td>
              <td className="py-2.5 pr-3 text-slate-700">{t.purpose}</td>
              <td className="py-2.5 pr-3 text-slate-500">{t.note ?? "-"}</td>
              <td className="py-2.5">
                <span className="font-semibold text-green-700 bg-green-50 px-2.5 py-1 rounded-full">
                  {t.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminPaymentHistoryTab({
  patients,
  therapists,
  appointments: appointmentRows,
  packagePurchases,
  paymentFailures,
  payoutBatches,
  categories,
  settlements = [],
  settledBy = {},
  settlementsUnreadable = false,
  programmeTagsByPurchase = {},
  programmeTagsByAppointment = {},
  refundsByPaymentId = {},
  refundRecordsUnreadable = false,
}: {
  patients: Patient[];
  therapists: Therapist[];
  appointments: PaymentAppointment[];
  packagePurchases: PackagePurchase[];
  paymentFailures: PaymentFailureRow[];
  payoutBatches: PayoutBatchRow[];
  categories: Category[];
  /** Confirmed pay-later payments, with whose they are. Money in the day each
   *  was confirmed, and a receipt of its own. */
  settlements?: (SettlementPayment & { patient_id: string })[];
  /** appointment id -> the payment that closed it, so it is not counted twice. */
  settledBy?: Record<string, string>;
  /** The payments could not be read: Money in then leaves them out and says so. */
  settlementsUnreadable?: boolean;
  /** Programme IDs with progress, so a row tied to a programme names it. */
  programmeTagsByPurchase?: Record<string, ProgrammeTag>;
  programmeTagsByAppointment?: Record<string, ProgrammeTag>;
  /** Everything refunded against each Razorpay payment (paymentRefunds.ts). */
  refundsByPaymentId?: Record<string, PaymentRefunds>;
  /** The refund records could not be read: the column then shows only what
   *  each session itself records, and says so. */
  refundRecordsUnreadable?: boolean;
}) {
  const refundMap = useMemo(() => new Map(Object.entries(refundsByPaymentId)), [refundsByPaymentId]);
  // Each session a pay-later payment closed carries that payment's id, so the
  // money is counted once -- as the payment, the day it arrived.
  const appointments = useMemo(
    () =>
      appointmentRows.map((a) =>
        settledBy[a.id] ? { ...a, pay_later_payment_id: settledBy[a.id] } : a
      ),
    [appointmentRows, settledBy]
  );
  const [openPatientId, setOpenPatientId] = useState<string | null>(null);
  const [openTherapistId, setOpenTherapistId] = useState<string | null>(null);
  const [receiptPersonFilter, setReceiptPersonFilter] = useState<string>("all");
  const [receiptTypeFilter, setReceiptTypeFilter] = useState<string>("all");
  const [receiptFromDate, setReceiptFromDate] = useState<string>("");
  const [receiptToDate, setReceiptToDate] = useState<string>("");
  const [receiptSessionCodeFilter, setReceiptSessionCodeFilter] = useState<string>("");
  const [openReceipt, setOpenReceipt] = useState<AdminReceiptRow | null>(null);

  // A deep link from the top search (`?view=ref:pay_...`): the list narrows
  // to that payment, every other filter cleared so nothing hides it. Applied
  // during render, the same way the sessions list applies its presets, so
  // the screen paints already filtered.
  const viewParam = useSearchParams().get("view");
  const [appliedView, setAppliedView] = useState<string | null>(null);
  if (viewParam !== appliedView) {
    setAppliedView(viewParam);
    if (viewParam?.startsWith("ref:")) {
      setReceiptPersonFilter("all");
      setReceiptTypeFilter("all");
      setReceiptFromDate("");
      setReceiptToDate("");
      setReceiptSessionCodeFilter(viewParam.slice("ref:".length));
    }
  }

  const categoryTitleById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.title])),
    [categories]
  );
  const sessionCodeByAppointmentId = useMemo(
    () => new Map(appointments.map((a) => [a.id, a.session_code ?? null])),
    [appointments]
  );
  const patientNameById = useMemo(
    () => new Map(patients.map((p) => [p.id, p.full_name ?? "Unknown"])),
    [patients]
  );

  const patientRows = patients
    .map((p) => {
      const transactions = buildPatientTransactions(
        appointments.filter((a) => a.patient_id === p.id),
        packagePurchases.filter((pp) => pp.patient_id === p.id),
        categoryTitleById,
        settlements.filter((st) => st.patient_id === p.id)
      );
      const summary = computePatientPaymentSummary(p.id, transactions);
      return { patient: p, transactions, summary };
    })
    .sort((a, b) => b.summary.totalSpentPaise - a.summary.totalSpentPaise);

  const therapistRows = therapists
    .map((t) => {
      const transactions = buildTherapistPayoutTransactions(
        appointments.filter((a) => a.therapist_id === t.id),
        patientNameById
      );
      const summary = computeTherapistPayoutHistorySummary(t.id, transactions);
      return { therapist: t, transactions, summary };
    })
    .sort((a, b) => b.summary.totalPaidOutPaise - a.summary.totalPaidOutPaise);

  const openPatient = patientRows.find((r) => r.patient.id === openPatientId);
  const openTherapist = therapistRows.find((r) => r.therapist.id === openTherapistId);

  const totalPatientSpendPaise = patientRows.reduce((sum, r) => sum + r.summary.totalSpentPaise, 0);
  const totalTherapistPaidOutPaise = therapistRows.reduce((sum, r) => sum + r.summary.totalPaidOutPaise, 0);

  const allReceiptRows: AdminReceiptRow[] = useMemo(() => {
    const rows: AdminReceiptRow[] = [];
    for (const p of patients) {
      const receipts = buildPatientReceipts(
        appointments.filter((a) => a.patient_id === p.id),
        packagePurchases.filter((pp) => pp.patient_id === p.id),
        paymentFailures.filter((f) => f.patient_id === p.id),
        categoryTitleById,
        settlements.filter((st) => st.patient_id === p.id)
      );
      for (const r of receipts) {
        rows.push({
          key: `patient-${r.kind}-${r.id}`,
          date: r.date,
          personId: p.id,
          personRole: "patient",
          personName: p.full_name ?? "Unknown",
          typeLabel:
            r.kind === "booking"
              ? RECEIPT_STAGE_LABEL[r.stage]
              : r.kind === "settlement"
                ? "Payment Received"
                : "Payment Failed",
          amountPaise: r.kind === "booking" ? (r.isPackageCovered ? null : r.amountPaise) : r.amountPaise,
          detail: r,
          refunds:
            r.kind === "booking" && !r.isPackageCovered && r.transactionId
              ? refundsFor(refundMap, r.transactionId)
              : null,
          // A settlement covers several sessions, so it has no single one to
          // name. They are listed inside its own detail instead.
          sessionCode:
            r.kind !== "settlement" && r.appointmentId
              ? sessionCodeByAppointmentId.get(r.appointmentId) ?? null
              : null,
          programme:
            r.kind === "settlement"
              ? null
              : (r.packagePurchaseId ? programmeTagsByPurchase[r.packagePurchaseId] : undefined) ??
                (r.appointmentId ? programmeTagsByAppointment[r.appointmentId] : undefined) ??
                null,
        });
      }
    }
    for (const t of therapists) {
      const receipts = buildTherapistPayoutReceipts(
        payoutBatches.filter((b) => b.therapist_id === t.id),
        appointments.filter((a) => a.therapist_id === t.id),
        patientNameById
      );
      for (const r of receipts) {
        rows.push({
          key: `therapist-payout-${r.id}`,
          date: r.settledAt,
          personId: t.id,
          personRole: "therapist",
          personName: t.full_name ?? "Unknown",
          typeLabel: "Payout",
          amountPaise: r.amountPaise,
          detail: r,
          sessionCode: null,
          programme: null,
          refunds: null,
        });
      }
    }
    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [
    patients,
    therapists,
    appointments,
    packagePurchases,
    paymentFailures,
    payoutBatches,
    settlements,
    categoryTitleById,
    patientNameById,
    sessionCodeByAppointmentId,
    programmeTagsByPurchase,
    programmeTagsByAppointment,
    refundMap,
  ]);

  // Parsed with an explicit +05:30 offset, same reasoning as
  // AdminMetricsTab's own date-range filter -- a fixed zone (not the
  // runtime's local one) avoids an SSR/hydration mismatch, and IST
  // specifically (not just any fixed zone) matches every other date
  // boundary on this dashboard.
  const receiptFromMs = receiptFromDate
    ? new Date(receiptFromDate + "T00:00:00+05:30").getTime()
    : null;
  const receiptToMs = receiptToDate
    ? new Date(receiptToDate + "T00:00:00+05:30").getTime() + 86_400_000
    : null;

  const trimmedReceiptSessionCodeFilter = receiptSessionCodeFilter.trim().toLowerCase();
  const filteredReceiptRows = allReceiptRows.filter((r) => {
    if (receiptPersonFilter !== "all") {
      const [role, id] = receiptPersonFilter.split(":");
      if (r.personRole !== role || r.personId !== id) return false;
    }
    if (receiptTypeFilter !== "all" && r.typeLabel !== receiptTypeFilter) return false;
    // One box for every reference: a session ID, a programme ID (new or old
    // code, with or without its progress), or a Razorpay payment or order
    // ID -- pasted from a Razorpay email, it finds who paid and for what.
    if (
      trimmedReceiptSessionCodeFilter &&
      !(r.sessionCode ?? "").toLowerCase().includes(trimmedReceiptSessionCodeFilter) &&
      !(r.personRole === "patient" &&
        receiptReferences(r.detail as PatientReceipt).some((ref) =>
          ref.toLowerCase().includes(trimmedReceiptSessionCodeFilter)
        )) &&
      !(r.programme && programmeQueryMatches(receiptSessionCodeFilter, [r.programme.code, ...r.programme.otherCodes]))
    )
      return false;
    const ms = new Date(r.date).getTime();
    if (receiptFromMs !== null && ms < receiptFromMs) return false;
    if (receiptToMs !== null && ms >= receiptToMs) return false;
    return true;
  });


  // Three lists on one screen, three pagers -- each remembers its own size,
  // since wanting 50 receipts on screen says nothing about wanting 50
  // patients. Every export still runs over the full filtered set.
  const { rows: patientPageRows, pager: patientPager } = usePagedList(patientRows, {
    storageKey: "admin-payments-patients",
  });
  const { rows: therapistPageRows, pager: therapistPager } = usePagedList(therapistRows, {
    storageKey: "admin-payments-therapists",
  });
  const { rows: receiptPageRows, pager: receiptPager } = usePagedList(filteredReceiptRows, {
    storageKey: "admin-payments-receipts",
  });

  // Column definitions, not pre-built strings: DataExportButtons builds
  // both the CSV and the PDF from these, so the two downloads can never
  // describe different tables.
  const patientHistoryColumns: CsvColumn<(typeof patientRows)[number]>[] = [
    { header: "Patient ID", value: (r) => r.patient.code ?? "" },
    { header: "Patient Name", value: (r) => r.patient.full_name ?? "Unknown" },
    { header: "Total Spent (INR)", value: (r) => r.summary.totalSpentPaise / 100 },
    { header: "Last Payment", value: (r) => r.summary.lastPaymentAt ?? "" },
  ];

  const therapistHistoryColumns: CsvColumn<(typeof therapistRows)[number]>[] = [
    { header: "Therapist ID", value: (r) => r.therapist.code ?? "" },
    { header: "Therapist Name", value: (r) => r.therapist.full_name ?? "Unknown" },
    { header: "Total Paid Out (INR)", value: (r) => r.summary.totalPaidOutPaise / 100 },
    { header: "Last Payout", value: (r) => r.summary.lastPayoutAt ?? "" },
  ];

  const receiptsColumns = useMemo<CsvColumn<(typeof filteredReceiptRows)[number]>[]>(
    () =>
      [
        { header: "Date", value: (r) => r.date },
        { header: "Session ID", value: (r) => r.sessionCode ?? "" },
        { header: "Programme", value: (r) => r.programme?.display ?? "" },
        { header: "Who", value: (r) => r.personName },
        { header: "Role", value: (r) => r.personRole },
        { header: "Type", value: (r) => r.typeLabel },
        { header: "Amount (INR)", value: (r) => (r.amountPaise !== null ? r.amountPaise / 100 : "") },
        { header: "Refunded (INR)", value: (r) => (r.refunds ? r.refunds.refundedPaise / 100 : "") },
      ],
    []
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
          <h2 className="font-display font-bold text-lg text-slate-800">Money in - from patients</h2>
          <div className="flex items-center gap-3">
            <p className="text-xs text-slate-500">
              Money in, all-time: <strong className="text-teal-700">{formatInr(totalPatientSpendPaise)}</strong>
              {settlementsUnreadable && (
                <span className="ml-1 text-amber-700">
                  (pay-later payments could not be read, so they are left out)
                </span>
              )}
            </p>
            <DataExportButtons
              filename="patient-payment-history"
              title="Money in - from patients"
              subtitle="Every successful session payment, package purchase and confirmed pay-later payment, per patient. All-time."
              rows={patientRows}
              columns={patientHistoryColumns}
            />
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mb-4">
          Every successful session payment and package purchase, per patient. Sessions covered by an
          already-paid package aren&apos;t counted again here - the package purchase itself is the real
          transaction.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="pb-2 pr-3 font-semibold">Patient ID</th>
                <th className="pb-2 pr-3 font-semibold">Patient Name</th>
                <th className="pb-2 pr-3 font-semibold text-right">Total Spent</th>
                <th className="pb-2 pr-3 font-semibold">Last Payment</th>
                <th className="pb-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {patientPageRows.map(({ patient, summary }) => (
                <tr key={patient.id} className="border-b border-slate-100">
                  <td className="py-2.5 pr-3 text-slate-500 font-mono">{patient.code ?? "-"}</td>
                  <td className="py-2.5 pr-3 font-bold text-slate-900">{patient.full_name ?? "Unknown"}</td>
                  <td className="py-2.5 pr-3 text-right text-slate-700">{formatInr(summary.totalSpentPaise)}</td>
                  <td className="py-2.5 pr-3 text-slate-700">
                    {summary.lastPaymentAt ? formatDateTime(summary.lastPaymentAt) : "-"}
                  </td>
                  <td className="py-2.5">
                    <button
                      onClick={() => setOpenPatientId(patient.id)}
                      disabled={summary.transactionCount === 0}
                      className="text-teal-700 font-semibold hover:underline disabled:text-slate-300 disabled:no-underline disabled:cursor-not-allowed"
                    >
                      View History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {patientRows.length === 0 ? (
          <EmptyState icon="fa-user-injured" title="No patients yet" body="Patients appear here as soon as they register or are referred." />
        ) : (
          <ListPager pager={patientPager} noun="patient" />
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
          <h2 className="font-display font-bold text-lg text-slate-800">Money out - to therapists</h2>
          <div className="flex items-center gap-3">
            <p className="text-xs text-slate-500">
              Money out, all-time: <strong className="text-teal-700">{formatInr(totalTherapistPaidOutPaise)}</strong>
            </p>
            <DataExportButtons
              filename="therapist-payment-history"
              title="Money out - to therapists"
              subtitle="Every payout settlement an admin has recorded for a therapist. All-time."
              rows={therapistRows}
              columns={therapistHistoryColumns}
            />
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mb-4">
          Every payout settlement an admin has recorded for a therapist. These are admin-recorded
          cash/online record-keeping entries, not payment-gateway charges - see the Payouts tab for
          what&apos;s currently still owed.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="pb-2 pr-3 font-semibold">Therapist ID</th>
                <th className="pb-2 pr-3 font-semibold">Therapist Name</th>
                <th className="pb-2 pr-3 font-semibold text-right">Total Paid Out</th>
                <th className="pb-2 pr-3 font-semibold">Last Payout</th>
                <th className="pb-2 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {therapistPageRows.map(({ therapist, summary }) => (
                <tr key={therapist.id} className="border-b border-slate-100">
                  <td className="py-2.5 pr-3 text-slate-500 font-mono">{therapist.code ?? "-"}</td>
                  <td className="py-2.5 pr-3 font-bold text-slate-900">{therapist.full_name ?? "Unknown"}</td>
                  <td className="py-2.5 pr-3 text-right text-slate-700">{formatInr(summary.totalPaidOutPaise)}</td>
                  <td className="py-2.5 pr-3 text-slate-700">
                    {summary.lastPayoutAt ? formatDateTime(summary.lastPayoutAt) : "-"}
                  </td>
                  <td className="py-2.5">
                    <button
                      onClick={() => setOpenTherapistId(therapist.id)}
                      disabled={summary.transactionCount === 0}
                      className="text-teal-700 font-semibold hover:underline disabled:text-slate-300 disabled:no-underline disabled:cursor-not-allowed"
                    >
                      View History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {therapistRows.length === 0 ? (
          <EmptyState icon="fa-user-doctor" title="No therapists yet" body="Approved therapists appear here once a payout has been settled for them." />
        ) : (
          <ListPager pager={therapistPager} noun="therapist" />
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
          <h2 className="font-display font-bold text-lg text-slate-800">Receipts</h2>
          <DataExportButtons
            filename="receipts"
            title="Receipts"
            subtitle="Patient payments, completed sessions, failed payment attempts and therapist payouts, with the filters in view applied."
            rows={filteredReceiptRows}
            columns={receiptsColumns}
          />
        </div>
        <p className="text-[11px] text-slate-500 mb-4">
          Every receipt generated on the platform - patient payments, completed sessions, failed
          payment attempts, and therapist payouts - in one filterable log. The download reflects
          whatever filters are currently applied below.
        </p>

        <div className="flex items-center gap-3 flex-wrap mb-4">
          <select
            aria-label="Filter by patient or therapist"
            value={receiptPersonFilter}
            onChange={(e) => setReceiptPersonFilter(e.target.value)}
            className="p-2 rounded-lg border border-slate-300 text-xs"
          >
            <option value="all">All Patients &amp; Therapists</option>
            <optgroup label="Patients">
              {patients.map((p) => (
                <option key={p.id} value={`patient:${p.id}`}>
                  {p.full_name ?? "Unknown"}
                </option>
              ))}
            </optgroup>
            <optgroup label="Therapists">
              {therapists.map((t) => (
                <option key={t.id} value={`therapist:${t.id}`}>
                  {t.full_name ?? "Unknown"}
                </option>
              ))}
            </optgroup>
          </select>

          <select
            aria-label="Filter by receipt type"
            value={receiptTypeFilter}
            onChange={(e) => setReceiptTypeFilter(e.target.value)}
            className="p-2 rounded-lg border border-slate-300 text-xs"
          >
            <option value="all">All Types</option>
            {RECEIPT_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <DateField
            value={receiptFromDate}
            onChange={setReceiptFromDate}
            ariaLabel="From date"
            className="w-36"
          />
          <span className="text-slate-500 text-xs">to</span>
          <DateField
            value={receiptToDate}
            onChange={setReceiptToDate}
            ariaLabel="To date"
            className="w-36"
          />

          <input
            aria-label="Filter by session, programme or payment ID"
            type="search"
            value={receiptSessionCodeFilter}
            onChange={(e) => setReceiptSessionCodeFilter(e.target.value)}
            placeholder="Session, programme or payment ID (pay_...)"
            className="p-2 rounded-lg border border-slate-300 text-xs font-mono w-full sm:w-72"
          />

          {(receiptPersonFilter !== "all" ||
            receiptTypeFilter !== "all" ||
            receiptFromDate ||
            receiptToDate ||
            receiptSessionCodeFilter) && (
            <button
              onClick={() => {
                setReceiptPersonFilter("all");
                setReceiptTypeFilter("all");
                setReceiptFromDate("");
                setReceiptToDate("");
                setReceiptSessionCodeFilter("");
              }}
              className="text-slate-500 hover:text-slate-700 text-xs font-semibold"
            >
              Clear filters
            </button>
          )}
        </div>

        {refundRecordsUnreadable && (
          <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
            We couldn&apos;t read Razorpay&apos;s refund records just now, so the Refunded column shows
            only what each session records. Refresh the page to try again.
          </p>
        )}
        {filteredReceiptRows.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            {allReceiptRows.length === 0 ? "No receipts yet." : "No receipts match these filters."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="pb-2 pr-3 font-semibold">Date</th>
                  <th className="pb-2 pr-3 font-semibold">Session ID</th>
                  <th className="pb-2 pr-3 font-semibold">Who</th>
                  <th className="pb-2 pr-3 font-semibold">Type</th>
                  <th className="pb-2 pr-3 font-semibold text-right">Amount</th>
                  <th className="pb-2 pr-3 font-semibold text-right">Refunded</th>
                  <th className="pb-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {receiptPageRows.map((r) => (
                  <tr key={r.key} className="border-b border-slate-100">
                    <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap">
                      {formatDateTime(r.date)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-500 font-mono">
                      {r.sessionCode ?? (r.programme ? null : "-")}
                      {r.programme && (
                        <span className={r.sessionCode ? "mt-1 flex" : "flex"}>
                          <ProgrammeIdChip tag={r.programme} size="xs" />
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold text-slate-900">{r.personName}</span>
                      <span className="text-slate-500 capitalize"> · {r.personRole}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-semibold px-2.5 py-1 rounded-full ${
                          r.typeLabel === "Payment Failed" || r.typeLabel === "Refund Failed"
                            ? "text-red-700 bg-red-50"
                            : r.typeLabel === "Payout"
                            ? "text-teal-700 bg-teal-50"
                            : "text-slate-600 bg-slate-100"
                        }`}
                      >
                        {r.typeLabel}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                      {r.amountPaise === null ? "-" : formatInr(r.amountPaise)}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      <RefundedCell refunds={r.refunds} />
                    </td>
                    <td className="py-2.5">
                      <button
                        onClick={() => setOpenReceipt(r)}
                        className="text-teal-700 font-semibold hover:underline"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ListPager pager={receiptPager} noun="receipt" />
          </div>
        )}
      </div>

      {openPatient && (
        <Modal
          title={`Payment History: ${openPatient.patient.full_name ?? "Unknown"}`}
          subtitle={`${openPatient.transactions.length} transaction${openPatient.transactions.length === 1 ? "" : "s"} · Total spent ${formatInr(openPatient.summary.totalSpentPaise)}`}
          onClose={() => setOpenPatientId(null)}
        >
          <PatientTransactionTable
            transactions={openPatient.transactions}
            programmeTagsByPurchase={programmeTagsByPurchase}
            refundsByPaymentId={refundMap}
          />
        </Modal>
      )}

      {openTherapist && (
        <Modal
          title={`Payout History: ${openTherapist.therapist.full_name ?? "Unknown"}`}
          subtitle={`${openTherapist.transactions.length} settlement${openTherapist.transactions.length === 1 ? "" : "s"} · Total paid out ${formatInr(openTherapist.summary.totalPaidOutPaise)}`}
          onClose={() => setOpenTherapistId(null)}
        >
          <TherapistTransactionTable transactions={openTherapist.transactions} />
        </Modal>
      )}

      {openReceipt && (
        <Modal
          title={`${openReceipt.personName} - ${openReceipt.typeLabel}`}
          subtitle={formatDateTime(openReceipt.date)}
          onClose={() => setOpenReceipt(null)}
        >
          <ReceiptDetail row={openReceipt} />
        </Modal>
      )}
    </div>
  );
}

const REFUND_STATUS_LABEL = {
  processed: "Refunded",
  in_progress: "On its way",
  failed: "Failed",
} as const;

/** The refund part of a payment's card: each refund on its own line, then
 *  what the clinic kept. Nothing at all when nothing was refunded. */
function RefundLines({ refunds, paidPaise }: { refunds: PaymentRefunds; paidPaise: number }) {
  if (refunds.lines.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3" data-testid="receipt-refunds">
      <p className="font-semibold text-slate-700">Refunds</p>
      {refunds.lines.map((l, i) => (
        <div key={l.refundId ?? i} className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <span
              className={`font-semibold ${
                l.status === "failed" ? "text-red-700" : l.status === "in_progress" ? "text-slate-600" : "text-amber-700"
              }`}
            >
              {REFUND_STATUS_LABEL[l.status]}
              {l.madeOn === "razorpay" ? " · on the Razorpay website" : l.madeOn === "app" ? " · in the app" : ""}
            </span>
            <span className="font-semibold text-slate-800">
              {l.amountPaise !== null ? formatInr(l.amountPaise) : "-"}
            </span>
          </div>
          {(l.refundId || l.at) && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-slate-500">
              {l.refundId ? (
                <CopyText value={l.refundId} label="Copy refund ID" className="text-slate-600" />
              ) : (
                <span />
              )}
              {l.at && <span>{formatClinicDateTimeWithZone(l.at)}</span>}
            </div>
          )}
        </div>
      ))}
      <div className="flex items-center justify-between">
        <span className="text-slate-500">Kept after refunds</span>
        <span className="font-semibold text-slate-800">
          {formatInr(Math.max(0, paidPaise - refunds.refundedPaise))}
        </span>
      </div>
    </div>
  );
}

function ReceiptDetail({ row }: { row: AdminReceiptRow }) {
  const { detail } = row;

  if (detail.kind === "booking") {
    return (
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Session / Purpose</span>
          <span className="font-semibold text-slate-800">{detail.title}</span>
        </div>
        {detail.slotTime && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Session Time</span>
            <span className="font-semibold text-slate-800">
              {formatSlotTime(detail.slotTime, detail.slotTimezone)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Amount</span>
          <span className="font-semibold text-slate-800">
            {detail.isPackageCovered ? "Covered by package" : formatInr(detail.amountPaise)}
          </span>
        </div>
        {detail.transactionId && (
          <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 text-slate-500">Razorpay payment ID</span>
            <CopyText value={detail.transactionId} label="Copy payment ID" className="justify-end text-right text-slate-700" />
          </div>
        )}
        {row.refunds && <RefundLines refunds={row.refunds} paidPaise={detail.amountPaise} />}
      </div>
    );
  }

  if (detail.kind === "payment_failed") {
    return (
      <div className="space-y-3 text-xs">
        {detail.amountPaise !== null && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Amount Attempted</span>
            <span className="font-semibold text-slate-800">{formatInr(detail.amountPaise)}</span>
          </div>
        )}
        {detail.errorCode && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Error Code</span>
            <span className="font-mono text-slate-600">{detail.errorCode}</span>
          </div>
        )}
        {detail.errorReason && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Reason</span>
            <span className="font-semibold text-slate-800">{detail.errorReason}</span>
          </div>
        )}
        {detail.transactionId && (
          <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 text-slate-500">Razorpay payment ID</span>
            <CopyText value={detail.transactionId} label="Copy payment ID" className="justify-end text-right text-slate-700" />
          </div>
        )}
        {detail.orderId && (
          <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 text-slate-500">Razorpay order ID</span>
            <CopyText value={detail.orderId} label="Copy order ID" className="justify-end text-right text-slate-700" />
          </div>
        )}
        {detail.errorDescription && (
          <p className="text-slate-600 pt-2 border-t border-slate-100">{detail.errorDescription}</p>
        )}
      </div>
    );
  }

  if (detail.kind === "settlement") {
    // Money a patient on pay later handed over, and the delivered sessions it
    // closed. One row rather than one per session, for the same reason the
    // patient's own receipt is one: it is a single transaction.
    return (
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Received</span>
          <span className="font-bold text-teal-700 text-sm">{formatInr(detail.amountPaise)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">How</span>
          <span className="font-semibold text-slate-800">{detail.method}</span>
        </div>
        {detail.reference && (
          <div className="flex items-start justify-between gap-4">
            <span className="text-slate-500 shrink-0">Reference</span>
            <CopyText value={detail.reference} label="Copy reference" className="justify-end text-right text-slate-600" />
          </div>
        )}
        {detail.sessions.length > 0 && (
          <div className="pt-3 border-t border-slate-100">
            <p className="font-semibold text-slate-600 mb-2">
              Sessions covered ({detail.sessions.length})
            </p>
            <ul className="space-y-1">
              {detail.sessions.map((session) => (
                <li
                  key={session.appointmentId}
                  className="flex items-baseline justify-between gap-3"
                >
                  <span className="text-slate-600">{session.title}</span>
                  <span className="font-semibold text-slate-800 shrink-0">
                    {formatInr(session.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  // kind === "payout"
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-slate-500">Total Paid Out</span>
        <span className="font-bold text-teal-700 text-sm">{formatInr(detail.amountPaise)}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-slate-500">Method</span>
        <span className="font-semibold text-slate-800">{detail.method}</span>
      </div>
      {detail.note && (
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Note</span>
          <span className="font-semibold text-slate-800">{detail.note}</span>
        </div>
      )}
      <div className="pt-3 border-t border-slate-100">
        <p className="font-semibold text-slate-600 mb-2">
          Sessions covered ({detail.sessionCount})
        </p>
        <ul className="space-y-2">
          {detail.sessions.map((s) => (
            <li
              key={s.appointmentId}
              className="p-3 rounded-lg bg-slate-50 flex items-center justify-between gap-2"
            >
              <div>
                <p className="font-semibold text-slate-800">{s.title}</p>
                <p className="text-slate-500 mt-0.5">
                  {s.patientName} • {formatSlotTime(s.slotTime, null)}
                </p>
              </div>
              <span className="font-semibold text-slate-700">{formatInr(s.amountPaise)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
