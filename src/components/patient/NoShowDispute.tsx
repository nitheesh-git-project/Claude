"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePrompt } from "@/lib/usePrompt";
import { formatClinicDateTime } from "@/lib/formatDateTime";

// On a missed session's card: what the clinic decided, or the way to say it
// was a mistake while that is still open. Plain wording, no blame -- the
// session may well have been missed through no fault of the patient's.

type State = {
  canDispute: boolean;
  closesAt: string | null;
  disputed: boolean;
  resolved: boolean;
  excused: boolean;
  excuseOutcome: string | null;
};

const EXCUSED_WORDS: Record<string, string> = {
  credit_restored: "The clinic has excused this one and returned the session to your programme.",
  refunded: "The clinic has excused this one and refunded you.",
  written_off: "The clinic has excused this one - you don't owe anything for it.",
  nothing_owed: "The clinic has excused this one.",
};

export default function NoShowDispute({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const { prompt, dialog } = usePrompt();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/patient/no-show-state?appointmentId=${appointmentId}`);
      if (res.ok) setState(await res.json());
    } catch {
      // Without it the card simply shows no dispute control.
    }
  }, [appointmentId]);

  useEffect(() => {
    // Reading from the server on mount: the sanctioned shape for a fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function dispute() {
    const reason = await prompt(
      "Tell us what happened - for example, that you were there and could not join. The clinic will look at it.",
      "",
      "What happened?"
    );
    if (reason === null) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/patient/dispute-no-show", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId, reason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not send that. Please try again.");
      return;
    }
    await load();
    router.refresh();
  }

  if (!state) return null;

  return (
    <div className="basis-full text-xs" data-testid="no-show-dispute">
      {state.excused ? (
        <p className="text-teal-800">{EXCUSED_WORDS[state.excuseOutcome ?? ""] ?? EXCUSED_WORDS.nothing_owed}</p>
      ) : state.disputed ? (
        <p className="text-slate-700">
          {state.resolved
            ? "You told us this was a mistake. The clinic reviewed it and kept it as a missed session - contact us if you'd like to talk it through."
            : "You told us this was a mistake. The clinic will review it and get back to you."}
        </p>
      ) : state.canDispute ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={dispute}
            disabled={busy}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {busy ? "Sending..." : "This was a mistake"}
          </button>
          {state.closesAt && <span className="text-slate-500">You can tell us until {formatClinicDateTime(state.closesAt)}.</span>}
        </div>
      ) : null}
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
      {dialog}
    </div>
  );
}
