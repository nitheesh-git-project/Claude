"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Fold from "@/components/admin/Fold";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import PayHospitalRow, { type PayHospital } from "@/components/admin/PayHospitalRow";
import PayTherapistRow, { type LastPayout, type PayoutRequest, type PayTherapist } from "@/components/admin/PayTherapistRow";
import FilterChips from "@/components/dashboard/FilterChips";
import ListPager from "@/components/dashboard/ListPager";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { computeTherapistPayoutSummary, type PayoutAppointment } from "@/lib/therapistPayouts";
import { usePagedList } from "@/lib/usePagedList";

type Filter = "needs" | "asked" | "cash" | "all";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Money -> Who to pay: everyone the clinic owes, therapists and hospitals, in
 * one list and one total. It was two screens that worked the same way, so
 * "what do I owe" took two visits and a sum.
 *
 * Every figure is a balance as of now, never a page's total: the line at the
 * top counts all of them whatever the filter shows.
 */
export default function PayPeopleTab({
  therapists,
  hospitals,
  appointments,
  patients,
  categories,
  nowMs,
  requests,
  lastPayouts,
  cashVisits,
}: {
  therapists: PayTherapist[];
  /** Null when what hospitals are owed could not be worked out. */
  hospitals: PayHospital[] | null;
  appointments: PayoutAppointment[];
  patients: { id: string; full_name: string | null }[];
  categories: { id: string; title: string }[];
  nowMs: number;
  requests: PayoutRequest[];
  lastPayouts: LastPayout[];
  /** Home visits whose cash a therapist collected, handed in or not. */
  cashVisits: HomeVisitRow[];
}) {
  const rows = useMemo(() => {
    const openRequests = new Map(requests.filter((r) => r.status !== "completed").map((r) => [r.therapistId, r]));
    const last = new Map(lastPayouts.map((p) => [p.therapistId, p]));
    const therapistRows = therapists.map((therapist) => {
      const summary = computeTherapistPayoutSummary(
        therapist.id,
        therapist.revenue_share_percent,
        appointments.filter((a) => a.therapist_id === therapist.id),
        nowMs,
        therapist.home_visit_revenue_share_percent ?? null
      );
      const request = openRequests.get(therapist.id) ?? null;
      return {
        kind: "therapist" as const,
        id: therapist.id,
        name: therapist.full_name ?? "Unnamed therapist",
        toPayPaise: summary.netOwedPaise,
        cashHeldPaise: summary.cashHeldPaise,
        asked: request !== null,
        // Something a person has to do: pay, answer, or set the share that is
        // stopping both.
        needs: summary.owedPaise > 0 || request !== null || (summary.sharePercent === null && summary.completedCount > 0),
        therapist,
        summary,
        request,
        last: last.get(therapist.id) ?? null,
        cash: cashVisits.filter((v) => v.therapist_id === therapist.id),
      };
    });
    const hospitalRows = (hospitals ?? []).map((hospital) => ({
      kind: "hospital" as const,
      id: hospital.id,
      name: hospital.name,
      toPayPaise: hospital.toPayPaise,
      cashHeldPaise: 0,
      // A request with nothing left to pay is nobody's job.
      asked: hospital.request !== null && hospital.toPayPaise > 0,
      needs: hospital.toPayPaise > 0,
      hospital,
    }));
    return [...therapistRows, ...hospitalRows].sort(
      (a, b) =>
        Number(b.asked) - Number(a.asked) ||
        b.toPayPaise - a.toPayPaise ||
        Number(b.needs) - Number(a.needs) ||
        a.name.localeCompare(b.name)
    );
  }, [therapists, hospitals, appointments, nowMs, requests, lastPayouts, cashVisits]);

  const matches: Record<Filter, (r: (typeof rows)[number]) => boolean> = {
    needs: (r) => r.needs,
    asked: (r) => r.asked,
    cash: (r) => r.cashHeldPaise > 0,
    all: () => true,
  };
  const count = (f: Filter) => rows.filter(matches[f]).length;
  const [filter, setFilter] = useState<Filter>(count("needs") > 0 ? "needs" : "all");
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
  const { rows: page, pager } = usePagedList(rows.filter(matches[filter]), {
    storageKey: "admin-payouts",
    resetKey: `${appliedView ?? ""}|${filter}`,
  });

  const owed = rows.filter((r) => r.toPayPaise > 0);
  const toPay = owed.reduce((sum, r) => sum + r.toPayPaise, 0);
  const owedTherapists = owed.filter((r) => r.kind === "therapist").length;
  const owedHospitals = owed.length - owedTherapists;
  const owedTo = [
    ...(owedTherapists > 0 ? [plural(owedTherapists, "therapist")] : []),
    ...(owedHospitals > 0 ? [plural(owedHospitals, "hospital")] : []),
  ].join(" and ");
  // In the list with no amount, so the line above has to say why its count is
  // smaller than the list's.
  const noShare = rows.filter((r) => r.kind === "therapist" && r.summary.sharePercent === null && r.summary.completedCount > 0).length;
  const cashHeld = rows.reduce((sum, r) => sum + r.cashHeldPaise, 0);
  const answered = requests.filter((r) => r.status === "completed");
  const nameOf = (id: string) => therapists.find((t) => t.id === id)?.full_name ?? "Unnamed therapist";
  const toggle = (id: string) => setOpenId((was) => (was === id ? null : id));

  return (
    <div className="space-y-5" data-testid="pay-people">
      <section className="rounded-2xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
          {toPay > 0
            ? `You have ${formatInr(toPay)} to pay to ${owedTo}.`
            : hospitals === null && noShare === 0
              ? "Every therapist is paid."
              : noShare > 0
                ? "Nothing to pay right now."
                : "Everyone is paid."}
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          {cashHeld > 0
            ? `Therapists hold ${formatInr(cashHeld)} of cash from home visits. It is already taken off what you pay them.`
            : "Their share of every session done and not paid out yet, as of now. Pay any time, whether or not they asked."}
        </p>
        {noShare > 0 && (
          <p className="mt-1.5 text-sm font-semibold text-slate-700" data-testid="pay-share-missing">
            {noShare === 1 ? "1 therapist is not counted: set their share first." : `${noShare} therapists are not counted: set their shares first.`}
          </p>
        )}
        {hospitals === null && (
          <p className="mt-3 text-sm font-semibold text-amber-800" data-testid="pay-hospitals-unreadable">
            <i aria-hidden className="fa-solid fa-triangle-exclamation mr-1.5" />
            We couldn&apos;t work out what hospitals are owed, so they are not in this list. Refresh the page to try again.
          </p>
        )}
      </section>

      <div>
        <FilterChips
          label="Filter who to pay"
          value={filter}
          onChange={setFilter}
          choices={[
            { key: "needs", label: "To pay", count: count("needs") },
            { key: "asked", label: "Asked to be paid", count: count("asked") },
            // Most clinics have none most days, and a chip that opens nothing
            // is one more thing to read.
            ...(count("cash") > 0 || filter === "cash" ? [{ key: "cash" as const, label: "Holding cash", count: count("cash") }] : []),
            { key: "all", label: "Everyone", count: rows.length },
          ]}
        />
        {page.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white">
            <EmptyState
              icon="fa-circle-check"
              title={rows.length === 0 ? "Nobody to pay yet" : "Nobody here"}
              body={
                rows.length === 0
                  ? "Add a therapist under People, then set their share."
                  : filter === "cash"
                    ? "No therapist is holding cash from a home visit."
                    : filter === "asked"
                      ? "Nobody is waiting on a pay request."
                      : "New sessions show here once they are done."
              }
            />
          </div>
        ) : (
          <ul className="space-y-3">
            {page.map((r) =>
              r.kind === "therapist" ? (
                <PayTherapistRow
                  key={r.id}
                  therapist={r.therapist}
                  summary={r.summary}
                  request={r.request}
                  last={r.last}
                  cash={r.cash}
                  appointments={appointments}
                  patients={patients}
                  categories={categories}
                  nowMs={nowMs}
                  open={openId === r.id}
                  onToggle={() => toggle(r.id)}
                />
              ) : (
                <PayHospitalRow key={r.id} hospital={r.hospital} open={openId === r.id} onToggle={() => toggle(r.id)} />
              )
            )}
          </ul>
        )}
        <ListPager pager={pager} noun="person" nounPlural="people" />
      </div>

      {answered.length > 0 && (
        <Fold title="Therapists' requests you have answered" now={`${answered.length} so far`} icon="fa-clock-rotate-left">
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
