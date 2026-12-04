"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import Spinner from "@/components/system/Spinner";
import {
  UNSERVABLE_REASON_LABELS,
  unservableAgeBadge,
  type UnservableReason,
} from "@/lib/paidUnservableVisit";

export type UnservableInfo = {
  reasons: UnservableReason[];
  offeredAt: string | null;
  /** How long it has waited since payment, in ms, worked out on the server. */
  ageMs: number | null;
  responseHours: number;
};

const BADGE_TONE: Record<"info" | "warn" | "bad", string> = {
  info: "bg-slate-100 text-slate-700",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-red-100 text-red-800",
};

/** The row chip: "Paid, can't serve - 5h", loud once past the response window. */
export function PaidUnservableChip({ info }: { info: UnservableInfo }) {
  const badge = unservableAgeBadge(info.ageMs, info.responseHours);
  return (
    <span
      className={`ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${BADGE_TONE[badge?.tone ?? "info"]}`}
      data-testid="paid-unservable-chip"
    >
      Paid, can&apos;t serve{badge ? ` - ${badge.label}` : ""}
    </span>
  );
}

/**
 * The drawer panel for a paid home visit the clinic cannot serve as booked.
 * "Tell the patient" re-derives the reasons on the server and opens the
 * patient's choice (a new time or a full refund); nothing else changes until
 * they answer.
 */
export default function PaidUnservableVisitPanel({
  appointmentId,
  info,
}: {
  appointmentId: string;
  info: UnservableInfo;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function tell() {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/admin/offer-new-time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId }),
    });
    setLoading(false);
    if (res.ok) {
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error ?? "Could not tell the patient. Please try again.");
  }

  return (
    <div className="mb-3 rounded-lg border border-red-200 bg-red-50/60 p-3" data-testid="paid-unservable-panel">
      <p className="text-xs font-bold text-red-800">Paid, but the clinic cannot serve this visit as booked</p>
      <ul className="mt-1 list-disc pl-4 text-xs text-slate-700">
        {info.reasons.map((r) => (
          <li key={r}>{UNSERVABLE_REASON_LABELS[r]}</li>
        ))}
      </ul>
      {info.offeredAt ? (
        <p className="mt-2 text-xs text-slate-700" data-testid="paid-unservable-told">
          The patient has been told and can pick a new time or take a full refund on their dashboard.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={tell}
            disabled={loading}
            className="bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"
          >
            {loading ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner /> Telling…
              </span>
            ) : (
              "Tell the patient"
            )}
          </button>
          <span className="text-[11px] text-slate-500">
            Emails them both options. They have {info.responseHours} hour{info.responseHours === 1 ? "" : "s"} to answer.
          </span>
          {error && (
            <span role="alert" className="text-[11px] text-red-600">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
