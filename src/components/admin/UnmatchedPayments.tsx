import CopyText from "@/components/system/CopyText";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";

/**
 * Payments that arrived with no booking behind them, on top of the payments
 * list. Home counts them; without this the link led to a list that did not
 * hold a single one of the rows it counted.
 */
export default function UnmatchedPayments({
  payments,
}: {
  payments: { id: string; razorpayPaymentId: string | null; amountPaise: number; capturedAt: string | null }[];
}) {
  if (payments.length === 0) return null;
  return (
    <section data-testid="unmatched-payments" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-5" aria-labelledby="unmatched-title">
      <h2 id="unmatched-title" className="font-display text-lg font-bold text-slate-900">
        {payments.length === 1 ? "1 payment matches" : `${payments.length} payments match`} no booking
      </h2>
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-sm text-slate-700">
        <li>Copy the payment ID and look it up on the Razorpay website to see who paid.</li>
        <li>If they booked, book the session for them. If not, refund it there. The refund shows under Refunds here.</li>
      </ol>
      <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
            <span>
              <strong className="text-slate-900">{formatInr(p.amountPaise)}</strong>
              <span className="ml-2 text-slate-600">{p.capturedAt && formatClinicDateTime(p.capturedAt)}</span>
            </span>
            {p.razorpayPaymentId && <CopyText value={p.razorpayPaymentId} label="Copy payment ID" />}
          </li>
        ))}
      </ul>
    </section>
  );
}
