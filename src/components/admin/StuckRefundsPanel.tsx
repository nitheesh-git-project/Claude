"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import { useSaveSetting } from "@/lib/useSaveSetting";
import CopyText from "@/components/system/CopyText";
import { formatInr } from "@/lib/formatMoney";
import {
  MAX_STUCK_REFUND_ALERT_MINUTES,
  MIN_STUCK_REFUND_ALERT_MINUTES,
  ageBadge,
} from "@/lib/moneyWatch";

/**
 * Money -> Refunds, top: the refunds Razorpay has not answered, as a named
 * queue (QA Payment K3), and the account balance warning (K5/K6).
 *
 * "Check with Razorpay" asks the gateway what happened and acts on its answer
 * -- it records a refund that did go through and releases one that never
 * landed so it can be sent again. It never sends money. The limit past which a
 * refund raises an alert on Money is the clinic's own (K4); only a scope that
 * can change settings sees the box.
 */
export type StuckRefundRow = {
  id: string;
  purpose: string;
  paymentId: string;
  amountPaise: number;
  ageMinutes: number;
  overLimit: boolean;
};

export type BalanceBanner = { refusals: number; neededPaise: number } | null;

const PURPOSE_LABEL: Record<string, string> = {
  appointment: "Session",
  package_purchase: "Programme",
  home_visit_purchase: "Home visits",
};

export default function StuckRefundsPanel({
  rows,
  limitMinutes,
  balance,
  canManage,
  canEditSettings,
}: {
  rows: StuckRefundRow[];
  limitMinutes: number;
  balance: BalanceBanner;
  canManage: boolean;
  canEditSettings: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const saveSetting = useSaveSetting();
  const [busy, setBusy] = useState<string | null>(null);
  const [limit, setLimit] = useState(String(limitMinutes));
  const parsed = Number(limit);
  const limitUsable =
    Number.isInteger(parsed) && parsed >= MIN_STUCK_REFUND_ALERT_MINUTES && parsed <= MAX_STUCK_REFUND_ALERT_MINUTES;

  async function resolve(id: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/admin/refunds/resolve-stuck", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId: id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; outcome?: string };
      if (!res.ok) {
        show(data.error ?? "That didn't work. Please try again.", "error");
        return;
      }
      show(
        data.outcome === "recorded"
          ? "Razorpay had made this refund. It is now recorded."
          : "Razorpay never received this refund. It is released, so it can be sent again from the session.",
        "success"
      );
      router.refresh();
    } catch {
      show("We couldn't reach the server. Please try again.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function saveLimit() {
    if (!limitUsable) {
      show(`Enter a whole number of minutes between ${MIN_STUCK_REFUND_ALERT_MINUTES} and ${MAX_STUCK_REFUND_ALERT_MINUTES}.`, "error");
      return;
    }
    try {
      await saveSetting("stuck_refund_alert_minutes", parsed);
      router.refresh();
    } catch {
      /* the toast already said why */
    }
  }

  return (
    <div className="space-y-3" data-testid="stuck-refunds-panel">
      {balance && (
        <div role="status" data-testid="refund-balance-warning" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p className="font-semibold">The Razorpay balance looks too low to pay refunds.</p>
          <p className="mt-1">
            {balance.refusals} {balance.refusals === 1 ? "refund was" : "refunds were"} refused for want of balance - about{" "}
            {formatInr(balance.neededPaise)} is needed. Add funds in the Razorpay dashboard, then refund those sessions again. This clears by itself once a refund goes through.
          </p>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h3 className="font-display text-base font-bold text-slate-800">No answer from Razorpay</h3>
        <p className="mt-1 text-sm text-slate-600">
          A refund was sent and we never recorded what came back. Check each with Razorpay: if the money moved it is
          recorded, and if it never arrived it is released so it can be sent again.
        </p>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600" data-testid="stuck-refunds-empty">Every refund sent has an answer.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100" data-testid="stuck-refunds-list">
            {rows.map((r) => (
              <li key={r.id} data-testid="stuck-refund-row" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span
                  data-testid="stuck-refund-age"
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${r.overLimit ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}
                >
                  {ageBadge(r.ageMinutes)}
                </span>
                <span className="text-sm font-semibold text-slate-800">{PURPOSE_LABEL[r.purpose] ?? r.purpose}</span>
                <span className="text-sm text-slate-700">{formatInr(r.amountPaise)}</span>
                <CopyText value={r.paymentId} label="Copy payment id" />
                {r.overLimit && <span className="text-xs font-semibold text-red-700">Past your limit</span>}
                {canManage && (
                  <button
                    onClick={() => void resolve(r.id)}
                    disabled={busy === r.id}
                    className="ml-auto min-h-11 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    {busy === r.id ? "Checking..." : "Check with Razorpay"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">
          {canEditSettings ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="stuck-refund-limit" className="font-semibold text-slate-800">
                Alert me when a refund has no answer after
              </label>
              <input
                id="stuck-refund-limit"
                inputMode="numeric"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                className="h-11 w-24 rounded-xl border border-slate-300 px-3 text-sm"
              />
              <span>minutes</span>
              <button
                onClick={() => void saveLimit()}
                disabled={!limitUsable}
                className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Save
              </button>
            </div>
          ) : (
            <p>Money alerts you when a refund has had no answer for {limitMinutes} minutes.</p>
          )}
        </div>
      </div>
    </div>
  );
}
