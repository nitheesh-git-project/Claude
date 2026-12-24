"use client";

import Modal from "@/components/admin/Modal";
import DataExportButtons from "@/components/admin/DataExportButtons";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import type { MoneyLine } from "@/lib/adminMetrics";
import type { CsvColumn } from "@/lib/csvExport";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { sessionRowStatus } from "@/lib/sessionRowStatus";

const statusLabel = (status: string | null) => (status ? sessionRowStatus(status).label : "-");

export type MoneySlice = {
  title: string;
  blurb: string;
  /** Heading over the last column. */
  heading: string;
  lines: MoneyLine[];
  amount: (l: MoneyLine) => number;
};

/** The sessions a figure on Money is made of. Its total is the figure tapped. */
export default function MoneySessionsModal({
  slice,
  patientName,
  therapistName,
  datesLabel,
  onClose,
}: {
  slice: MoneySlice;
  patientName: (id: string) => string;
  therapistName: (id: string | null) => string;
  datesLabel: string;
  onClose: () => void;
}) {
  const { lines, amount, heading } = slice;
  const total = lines.reduce((sum, l) => sum + amount(l), 0);
  const rupees = (paise: number) => (paise / 100).toFixed(2);
  const columns: CsvColumn<MoneyLine>[] = [
    { header: "Session date", value: (l) => formatClinicDate(l.slotTime) },
    { header: "Where", value: (l) => (l.visitMode === "home_visit" ? "Home visit" : "Video") },
    { header: "Status", value: (l) => statusLabel(l.status) },
    { header: "Patient", value: (l) => patientName(l.patientId) },
    { header: "Therapist", value: (l) => therapistName(l.therapistId) },
    { header: "Paid (INR)", value: (l) => rupees(l.paidPaise) },
    { header: "Refunded (INR)", value: (l) => rupees(l.refundPaise) },
    { header: `${heading} (INR)`, value: (l) => rupees(amount(l)) },
  ];
  return (
    <Modal title={slice.title} subtitle={slice.blurb} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">{datesLabel}</p>
        <DataExportButtons filename="money-sessions" title={slice.title} subtitle={datesLabel} rows={lines} columns={columns} />
      </div>
      {lines.length === 0 ? (
        <EmptyState icon="fa-receipt" title="No sessions in these dates" body="Pick longer dates to see more." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-3 font-semibold">Session</th>
                <th className="py-2 pr-3 font-semibold">Patient</th>
                <th className="py-2 pr-3 font-semibold">Therapist</th>
                <th className="py-2 pr-3 text-right font-semibold">Paid</th>
                <th className="py-2 text-right font-semibold">{heading}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.appointmentId} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 text-slate-600">
                    <span className="whitespace-nowrap">{formatClinicDate(l.slotTime)}</span>
                    {(l.visitMode === "home_visit" || l.status !== "completed") && (
                      <span className="block text-xs text-slate-500">
                        {[l.visitMode === "home_visit" ? "Home visit" : null, l.status !== "completed" ? statusLabel(l.status) : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-700">{patientName(l.patientId)}</td>
                  <td className="py-2 pr-3 text-slate-700">{therapistName(l.therapistId)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-600">
                    {formatInr(l.paidPaise)}
                    {l.refundPaise > 0 && <span className="block text-xs text-red-600">{formatInr(-l.refundPaise)} back</span>}
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums text-slate-800">{formatInr(amount(l))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300">
                <td className="py-2 pr-3 font-bold text-slate-700" colSpan={4}>
                  {lines.length} session{lines.length === 1 ? "" : "s"}
                </td>
                <td className="py-2 text-right font-bold tabular-nums text-slate-900">{formatInr(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}
