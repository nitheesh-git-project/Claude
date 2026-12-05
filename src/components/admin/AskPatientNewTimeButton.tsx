"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import { useUnloadWarning } from "@/lib/useUnloadWarning";
import Spinner from "@/components/system/Spinner";

/**
 * "Ask patient to pick a new time" on a session whose physiotherapist can no
 * longer take it (QA Therapist Assign L3). Emails the patient and lets them
 * move the session past the usual cut-off without using their one free move.
 * The route re-judges that the session really is affected and answers 409
 * otherwise, so this button never has to be trusted.
 */
export default function AskPatientNewTimeButton({
  appointmentId,
  alreadyAsked,
}: {
  appointmentId: string;
  alreadyAsked: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(alreadyAsked);
  useUnloadWarning(busy);

  if (asked) {
    return (
      <p data-testid="ask-new-time-done" className="text-sm text-slate-700">
        The patient has been asked to pick a new time.
      </p>
    );
  }

  async function ask() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ask-patient-new-time", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId }),
        keepalive: true,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        show(body.error ?? "We couldn't send that request. Please try again.", "error");
        return;
      }
      setAsked(true);
      show("The patient has been asked to pick a new time.");
      router.refresh();
    } catch {
      show("We couldn't send that request. Please check your connection and try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      data-testid="ask-new-time"
      onClick={ask}
      disabled={busy}
      className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy && <Spinner size={14} />}
      Ask patient to pick a new time
    </button>
  );
}
