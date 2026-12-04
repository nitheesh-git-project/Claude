"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrompt } from "@/lib/usePrompt";
import { formatClinicDateTime } from "@/lib/formatDateTime";

// The no-show section of the session drawer: what the therapist said, what
// the patient said if they disputed it, and the one decision an admin takes --
// excuse it, or keep it. It loads its own state (see /api/admin/no-show-state)
// and renders a control only when that route says this admin may use it.

type State = {
  isNoShow: boolean;
  reason: string | null;
  excusedAt: string | null;
  excuseReason: string | null;
  excuseOutcome: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  disputeResolvedAt: string | null;
  lane: "package" | "home_visit" | "pay_later" | "paid" | "unpaid";
  payoutSettled: boolean;
  canExcuse: boolean;
  canAnswerDispute: boolean;
};

const LANE_EFFECT: Record<State["lane"], string> = {
  package: "The session goes back to the patient's programme balance.",
  home_visit: "The visit goes back to the patient's programme balance.",
  paid: "The patient is refunded in full.",
  pay_later: "What the patient owes for it is written off.",
  unpaid: "Nothing was paid, so nothing is returned.",
};

const OUTCOME_WORDS: Record<string, string> = {
  credit_restored: "Session returned to the programme",
  refunded: "Refunded",
  written_off: "Written off",
  nothing_owed: "Nothing was owed",
};

export default function NoShowPanel({ appointmentId, onChanged }: { appointmentId: string; onChanged?: () => void }) {
  const router = useRouter();
  const { prompt, dialog } = usePrompt();
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/no-show-state?appointmentId=${appointmentId}`);
      if (!res.ok) throw new Error("bad");
      setState(await res.json());
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [appointmentId]);

  useEffect(() => {
    // Reading from the server on mount: the sanctioned shape for a fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function post(path: string, reason: string) {
    setBusy(true);
    setError(null);
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId, reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save that. Please try again.");
      return;
    }
    await load();
    router.refresh();
    onChanged?.();
  }

  async function excuse() {
    if (!state) return;
    const reason = await prompt(
      `Excuse this no-show? ${LANE_EFFECT[state.lane]} Say why (this is recorded against your name).`,
      "",
      "For example: hospital emergency, confirmed by phone"
    );
    if (reason === null) return;
    await post("/api/admin/excuse-no-show", reason);
  }

  async function keep() {
    const reason = await prompt(
      "Keep this as a no-show? Say what you found, so the record shows why.",
      "",
      "For example: therapist waited 15 minutes and called twice"
    );
    if (reason === null) return;
    await post("/api/admin/resolve-no-show-dispute", reason);
  }

  if (loadError) {
    return <p className="text-[11px] text-slate-500">No-show details are unavailable just now.</p>;
  }
  if (!state || !state.isNoShow) return null;

  const openDispute = !!state.disputedAt && !state.disputeResolvedAt && !state.excusedAt;

  return (
    <div className="pt-3 border-t border-slate-100 space-y-2" data-testid="no-show-panel">
      <p className="font-bold text-slate-800">No-show</p>
      {state.reason && (
        <p className="text-[11px] text-slate-700">
          <span className="text-slate-500">Therapist said: </span>
          {state.reason}
        </p>
      )}
      {state.disputedAt && (
        <div className={`rounded-lg px-3 py-2 text-[11px] ${openDispute ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700"}`}>
          <p className="font-semibold">
            {openDispute ? "The patient disputes this" : "The patient disputed this"} ({formatClinicDateTime(state.disputedAt)})
          </p>
          {state.disputeReason && <p className="mt-0.5">{state.disputeReason}</p>}
          {!openDispute && !state.excusedAt && <p className="mt-0.5 text-slate-500">Reviewed - kept as a no-show.</p>}
        </div>
      )}
      {state.excusedAt ? (
        <div className="rounded-lg bg-teal-50 px-3 py-2 text-[11px] text-teal-900">
          <p className="font-semibold">
            Excused ({formatClinicDateTime(state.excusedAt)}){state.excuseOutcome ? ` - ${OUTCOME_WORDS[state.excuseOutcome] ?? state.excuseOutcome}` : ""}
          </p>
          {state.excuseReason && <p className="mt-0.5">{state.excuseReason}</p>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {state.canExcuse && (
            <button
              type="button"
              onClick={excuse}
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {busy ? "Saving..." : "Excuse this no-show"}
            </button>
          )}
          {openDispute && state.canAnswerDispute && (
            <button
              type="button"
              onClick={keep}
              disabled={busy}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Keep as a no-show
            </button>
          )}
        </div>
      )}
      {state.canExcuse && !state.excusedAt && (
        <p className="text-[11px] text-slate-500">
          {LANE_EFFECT[state.lane]}
          {state.payoutSettled && " This session's payout is already settled."}
        </p>
      )}
      {error && <p role="alert" className="text-[11px] text-red-600">{error}</p>}
      {dialog}
    </div>
  );
}
