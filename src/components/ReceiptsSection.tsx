"use client";

import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import { useState } from "react";
import Modal from "@/components/admin/Modal";
import CopyText from "@/components/system/CopyText";
import type { PatientReceipt, BookingReceiptStage } from "@/lib/receipts";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { CANCELLATION_FULL_REFUND_HOURS } from "@/lib/pricing";
import {
  SETTLEMENT_METHOD_LABELS,
  type SettlementMethod,
} from "@/lib/payLaterSettlement";
import { formatRupees } from "@/lib/formatMoney";

function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function formatDateHeading(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

const STAGE_LABEL: Record<BookingReceiptStage, string> = {
  payment_confirmed: "Payment Confirmed",
  service_completed: "Service Completed",
  cancelled: "Cancelled",
  refunded: "Refunded",
  refund_failed: "Refund Failed",
};

const STAGE_PILL_STYLE: Record<BookingReceiptStage, string> = {
  payment_confirmed: "text-teal-800 bg-teal-100",
  service_completed: "text-blue-800 bg-blue-100",
  cancelled: "text-slate-600 bg-slate-100",
  refunded: "text-slate-600 bg-slate-100",
  refund_failed: "text-red-800 bg-red-100",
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

  return (
    <div className="mt-8">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-1">Receipts</h2>
      <p className="text-xs text-slate-500 mb-4">
        A record of every payment, completed session, and payment attempt on your account.
      </p>

      {receipts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <p className="text-xs text-slate-500 py-8 text-center">
            Nothing to show yet - receipts appear here once you make a payment.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {pageReceipts.map((r) => {
            const pillLabel =
              r.kind === "booking"
                ? r.stage === "payment_confirmed" && r.amountPaise === 0 && r.discountPaise > 0 && !r.isPackageCovered
                  ? // Nothing was paid, so nothing was "confirmed" as a payment.
                    "Booked, nothing to pay"
                  : STAGE_LABEL[r.stage]
                : r.kind === "settlement"
                  ? "Payment Received"
                  : "Payment Failed";
            const pillStyle =
              r.kind === "booking"
                ? STAGE_PILL_STYLE[r.stage]
                : r.kind === "settlement"
                  ? "text-teal-800 bg-teal-100"
                  : "text-red-800 bg-red-100";
            // A settlement covers several sessions, so it has no one session
            // code to show -- the sessions are listed inside it instead.
            const appointmentId = r.kind === "settlement" ? null : r.appointmentId;
            const sessionCode = appointmentId
              ? sessionCodeByAppointmentId?.[appointmentId] ?? null
              : null;
            const amountLabel =
              r.kind === "booking"
                ? r.isPackageCovered
                  ? "Covered by package"
                  : r.amountPaise === 0 && r.discountPaise > 0
                    ? // Paid for in full by a discount: "₹0" alone read as a
                      // price gone wrong. See More names the discount.
                      "Free"
                    : formatInr(r.amountPaise)
                : r.amountPaise !== null
                ? formatInr(r.amountPaise)
                : "-";
            return (
              <div
                key={`${r.kind}-${r.id}`}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-[11px] text-slate-500">
                      {r.kind === "booking" ? "Payment Date" : "Payment Attempted"}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                      <p className="text-xl font-bold text-slate-900">{formatDateHeading(r.date)}</p>
                      <span className={`font-semibold text-[11px] px-2.5 py-1 rounded-full ${pillStyle}`}>
                        {pillLabel}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-bold text-slate-900">{amountLabel}</p>
                    <button
                      type="button"
                      onClick={() => setSelected(r)}
                      className="text-teal-700 font-semibold text-xs hover:underline"
                    >
                      See More <i className="fa-solid fa-chevron-down text-[10px] ml-0.5"></i>
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 mt-3">
                  {r.title}
                  {sessionCode && (
                    <span className="ml-2 font-mono text-slate-500">{sessionCode}</span>
                  )}
                </p>

                {/* On the row, not only behind "See More". A patient opens
                    this screen to find out where their money is; a refund
                    that is one tap away from the list is a refund they have
                    to already suspect to find. It sits under the amount
                    charged because it is the second half of the same fact
                    -- and it appears whatever the stage, so a partial refund
                    on a completed session is stated rather than hidden by a
                    pill that reads "Completed". */}
                {r.kind === "booking" && r.refund && (
                  <p
                    className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      r.refund.tone === "bad"
                        ? "text-red-800 bg-red-50"
                        : r.refund.tone === "warn"
                          ? "text-amber-800 bg-amber-50"
                          : "text-slate-600 bg-slate-100"
                    }`}
                  >
                    <i aria-hidden className="fa-solid fa-rotate-left text-[9px]" />
                    {r.refund.label}
                  </p>
                )}

                <div className="mt-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelected(r)}
                    className="text-teal-700 font-semibold text-xs hover:underline inline-flex items-center gap-1.5"
                  >
                    View Payment Details <i className="fa-solid fa-circle-info"></i>
                  </button>
                </div>
              </div>
            );
          })}
          <ListPager pager={pager} noun="receipt" />
        </div>
      )}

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
                <span
                  className={`font-semibold px-3 py-1 rounded-full ${STAGE_PILL_STYLE[selected.stage]}`}
                >
                  {STAGE_LABEL[selected.stage]}
                </span>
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
                  <span className="text-slate-500">Session Time</span>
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
                  {selected.isPackageCovered ? "Covered by package" : formatInr(selected.amountPaise)}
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
                selected.stage === "cancelled") && (
                <p className="text-slate-500 pt-2 border-t border-slate-100">
                  {selected.stage === "refund_failed"
                    ? "The refund for this cancelled session couldn't be processed automatically - please contact us."
                    : selected.stage === "refunded"
                    ? "This session was cancelled and refunded. It can take a few working days to reach your account."
                    : `This session was cancelled - no refund (cancelled within ${CANCELLATION_FULL_REFUND_HOURS} hours of the slot).`}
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
                <span className="font-semibold text-red-800 bg-red-100 px-3 py-1 rounded-full">
                  Failed
                </span>
              </div>
              {selected.amountPaise !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Amount Attempted</span>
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
    </div>
  );
}
