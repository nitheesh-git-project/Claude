"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import Spinner from "@/components/system/Spinner";

/**
 * "Ask for a different physiotherapist" on an upcoming session that already
 * has one (QA Therapist Assign L7). It only tells the clinic: nothing changes
 * until an admin changes the therapist, and the patient never picks who. After
 * asking, the button gives way to a line saying the clinic has been told.
 */
export default function RequestDifferentTherapistButton({
  appointmentId,
  alreadyRequested,
}: {
  appointmentId: string;
  alreadyRequested: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(alreadyRequested);

  if (asked) {
    return (
      <p data-testid="different-therapist-asked" className="basis-full text-xs text-slate-600">
        You asked for a different physiotherapist. The clinic has been told and will be in touch.
      </p>
    );
  }

  async function ask() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/patient/request-different-therapist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        show(body.error ?? "We couldn't send your request. Please try again.", "error");
        return;
      }
      setAsked(true);
      show("We've told the clinic. They'll be in touch about who takes your session.");
      router.refresh();
    } catch {
      show("We couldn't send your request. Please check your connection and try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      data-testid="ask-different-therapist"
      onClick={ask}
      disabled={busy}
      className="text-sm font-semibold text-teal-700 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy ? (
        <span className="inline-flex items-center gap-2">
          <Spinner size={14} /> Sending...
        </span>
      ) : (
        "Ask for a different physiotherapist"
      )}
    </button>
  );
}
