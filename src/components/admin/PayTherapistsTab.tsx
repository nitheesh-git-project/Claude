"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import CompletePayoutRequestButton from "@/components/admin/CompletePayoutRequestButton";
import Fold from "@/components/admin/Fold";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import StartReviewPayoutRequestButton from "@/components/admin/StartReviewPayoutRequestButton";
import TherapistCashVisits from "@/components/admin/TherapistCashVisits";
import PayoutButton from "@/components/admin/PayoutButton";
import FilterChips from "@/components/dashboard/FilterChips";
import ListPager from "@/components/dashboard/ListPager";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { formatSlotTime } from "@/lib/formatSlotTime";
import {
  computeTherapistPayoutSummary,
  isTherapistShareEarned,
  sessionTherapistCutPaise,
  type PayoutAppointment,
} from "@/lib/therapistPayouts";
import { usePagedList } from "@/lib/usePagedList";

type Therapist = {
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
type LastPayout = { therapistId: string; amountPaise: number; paidAt: string; via: string | null };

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

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-24">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-display text-xl font-bold text-slate-900" : "font-semibold text-slate-700"}`}>
        {value}
      </dd>
    </div>
  );
}

type Filter = "needs" | "asked" | "cash" | "all";

/**
 * Money -> Pay therapists: one row a therapist, holding everything about
 * paying them -- what they earned, the cash they already hold, what to pay,
 * and their request for it. It was three lists of the same people (requests,
 * balances, cash) with the sum to do between them.
 *
 * Every figure is a balance as of now, never a page's total: the line at the
 * top counts all of them whatever the filter shows.
 */
export default function PayTherapistsTab({
  therapists,
  appointments,
  patients,
  categories,
  nowMs,
  requests,
  lastPayouts,
  cashVisits,
}: {
  therapists: Therapist[];
  appointments: PayoutAppointment[];
  patients: Patient[];
  categories: Category[];
  nowMs: number;
  requests: PayoutRequest[];
  lastPayouts: LastPayout[];
  /** Home visits whose cash a therapist collected, handed in or not. */
  cashVisits: HomeVisitRow[];
}) {
  const rows = useMemo(() => {
    const open = new Map(requests.filter((r) => r.status !== "completed").map((r) => [r.therapistId, r]));
    const last = new Map(lastPayouts.map((p) => [p.therapistId, p]));
    return therapists
      .map((therapist) => {
        const summary = computeTherapistPayoutSummary(
          therapist.id,
          therapist.revenue_share_percent,
          appointments.filter((a) => a.therapist_id === therapist.id),
          nowMs,
          therapist.home_visit_revenue_share_percent ?? null
        );
        const request = open.get(therapist.id) ?? null;
        const noShare = summary.sharePercent === null;
        return {
          therapist,
          summary,
          request,
          last: last.get(therapist.id) ?? null,
          cash: cashVisits.filter((v) => v.therapist_id === therapist.id),
          noShare,
          // Something a person has to do: pay, answer, or set the share that
          // is stopping both.
          needs: summary.owedPaise > 0 || request !== null || (noShare && summary.completedCount > 0),
        };
      })
      .sort(
        (a, b) =>
          Number(b.request !== null) - Number(a.request !== null) ||
          b.summary.netOwedPaise - a.summary.netOwedPaise ||
          Number(b.needs) - Number(a.needs)
      );
  }, [therapists, appointments, nowMs, requests, lastPayouts, cashVisits]);

  const needing = rows.filter((r) => r.needs).length;
  const [filter, setFilter] = useState<Filter>(needing > 0 ? "needs" : "all");
  const [openId, setOpenId] = useState<string | null>(null);

  // One-shot presets from Home and This month (adminScreenHref's ?view=),
  // applied in render: this screen may already be mounted when a link lands.
  const viewParam = useSearchParams().get("view");
  const [appliedView, setAppliedView] = useState<string | null>(null);
  if (viewParam !== appliedView) {
    setAppliedView(viewParam);
    if (viewParam === "requested") setFilter("asked");
    else if (viewParam === "cash") setFilter("cash");
    else if (viewParam === "owed") setFilter("needs");
    else if (viewParam) setFilter("all");
  }

  const matches: Record<Filter, (r: (typeof rows)[number]) => boolean> = {
    needs: (r) => r.needs,
    asked: (r) => r.request !== null,
    cash: (r) => r.summary.cashHeldPaise > 0,
    all: () => true,
  };
  const count = (f: Filter) => rows.filter(matches[f]).length;
  const { rows: page, pager } = usePagedList(rows.filter(matches[filter]), {
    storageKey: "admin-payouts",
    resetKey: `${appliedView ?? ""}|${filter}`,
  });

  const toPay = rows.reduce((sum, r) => sum + r.summary.netOwedPaise, 0);
  const toPayCount = rows.filter((r) => r.summary.netOwedPaise > 0).length;
  const cashHeld = rows.reduce((sum, r) => sum + r.summary.cashHeldPaise, 0);
  const answered = requests.filter((r) => r.status === "completed");
  const nameOf = (id: string) => therapists.find((t) => t.id === id)?.full_name ?? "Unnamed therapist";

  return (
    <div className="space-y-5" data-testid="pay-therapists">
      <section className="rounded-2xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
          {toPay > 0 ? (
            <>
              You have {formatInr(toPay)} to pay to {toPayCount} therapist{toPayCount === 1 ? "" : "s"}.
            </>
          ) : (
            "Every therapist is paid."
          )}
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          {cashHeld > 0
            ? `Therapists hold ${formatInr(cashHeld)} of cash from home visits. It is already taken off what you pay them.`
            : "Their share of every session given and not paid out yet, as of now."}
        </p>
      </section>

      <div>
        <FilterChips
          label="Filter therapists"
          value={filter}
          onChange={setFilter}
          choices={[
            { key: "needs", label: "To pay", count: needing },
            { key: "asked", label: "Asked to be paid", count: count("asked") },
            { key: "cash", label: "Holding cash", count: count("cash") },
            { key: "all", label: "Everyone", count: rows.length },
          ]}
        />
        {page.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white">
            <EmptyState
              icon="fa-circle-check"
              title={rows.length === 0 ? "No therapists yet" : "Nobody here"}
              body={
                rows.length === 0
                  ? "Add one under People, then set their share."
                  : filter === "cash"
                    ? "No therapist is holding cash from a home visit."
                    : filter === "asked"
                      ? "No therapist is waiting on a pay request."
                      : "Every therapist is paid. New sessions show here once they are done."
              }
            />
          </div>
        ) : (
          <ul className="space-y-3">
            {page.map(({ therapist, summary, request, last, cash, noShare }) => {
              const open = openId === therapist.id;
              const name = therapist.full_name ?? "Unnamed therapist";
              return (
                <li key={therapist.id} data-testid="pay-row" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                    <div className="min-w-0">
                      <Link
                        href={`/admin/dashboard/therapists/${therapist.id}`}
                        className="font-display text-lg font-bold text-slate-900 hover:text-teal-700 hover:underline"
                      >
                        {name}
                      </Link>
                      <p className="text-sm text-slate-500" data-testid="payout-last-paid">
                        {summary.completedCount} session{summary.completedCount === 1 ? "" : "s"} done.{" "}
                        {last
                          ? `Last paid ${formatInr(last.amountPaise)} on ${formatClinicDate(last.paidAt)}${last.via ? ` (${last.via})` : ""}.`
                          : "Never paid yet."}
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
                      {/* Paying closes the request by itself. These two are the
                          courtesy before it, and the way out if it stayed open. */}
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
                  ) : summary.owedPaise <= 0 && summary.cashHeldPaise <= 0 ? (
                    <p className="mt-3 text-sm font-semibold text-emerald-700" data-testid="pay-figures">
                      <i aria-hidden className="fa-solid fa-check mr-1.5" />
                      Paid up
                    </p>
                  ) : (
                    <dl className="mt-3 flex flex-wrap items-end gap-x-7 gap-y-2" data-testid="pay-figures">
                      <Figure label="They earned" value={formatInr(summary.owedPaise)} />
                      {summary.cashHeldPaise > 0 && <Figure label="Cash they hold" value={formatInr(summary.cashHeldPaise)} />}
                      {summary.cashHeldPaise > summary.owedPaise ? (
                        <Figure label="They owe you" value={formatInr(summary.cashHeldPaise - summary.owedPaise)} strong />
                      ) : (
                        <Figure label="You pay" value={formatInr(summary.netOwedPaise)} strong />
                      )}
                    </dl>
                  )}

                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : therapist.id)}
                    className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 hover:underline"
                  >
                    {open ? "Hide the details" : cash.length > 0 ? "See sessions and cash" : "See their sessions"}
                    <i aria-hidden className={`fa-solid fa-chevron-down text-[10px] transition ${open ? "rotate-180" : ""}`} />
                  </button>
                  {open && (
                    <div className="mt-2 space-y-5 rounded-xl bg-slate-50 p-4">
                      <TherapistCashVisits visits={cash} nowMs={nowMs} />
                      <TherapistSessionList
                        therapistId={therapist.id}
                        appointments={appointments}
                        patients={patients}
                        categories={categories}
                        sharePercent={therapist.revenue_share_percent}
                        homeSharePercent={therapist.home_visit_revenue_share_percent ?? null}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <ListPager pager={pager} noun="therapist" />
      </div>

      {answered.length > 0 && (
        <Fold title="Requests you have answered" now={`${answered.length} so far`} icon="fa-clock-rotate-left">
          <AnsweredRequests requests={answered} nameOf={nameOf} />
        </Fold>
      )}
    </div>
  );
}

function AnsweredRequests({ requests, nameOf }: { requests: PayoutRequest[]; nameOf: (id: string) => string }) {
  const { rows, pager } = usePagedList(requests, { storageKey: "admin-payout-requests-completed" });
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="py-2.5 text-slate-600">
            <Link href={`/admin/dashboard/therapists/${r.therapistId}`} className="font-semibold text-slate-900 hover:text-teal-700 hover:underline">
              {nameOf(r.therapistId)}
            </Link>{" "}
            asked for {formatInr(r.amountPaise)} on {formatClinicDate(r.requestedAt)}
            {r.completedAt && `, paid ${formatClinicDate(r.completedAt)}`}
          </li>
        ))}
      </ul>
      <ListPager pager={pager} noun="request" />
    </>
  );
}
