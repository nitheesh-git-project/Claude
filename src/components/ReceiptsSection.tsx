"use client";

import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import { useState } from "react";
import Modal from "@/components/admin/Modal";
import CopyText from "@/components/system/CopyText";
import type { PatientReceipt } from "@/lib/receipts";
import { receiptRow, type ReceiptRowTone } from "@/lib/receiptRow";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatSlotTime } from "@/lib/formatSlotTime";
import {
  SETTLEMENT_METHOD_LABELS,
  type SettlementMethod,
} from "@/lib/payLaterSettlement";
import { formatInr } from "@/lib/formatMoney";

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

const STATUS_TEXT: Record<ReceiptRowTone, string> = {
  good: "text-emerald-800",
  warn: "text-amber-800",
  bad: "text-red-700",
  neutral: "text-slate-700",
};

export default function ReceiptsSection({
  receipts,
  sessionCodeByAppointmentId,
}: {
  receipts: PatientReceipt[];
  // Keyed by appointmentId -- session_code is new/migration-dependent (see
  // supabase/schema.sql's "Unique display IDs" section) so it's kept out of
  // the pure receipts.ts aggregation helpers and looked up here instead.
  sessionCodeByAppointmentId?: Record<string, string | null>;
}) {
  const [selected, setSelected] = useState<PatientReceipt | null>(null);
  const { rows: pageReceipts, pager } = usePagedList(receipts, {
    storageKey: "patient-receipts",
    defaultPageSize: 5,
  });

  const chosen = selected ? receiptRow(selected) : null;

  return (
    <section aria-labelledby="receipts-title">
      <h2 id="receipts-title" className="mb-2 px-1 text-base font-bold text-slate-900">
        Receipts <span className="font-semibold text-slate-600">· {receipts.length}</span>
      </h2>
      {/* One card, one line per payment, and the line is the button: the
          detail (session time, payment ID, refund date) is a tap away and
          asked for by few. The refund is not detail -- it is on the line
          (receiptRow), because a patient opens this screen to find out where
          their money is. */}
      <ul className="divide-y divide-slate-200 overflow-clip rounded-2xl border border-slate-200 bg-white">
        {pageReceipts.map((r) => {
          const row = receiptRow(r);
          return (
            <li key={`${r.kind}-${r.id}`}>
              <button
                type="button"
                data-testid="receipt-row"
                onClick={() => setSelected(r)}
                className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 sm:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-snug text-slate-900 [overflow-wrap:anywhere]">{r.title}</span>
                  <span className="mt-0.5 block text-sm text-slate-600">
                    {formatClinicDate(r.date)} ·{" "}
                    <span className={`font-semibold ${STATUS_TEXT[row.tone]}`}>{row.status}</span>
                    {row.refund && (
                      <>
                        {" "}
                        · <span className={`font-semibold ${STATUS_TEXT[row.refund.tone]}`}>{row.refund.label}</span>
                      </>
                    )}
                  </span>
                </span>
                {row.amount && <span className="shrink-0 text-base font-bold tabular-nums text-slate-900">{row.amount}</span>}
                <i aria-hidden className="fa-solid fa-chevron-right shrink-0 text-sm text-slate-500" />
              </button>
            </li>
          );
        })}
      </ul>
      <ListPager pager={pager} noun="receipt" />

      {selected && (
        <Modal
          title={selected.title}
          subtitle={formatDateTime(selected.date)}
          onClose={() => setSelected(null)}
        >
          {selected.kind === "booking" ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <span className={`text-right font-semibold ${STATUS_TEXT[chosen!.tone]}`}>{chosen!.status}</span>
              </div>
              {selected.appointmentId && sessionCodeByAppointmentId?.[selected.appointmentId] && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Session ID</span>
                  <span className="font-mono text-slate-600">
                    {sessionCodeByAppointmentId[selected.appointmentId]}
                  </span>
                </div>
              )}
              {selected.slotTime && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Session time</span>
                  <span className="font-semibold text-slate-800">
                    {formatSlotTime(selected.slotTime, selected.slotTimezone)}
                  </span>
                </div>
              )}
              {/* Shown as its own line rather than folded into the amount.
                  A receipt that silently prints a lower number tells the
                  patient nothing about having been given something, and the
                  whole value of an offer is that the person knows they
                  received it. */}
              {selected.discountPaise > 0 && selected.listPricePaise !== null && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Session price</span>
                    <span className="text-slate-600 line-through">
                      {formatInr(selected.listPricePaise)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-teal-700">{selected.discountLabel}</span>
                    <span className="font-semibold text-teal-700">
                      −{formatInr(selected.discountPaise)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">
                  {selected.discountPaise > 0 ? "You paid" : "Amount"}
                </span>
                <span className="font-semibold text-slate-800">
                  {selected.isPackageCovered ? "Covered by your programme" : formatInr(selected.amountPaise)}
                </span>
              </div>
              {selected.transactionId && (
                <div className="flex items-center justify-between gap-3">
                  <span className="shrink-0 text-slate-500">Payment ID</span>
                  <CopyText value={selected.transactionId} label="Copy payment ID" className="justify-end text-right text-slate-600" />
                </div>
              )}
              {selected.refund && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Refunded</span>
                    <span className="font-semibold text-slate-800">{selected.refund.label}</span>
                  </div>
                  {selected.refund.at && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Refund date</span>
                      <span className="font-semibold text-slate-800">
                        {formatDateTime(selected.refund.at)}
                      </span>
                    </div>
                  )}
                  {selected.refund.reason && (
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-slate-500 shrink-0">Why</span>
                      <span className="text-right text-slate-600">{selected.refund.reason}</span>
                    </div>
                  )}
                </>
              )}
              {(selected.stage === "refund_failed" ||
                selected.stage === "refunded" ||
                (selected.stage === "cancelled" && !selected.refund)) && (
                <p className="text-slate-500 pt-2 border-t border-slate-100">
                  {selected.stage === "refund_failed"
                    ? "The refund for this cancelled session couldn't be processed automatically - please contact us."
                    : selected.stage === "refunded"
                    ? "This session was cancelled and refunded. It can take a few working days to reach your account."
                    : "This session was cancelled with no refund. If that looks wrong, ask the clinic."}
                </p>
              )}
            </div>
          ) : selected.kind === "settlement" ? (
            /* One payment, and the sessions it closed listed inside it.
               Four sessions settled by one transfer are one receipt: that is
               the transaction the patient made and would show somebody, and
               four receipts for one payment reads as four payments. The
               amounts below are each session's own price and need not sum to
               the total -- the pool is fungible, so a session can be closed
               by two payments and shows against the one that finished it. */
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Paid</span>
                <span className="font-semibold text-slate-800">
                  {formatInr(selected.amountPaise)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">How</span>
                <span className="font-semibold text-slate-800">
                  {SETTLEMENT_METHOD_LABELS[selected.method as SettlementMethod] ??
                    selected.method}
                </span>
              </div>
              {selected.reference && (
                <div className="flex items-start justify-between gap-4">
                  <span className="text-slate-500 shrink-0">Reference</span>
                  <span className="text-right text-slate-600">{selected.reference}</span>
                </div>
              )}
              {selected.sessions.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-slate-500 mb-2">This covered</p>
                  <ul className="space-y-1">
                    {selected.sessions.map((session) => (
                      <li
                        key={session.appointmentId}
                        className="flex items-baseline justify-between gap-3"
                      >
                        <span className="text-slate-600">
                          {session.title}
                          {session.slotTime ? ` - ${formatDateTime(session.slotTime)}` : ""}
                        </span>
                        <span className="font-semibold text-slate-800 shrink-0">
                          {formatInr(session.amountPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <span className={`font-semibold ${STATUS_TEXT[chosen!.tone]}`}>{chosen!.status}</span>
              </div>
              {selected.amountPaise !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Amount</span>
                  <span className="font-semibold text-slate-800">
                    {formatInr(selected.amountPaise)}
                  </span>
                </div>
              )}
              <p className="text-slate-600 pt-2 border-t border-slate-100">
                {selected.errorDescription ||
                  selected.errorReason ||
                  "The payment didn't go through - this can happen for reasons like a declined card or a bank timeout. You can try again from your session or package above."}
              </p>
              {selected.errorCode && (
                <p className="text-slate-500">Reference code: {selected.errorCode}</p>
              )}
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}
