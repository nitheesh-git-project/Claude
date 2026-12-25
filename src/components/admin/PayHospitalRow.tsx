"use client";

import AdminScreenLink from "@/components/admin/AdminScreenLink";
import PayoutButton from "@/components/admin/PayoutButton";
import { PayFigure, PayRowDetails, payRowSummary } from "@/components/admin/PayRowParts";
import { HospitalPayments, HospitalSessions, type HospitalPaymentRow, type HospitalSessionRow } from "@/components/hospital/HospitalEarnings";
import { adminScreenHref } from "@/lib/adminNav";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";

export type PayHospital = {
  id: string;
  name: string;
  /** Null when no share has been set for them. */
  sharePercent: number | null;
  earnedPaise: number;
  paidPaise: number;
  toPayPaise: number;
  overpaidPaise: number;
  takenBackPaise: number;
  /** Sessions done while no share was set: nothing is counted for them. */
  sessionsWithNoShare: number;
  request: { amountPaise: number; at: string } | null;
  payments: HospitalPaymentRow[];
  sessions: HospitalSessionRow[];
};

/** One hospital on Money -> Who to pay, drawn as a therapist's row is. */
export default function PayHospitalRow({ hospital: h, open, onToggle }: { hospital: PayHospital; open: boolean; onToggle: () => void }) {
  const last = h.payments[0];
  return (
    <li data-testid="pay-hospital-row" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold text-slate-900 [overflow-wrap:anywhere]">{h.name}</h3>
          <p className="text-sm text-slate-500">
            {payRowSummary(
              "Hospital",
              h.sessions.length,
              last ? `Last paid ${formatInr(last.amountPaise)} on ${formatClinicDate(last.at)}${last.via ? ` (${last.via})` : ""}.` : null
            )}
          </p>
          {h.request && h.toPayPaise > 0 && (
            <p className="mt-1.5 text-sm font-semibold text-amber-800" data-testid="hospital-asked">
              <i aria-hidden className="fa-solid fa-hand mr-1.5" />
              Asked for {formatInr(h.request.amountPaise)} on {formatClinicDate(h.request.at)}
            </p>
          )}
        </div>
        {h.toPayPaise > 0 && <PayoutButton payee="hospital" payeeId={h.id} owedPaise={h.toPayPaise} />}
      </div>

      {h.sharePercent === null && (
        <p className="mt-3 text-sm text-amber-800">
          No share is set for them, so new sessions earn them nothing.{" "}
          <AdminScreenLink
            href={adminScreenHref("people", "partners", `partner:${h.id}`)}
            className="font-semibold underline underline-offset-2"
          >
            Set their share
          </AdminScreenLink>
        </p>
      )}
      {h.sessionsWithNoShare > 0 && (
        <p className="mt-2 text-sm text-slate-600">
          {h.sessionsWithNoShare} session{h.sessionsWithNoShare === 1 ? "" : "s"} finished before a share was set, so
          nothing is counted for {h.sessionsWithNoShare === 1 ? "it" : "them"}.
        </p>
      )}

      {h.overpaidPaise > 0 ? (
        <dl className="mt-3 flex flex-wrap items-end gap-x-7 gap-y-2" data-testid="hospital-figures">
          <PayFigure label="They earned" value={formatInr(h.earnedPaise)} />
          <PayFigure label="Paid so far" value={formatInr(h.paidPaise)} />
          <PayFigure label="Paid too much" value={formatInr(h.overpaidPaise)} strong />
        </dl>
      ) : (
        h.toPayPaise <= 0 && (
          <p
            className={`mt-3 text-sm ${h.earnedPaise > 0 ? "font-semibold text-emerald-700" : "text-slate-600"}`}
            data-testid="hospital-figures"
          >
            {h.earnedPaise > 0 && <i aria-hidden className="fa-solid fa-check mr-1.5" />}
            {h.earnedPaise > 0 ? "Paid up" : "Nothing earned yet"}
          </p>
        )
      )}
      {h.takenBackPaise > 0 && (
        <p className="mt-2 text-sm text-slate-600">
          {h.overpaidPaise > 0
            ? "A session they were already paid for was refunded or reopened. It comes off their next payment by itself."
            : `${formatInr(h.takenBackPaise)} is already taken off, for a session refunded after they were paid for it.`}
        </p>
      )}

      {(h.sessions.length > 0 || h.payments.length > 0) && (
        <PayRowDetails open={open} onToggle={onToggle}>
          <dl className="flex flex-wrap items-end gap-x-7 gap-y-2">
            <PayFigure label="Earned in all" value={formatInr(h.earnedPaise)} />
            <PayFigure label="Paid so far" value={formatInr(h.paidPaise)} />
          </dl>
          {h.payments.length > 0 && (
            <section>
              <h4 className="mb-3 font-semibold text-slate-800">What you have paid them</h4>
              <HospitalPayments payments={h.payments} />
            </section>
          )}
          {h.sessions.length > 0 && (
            <section>
              <h4 className="mb-3 font-semibold text-slate-800">Sessions of the patients they sent</h4>
              <HospitalSessions sessions={h.sessions} />
            </section>
          )}
        </PayRowDetails>
      )}
    </li>
  );
}
