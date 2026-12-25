"use client";

import Link from "next/link";
import CompletePayoutRequestButton from "@/components/admin/CompletePayoutRequestButton";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import PayoutButton from "@/components/admin/PayoutButton";
import { PayFigure, PayRowDetails, payRowSummary } from "@/components/admin/PayRowParts";
import StartReviewPayoutRequestButton from "@/components/admin/StartReviewPayoutRequestButton";
import TherapistCashVisits from "@/components/admin/TherapistCashVisits";
import ListPager from "@/components/dashboard/ListPager";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { formatSlotTime } from "@/lib/formatSlotTime";
import {
  isTherapistShareEarned,
  sessionTherapistCutPaise,
  type PayoutAppointment,
  type TherapistPayoutSummary,
} from "@/lib/therapistPayouts";
import { usePagedList } from "@/lib/usePagedList";

export type PayTherapist = {
  id: string;
  full_name: string | null;
  revenue_share_percent: number | null;
  home_visit_revenue_share_percent?: number | null;
};
type Patient = { id: string; full_name: string | null };
type Category = { id: string; title: string };
export type PayoutRequest = {
  id: string;
  therapistId: string;
  amountPaise: number;
  requestedAt: string;
  status: "pending" | "reviewing" | "completed";
  completedAt: string | null;
};
export type LastPayout = { therapistId: string; amountPaise: number; paidAt: string; via: string | null };

