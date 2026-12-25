"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import AdminScreenLink from "@/components/admin/AdminScreenLink";
import PayoutButton from "@/components/admin/PayoutButton";
import FilterChips from "@/components/dashboard/FilterChips";
import ListPager from "@/components/dashboard/ListPager";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import { HospitalPayments, HospitalSessions, type HospitalPaymentRow, type HospitalSessionRow } from "@/components/hospital/HospitalEarnings";
import { adminScreenHref } from "@/lib/adminNav";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { usePagedList } from "@/lib/usePagedList";

export type PayHospitalRow = {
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

type Filter = "needs" | "asked" | "all";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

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

/**
 * Money -> Pay hospitals: the same screen as Pay therapists, for the hospitals
 * that send patients. One row each: what they earned, what they were paid,
 * what to pay, whether they asked. Every figure is as of now.
 */
export default function PayHospitalsTab({ hospitals }: { hospitals: PayHospitalRow[] | null }) {
  const rows = [...(hospitals ?? [])].sort(
    (a, b) =>
      Number(b.request !== null && b.toPayPaise > 0) - Number(a.request !== null && a.toPayPaise > 0) ||
      b.toPayPaise - a.toPayPaise ||
      a.name.localeCompare(b.name)
  );
  const toPay = rows.reduce((sum, r) => sum + r.toPayPaise, 0);
  const matches: Record<Filter, (r: PayHospitalRow) => boolean> = {
    needs: (r) => r.toPayPaise > 0,
    asked: (r) => r.request !== null && r.toPayPaise > 0,
    all: () => true,
  };
  const count = (f: Filter) => rows.filter(matches[f]).length;

  const [filter, setFilter] = useState<Filter>(toPay > 0 ? "needs" : "all");
  const [openId, setOpenId] = useState<string | null>(null);
  // A link's ?view=, applied in render: this screen may already be mounted.
  const viewParam = useSearchParams().get("view");
  const [appliedView, setAppliedView] = useState<string | null>(null);
  if (viewParam !== appliedView) {
    setAppliedView(viewParam);
    if (viewParam === "requested") setFilter("asked");
    else if (viewParam === "owed") setFilter("needs");
    else if (viewParam) setFilter("all");
  }
  const { rows: page, pager } = usePagedList(rows.filter(matches[filter]), {
    storageKey: "admin-hospital-payouts",
    resetKey: `${appliedView ?? ""}|${filter}`,
  });

  if (!hospitals) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white" data-testid="pay-hospitals">
        <EmptyState
          icon="fa-triangle-exclamation"
          title="We couldn't work out what hospitals are owed"
          body="Nothing is shown rather than a figure that may be wrong. Refresh the page to try again."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="pay-hospitals">
      <section className="rounded-2xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
          {toPay > 0
            ? `You have ${formatInr(toPay)} to pay to ${plural(count("needs"), "hospital")}.`
            : rows.length > 0
              ? "Every hospital is paid."
              : "No hospital partners yet."}
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          A hospital earns its share when a patient it sent completes a session. Pay any time, whether or not they have
          asked.
        </p>
      </section>

      {rows.length > 0 && (
        <div>
          <FilterChips
            label="Filter hospitals"
            value={filter}
            onChange={setFilter}
            choices={[
              { key: "needs", label: "To pay", count: count("needs") },
              { key: "asked", label: "Asked to be paid", count: count("asked") },
              { key: "all", label: "Everyone", count: rows.length },
            ]}
          />
          {page.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white">
              <EmptyState
                icon="fa-circle-check"
                title="Nobody here"
                body={
                  filter === "asked"
                    ? "No hospital is waiting on a pay request."
                    : "Every hospital is paid. New sessions show here once they are done."
                }
              />
            </div>
          ) : (
            <ul className="space-y-3">
              {page.map((h) => {
                const open = openId === h.id;
                const last = h.payments[0];
                return (
                  <li key={h.id} data-testid="pay-hospital-row" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-bold text-slate-900 [overflow-wrap:anywhere]">{h.name}</h3>
                        <p className="text-sm text-slate-500">
                          {plural(h.sessions.length, "session")} done.{" "}
                          {last
                            ? `Last paid ${formatInr(last.amountPaise)} on ${formatClinicDate(last.at)}${last.via ? ` (${last.via})` : ""}.`
                            : "Never paid yet."}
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
                        {plural(h.sessionsWithNoShare, "session")} finished before a share was set, so nothing is counted for{" "}
                        {h.sessionsWithNoShare === 1 ? "it" : "them"}.
                      </p>
                    )}

                    {h.toPayPaise <= 0 && h.overpaidPaise <= 0 ? (
                      <p
                        className={`mt-3 text-sm ${h.earnedPaise > 0 ? "font-semibold text-emerald-700" : "text-slate-600"}`}
                        data-testid="hospital-figures"
                      >
                        {h.earnedPaise > 0 && <i aria-hidden className="fa-solid fa-check mr-1.5" />}
                        {h.earnedPaise > 0 ? "Paid up" : "Nothing earned yet"}
                      </p>
                    ) : (
                      <dl className="mt-3 flex flex-wrap items-end gap-x-7 gap-y-2" data-testid="hospital-figures">
                        <Figure label="They earned" value={formatInr(h.earnedPaise)} />
                        <Figure label="Paid so far" value={formatInr(h.paidPaise)} />
                        {h.overpaidPaise > 0 ? (
                          <Figure label="Paid too much" value={formatInr(h.overpaidPaise)} strong />
                        ) : (
                          <Figure label="You pay" value={formatInr(h.toPayPaise)} strong />
                        )}
                      </dl>
                    )}
                    {h.takenBackPaise > 0 && (
                      <p className="mt-2 text-sm text-slate-600">
                        {h.overpaidPaise > 0
                          ? "A session they were already paid for was refunded or reopened. It comes off their next payment by itself."
                          : `${formatInr(h.takenBackPaise)} is already taken off, for a session refunded after they were paid for it.`}
                      </p>
                    )}

                    {(h.sessions.length > 0 || h.payments.length > 0) && (
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : h.id)}
                        className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 hover:underline"
                      >
                        {open ? "Hide the details" : h.payments.length > 0 ? "See sessions and payments" : "See the sessions"}
                        <i aria-hidden className={`fa-solid fa-chevron-down text-[10px] transition ${open ? "rotate-180" : ""}`} />
                      </button>
                    )}
                    {open && (
                      <div className="mt-2 space-y-5 rounded-xl bg-slate-50 p-4">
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
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <ListPager pager={pager} noun="hospital" />
        </div>
      )}
    </div>
  );
}
