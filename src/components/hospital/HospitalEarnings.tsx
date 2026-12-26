"use client";

import ListPager from "@/components/dashboard/ListPager";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import type { HospitalSessionPay } from "@/lib/hospitalPayouts";
import { usePagedList } from "@/lib/usePagedList";

export type HospitalPaymentRow = { id: string; amountPaise: number; via: string | null; at: string };

/** Every payment the clinic has made to this hospital, newest first. */
export function HospitalPayments({ payments }: { payments: HospitalPaymentRow[] }) {
  const { rows, pager } = usePagedList(payments, { storageKey: "hospital-payments", defaultPageSize: 5 });
  return (
    <>
      <ul className="divide-y divide-slate-100" data-testid="hospital-payments">
        {rows.map((p) => (
          <li key={p.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-base font-bold text-slate-900">{formatClinicDate(p.at)}</p>
              {p.via && <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{p.via}</p>}
            </div>
            <p className="shrink-0 text-base font-bold tabular-nums text-emerald-700">{formatInr(p.amountPaise)}</p>
          </li>
        ))}
      </ul>
      <ListPager pager={pager} noun="payment" />
    </>
  );
}

export type HospitalSessionRow = {
  id: string;
  patient: string;
  when: string;
  code: string | null;
  sharePaise: number;
  /** "10% of ₹1,999", or that the rate is not known. */
  working: string;
  /** Null when what has been paid could not be read. */
  pay: HospitalSessionPay | null;
};

/**
 * The sessions behind the share. What was delivered and what it earned, never
 * a way into the session: a consultation is private to the patient and their
 * therapist.
 */
export function HospitalSessions({ sessions }: { sessions: HospitalSessionRow[] }) {
  const { rows, pager } = usePagedList(sessions, { storageKey: "hospital-sessions", defaultPageSize: 10 });
  return (
    <>
      <ul className="space-y-2 text-sm">
        {rows.map((s) => (
          <li
            key={s.id}
            data-testid="hospital-session"
            className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
          >
            <div className="min-w-0">
              <p className="text-base font-bold text-slate-900 [overflow-wrap:anywhere]">{s.patient}</p>
              <p className="flex flex-wrap gap-x-2 text-slate-600">
                <span>{s.when}</span>
                {s.code && <span className="font-mono">{s.code}</span>}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-base font-bold tabular-nums text-slate-900">{formatInr(s.sharePaise)}</p>
              <p className="text-slate-600">{s.working}</p>
              {s.pay === "paid" && (
                <p className="font-semibold text-emerald-700">
                  <i aria-hidden className="fa-solid fa-check mr-1" />
                  Paid
                </p>
              )}
              {s.pay === "due" && <p className="font-semibold text-amber-800">To be paid</p>}
            </div>
          </li>
        ))}
      </ul>
      <ListPager pager={pager} noun="session" />
    </>
  );
}