function TherapistSessionList({
  therapistId,
  appointments,
  patients,
  categories,
  sharePercent,
  homeSharePercent,
}: {
  sharePercent: number | null;
  homeSharePercent: number | null;
  therapistId: string;
  appointments: PayoutAppointment[];
  patients: Patient[];
  categories: Category[];
}) {
  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const completed = appointments
    .filter((a) => a.therapist_id === therapistId && a.status === "completed")
    .sort((a, b) => new Date(b.slot_time ?? 0).getTime() - new Date(a.slot_time ?? 0).getTime());

  const { rows: completedPage, pager } = usePagedList(completed, {
    storageKey: "admin-payout-sessions",
    defaultPageSize: 5,
  });

  if (completed.length === 0) {
    return <p className="text-sm text-slate-500">No sessions done yet.</p>;
  }

  return (
    <section>
      <h4 className="font-semibold text-slate-800">Sessions they gave</h4>
      <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {completedPage.map((a) => {
          const category = a.category_id ? categoryMap.get(a.category_id) : null;
          const settled = !!a.therapist_payout_paid_at;
          const earned = isTherapistShareEarned(a);
          return (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
              <span className="min-w-0 text-slate-600">
                <Link
                  href={`/admin/dashboard/patients/${a.patient_id}`}
                  className="font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                >
                  {patientMap.get(a.patient_id)?.full_name ?? "Unknown patient"}
                </Link>
                <span className="block">
                  {formatSlotTime(a.slot_time, null)}
                  {category && ` · ${category.title}`}
                </span>
              </span>
              <span className="text-right">
                {sharePercent !== null && earned && (
                  <span className="block font-semibold tabular-nums text-slate-900">
                    {formatInr(sessionTherapistCutPaise(a, sharePercent, homeSharePercent))}
                  </span>
                )}
                <span className={settled ? "text-emerald-700" : earned ? "text-amber-700" : "text-slate-500"}>
                  {settled ? "Paid to them" : earned ? "Not paid yet" : "Patient hasn't paid"}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <ListPager pager={pager} noun="session" />
    </section>
  );
}

/** One therapist on Money -> Who to pay: what to pay, their request for it, the
 *  cash they already hold, and behind a tap the sessions it is made of. */
export default function PayTherapistRow({
  therapist,
  summary,
  request,
  last,
  cash,
  appointments,
  patients,
  categories,
  nowMs,
  open,
  onToggle,
}: {
  therapist: PayTherapist;
  summary: TherapistPayoutSummary;
  request: PayoutRequest | null;
  last: LastPayout | null;
  /** Home visits whose cash they collected, handed in or not. */
  cash: HomeVisitRow[];
  appointments: PayoutAppointment[];
  patients: Patient[];
  categories: Category[];
  nowMs: number;
  open: boolean;
  onToggle: () => void;
}) {
  const noShare = summary.sharePercent === null;
  return (
    <li data-testid="pay-row" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <Link
            href={`/admin/dashboard/therapists/${therapist.id}`}
            className="font-display text-lg font-bold text-slate-900 hover:text-teal-700 hover:underline"
          >
            {therapist.full_name ?? "Unnamed therapist"}
          </Link>
          <p className="text-sm text-slate-500" data-testid="payout-last-paid">
            {payRowSummary(
              "Therapist",
              summary.completedCount,
              last && `Last paid ${formatInr(last.amountPaise)} on ${formatClinicDate(last.paidAt)}${last.via ? ` (${last.via})` : ""}.`
            )}
          </p>
          {request && (
            <p className="mt-1.5 text-sm font-semibold text-amber-800" data-testid="payout-requested">
              <i aria-hidden className="fa-solid fa-hand mr-1.5" />
              Asked for {formatInr(request.amountPaise)} on {formatClinicDate(request.requestedAt)}
              {request.status === "reviewing" && ". They know you're on it"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {noShare ? (
            <Link
              href={`/admin/dashboard/therapists/${therapist.id}`}
              className="inline-flex min-h-11 items-center rounded-xl border border-teal-700 px-4 text-sm font-semibold text-teal-800 hover:bg-teal-50"
            >
              Set their share first
            </Link>
          ) : (
            summary.owedPaise > 0 && (
              <PayoutButton
                payee="therapist"
                payeeId={therapist.id}
                owedPaise={summary.owedPaise}
                cashHeldPaise={summary.cashHeldPaise}
              />
            )
          )}
          {/* Paying closes the request by itself. These two are the courtesy
              before it, and the way out if it stayed open. */}
          {request?.status === "pending" && <StartReviewPayoutRequestButton requestId={request.id} />}
          {request?.status === "reviewing" && summary.owedPaise <= 0 && (
            <CompletePayoutRequestButton requestId={request.id} currentlyOwedPaise={summary.owedPaise} />
          )}
        </div>
      </div>

      {noShare ? (
        <p className="mt-3 text-sm text-slate-600">
          We can&apos;t work out their pay until you say what percent of a session is theirs.
        </p>
      ) : summary.cashHeldPaise > 0 ? (
        // Only here is there a sum to show: without cash, what they earned and
        // what you pay are one figure, and the button already says it.
        <dl className="mt-3 flex flex-wrap items-start gap-x-7 gap-y-2" data-testid="pay-figures">
          <PayFigure label="They earned" value={formatInr(summary.owedPaise)} />
          <PayFigure label="Cash they hold" value={formatInr(summary.cashHeldPaise)} />
          {summary.cashHeldPaise > summary.owedPaise ? (
            <PayFigure label="They owe you" value={formatInr(summary.cashHeldPaise - summary.owedPaise)} strong />
          ) : (
            <PayFigure label="You pay" value={formatInr(summary.netOwedPaise)} strong />
          )}
        </dl>
      ) : (
        summary.owedPaise <= 0 && (
          <p className="mt-3 text-sm font-semibold text-emerald-700" data-testid="pay-figures">
            <i aria-hidden className="fa-solid fa-check mr-1.5" />
            Paid up
          </p>
        )
      )}

      <PayRowDetails open={open} onToggle={onToggle}>
        <TherapistCashVisits visits={cash} nowMs={nowMs} />
        <TherapistSessionList
          therapistId={therapist.id}
          appointments={appointments}
          patients={patients}
          categories={categories}
          sharePercent={therapist.revenue_share_percent}
          homeSharePercent={therapist.home_visit_revenue_share_percent ?? null}
        />
      </PayRowDetails>
    </li>
  );
}
