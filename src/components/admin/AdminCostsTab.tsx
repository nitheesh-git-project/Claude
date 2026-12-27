"use client";

import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import { useMemo, useState } from "react";
import { useRouter } from "@/lib/useRouter";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import Fold from "@/components/admin/Fold";
import { useConfirm } from "@/lib/useConfirm";
import {
  COST_CLASSES,
  COST_CLASS_HINTS,
  COST_CLASS_LABELS,
  DEFAULT_COST_CLASS,
  costClassOf,
  type CostClass,
  type FinanceExpenseRow,
} from "@/lib/financeMetrics";
import {
  EXPENSE_CATEGORIES,
  expensesByCategory,
  sumExpensesPaise,
} from "@/lib/operatingCosts";
import DateField from "@/components/system/DateField";
import { formatRupees } from "@/lib/formatMoney";

function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00+05:30`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Money -> This month -> Your costs: what turns "came in" into what was
 * really kept. Only hand-entered costs are rows; the payment fee is worked out
 * from the sessions paid online.
 */
export default function AdminCostsTab({
  expenses,
  gatewayFeePercent,
  todayIso,
}: {
  /** Widened to FinanceExpenseRow: `cost_class` is newer than the table, so a
   *  row from an unmigrated database arrives without it and reads as a
   *  running cost rather than crashing the screen. */
  expenses: FinanceExpenseRow[];
  gatewayFeePercent: number;
  /** Today in IST, from the server - a fresh Date here would disagree with
   *  the server's HTML at hydration. */
  todayIso: string;
}) {
  const router = useRouter();
  const [incurredOn, setIncurredOn] = useState(todayIso);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  // What kind of cost this is. It decides where the cost lands on Business
  // Health -- above or below the gross-profit line, inside break-even's fixed
  // costs, and whether EBITDA adds it back -- and there is no way to work it
  // out from the category: marketing is a running cost, a per-session licence
  // is a delivery cost, and both could be filed under Software.
  const [costClass, setCostClass] = useState<CostClass>(DEFAULT_COST_CLASS);
  const [description, setDescription] = useState("");
  const [amountRupees, setAmountRupees] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feeInput, setFeeInput] = useState(String(gatewayFeePercent));
  const [feeBusy, setFeeBusy] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [feeSaved, setFeeSaved] = useState(false);
  const { confirm, dialog } = useConfirm();

  // Totals and the by-category breakdown stay over every expense in
  // range; only the row list is paged.
  const { rows: expensePage, pager: expensePager } = usePagedList(expenses, {
    storageKey: "admin-expenses",
  });

  const totalPaise = useMemo(() => sumExpensesPaise(expenses), [expenses]);
  const byCategory = useMemo(() => expensesByCategory(expenses), [expenses]);

  // This year to date, so the strip says something about the current book
  // rather than every cost ever recorded.
  const thisYearPaise = useMemo(() => {
    const year = new Date(`${todayIso}T00:00:00+05:30`).getFullYear();
    return sumExpensesPaise(
      expenses.filter((e) => Number(e.incurred_on.slice(0, 4)) === year)
    );
  }, [expenses, todayIso]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!incurredOn) {
      setError("Pick the date this cost was incurred.");
      return;
    }

    const rupees = Number(amountRupees);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    // Rupees in the form, paise on the wire. Math.round because 19.99 * 100
    // is 1998.9999999999998 in binary floating point, and an amount column
    // must be an exact integer.
    const amountPaise = Math.round(rupees * 100);

    setBusy(true);
    try {
      const res = await fetch("/api/admin/expenses/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ incurredOn, category, description, amountPaise, costClass }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not save this cost.");
        return;
      }
      setDescription("");
      setAmountRupees("");
      // The class deliberately survives a save: somebody entering this
      // month's costs enters several of a kind in a row.
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveFee(e: React.FormEvent) {
    e.preventDefault();
    setFeeError(null);
    setFeeSaved(false);
    const percent = Number(feeInput);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setFeeError("Enter a percentage between 0 and 100.");
      return;
    }
    setFeeBusy(true);
    try {
      const res = await fetch("/api/admin/update-setting", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: "payment_gateway_fee_percent", value: percent }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeeError(json.error ?? "Could not save the fee.");
        return;
      }
      setFeeSaved(true);
      router.refresh();
    } catch {
      setFeeError("Could not reach the server. Check your connection and try again.");
    } finally {
      setFeeBusy(false);
    }
  }

  async function remove(e: FinanceExpenseRow) {
    if (!(await confirm(`Remove ${e.category}, ${formatInr(e.amount_paise)}?`, { confirmLabel: "Remove" }))) return;
    const { id } = e;
    setError(null);
    setDeletingId(id);
    try {
      const res = await fetch("/api/admin/expenses/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not remove this cost.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  }

  const field = "min-h-11 rounded-xl border border-slate-300 bg-white px-3";
  const month = todayIso.slice(0, 7);
  const thisMonthPaise = sumExpensesPaise(expenses.filter((e) => e.incurred_on.startsWith(month)));

  return (
    <div className="space-y-5">
      <SurfaceCard title="Add a cost" subtitle="Rent, salaries, ads: anything the clinic pays for. It comes off what you kept in the month you date it.">
        <form onSubmit={submit} className="space-y-4 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-slate-600">What for</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-slate-600">Amount (₹)</span>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className={field}
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-semibold text-slate-600">Date</span>
              {/* A button cannot carry `required`, so submit() checks it. */}
              <DateField value={incurredOn} onChange={setIncurredOn} ariaLabel="Date incurred" clearable={false} />
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-slate-600">Note (optional)</span>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. December rent"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={field}
              />
            </label>
          </div>
          <details className="group">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold text-teal-700 [&::-webkit-details-marker]:hidden">
              <i aria-hidden className="fa-solid fa-chevron-down text-[10px] transition group-open:rotate-180" />
              For your accountant: {COST_CLASS_LABELS[costClass].toLowerCase()}
            </summary>
            <label className="flex max-w-xl flex-col gap-1">
              <span className="font-semibold text-slate-600">What kind of cost</span>
              <select value={costClass} onChange={(e) => setCostClass(e.target.value as CostClass)} className={field}>
                {COST_CLASSES.map((c) => (
                  <option key={c} value={c}>
                    {COST_CLASS_LABELS[c]}
                  </option>
                ))}
              </select>
              <span className="text-slate-500">{COST_CLASS_HINTS[costClass]}</span>
            </label>
          </details>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 font-semibold text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-xl bg-teal-700 px-5 font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Add cost"}
          </button>
        </form>
      </SurfaceCard>

      <SurfaceCard
        title="Your costs"
        subtitle={
          expenses.length === 0
            ? undefined
            : `${formatInr(thisMonthPaise)} this month, ${formatInr(thisYearPaise)} this year, ${formatInr(totalPaise)} in all.`
        }
      >
        {expenses.length === 0 ? (
          <EmptyState
            icon="fa-receipt"
            title="No costs added yet"
            body="Until they are here, what you kept is higher than the real figure."
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 text-sm">
              {expensePage.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">
                      {e.category}
                      {e.description && <span className="font-normal text-slate-600"> · {e.description}</span>}
                    </span>
                    <span className="text-slate-500">
                      {formatDate(e.incurred_on)}
                      {costClassOf(e) !== DEFAULT_COST_CLASS && ` · ${COST_CLASS_LABELS[costClassOf(e)]}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="font-semibold tabular-nums text-slate-900">{formatInr(e.amount_paise)}</span>
                    <button
                      type="button"
                      onClick={() => remove(e)}
                      disabled={deletingId === e.id}
                      className="min-h-11 px-3 font-semibold text-red-700 transition hover:underline disabled:opacity-50"
                    >
                      {deletingId === e.id ? "Removing…" : "Remove"}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <ListPager pager={expensePager} noun="cost" />
          </>
        )}
      </SurfaceCard>
      {dialog}

      {byCategory.length > 1 && (
        <Fold title="What you spend most on" now={`${byCategory[0].category}, ${formatInr(byCategory[0].amountPaise)} in all`} icon="fa-chart-simple">
          <ul className="space-y-2.5 text-sm">
            {byCategory.map((c) => (
              <li key={c.category} className="flex items-center gap-3">
                <span className="w-32 shrink-0 truncate font-semibold text-slate-700">{c.category}</span>
                <span aria-hidden className="h-4 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-4 rounded-full bg-amber-500" style={{ width: `${(c.amountPaise / byCategory[0].amountPaise) * 100}%` }} />
                </span>
                <span className="w-24 text-right font-semibold tabular-nums text-slate-900">{formatInr(c.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      {/* Here rather than in Settings: whoever reconciles the costs knows what
          the processor charges. It is worked out per payment, so nobody can
          make it disappear by deleting a line. */}
      <Fold title="Payment fee" now={`${gatewayFeePercent}% of what patients pay online`} icon="fa-credit-card">
        <form onSubmit={saveFee} className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-slate-600">Fee (% of amount collected)</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={feeInput}
              onChange={(e) => {
                setFeeInput(e.target.value);
                setFeeSaved(false);
              }}
              className={`w-40 ${field}`}
            />
          </label>
          <button
            type="submit"
            disabled={feeBusy}
            className="min-h-11 rounded-xl border border-teal-700 px-4 font-semibold text-teal-800 transition hover:bg-teal-50 disabled:opacity-50"
          >
            {feeBusy ? "Saving…" : "Save fee"}
          </button>
          {feeSaved && !feeError && <span className="font-semibold text-emerald-700">Saved</span>}
          {feeError && <span className="font-semibold text-red-700">{feeError}</span>}
        </form>
        <p className="mt-3 text-sm text-slate-500">
          We take this off by itself, so never add it as a cost. Razorpay&apos;s usual rate is around 2% plus GST; check your
          own plan. Cash is not counted.
        </p>
      </Fold>
    </div>
  );
}
