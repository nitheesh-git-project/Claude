"use client";

import { useState, useTransition } from "react";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/useRouter";
import { useConfirm } from "@/lib/useConfirm";

// Takes back a health-profile change that is still waiting for the clinic, so
// the sender can make a different one. The server only lets the sender do it
// and only while it is still pending; a stale page just gets a sentence back
// and a refresh.
export default function WithdrawChangeButton({
  endpoint,
  patientId,
}: {
  endpoint: string;
  /** Therapist side only: whose record. The patient route takes no id. */
  patientId?: string;
}) {
  const { show } = useToast();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { confirm, dialog } = useConfirm();

  async function handleWithdraw() {
    if (!(await confirm("Withdraw this change? Nothing is lost - the answers on file stay as they are."))) return;
    setError(null);
    startTransition(async () => {
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patientId ? { patientId } : {}),
        });
      } catch {
        setError("Couldn't reach the clinic. Check your connection - the page shows whether it was withdrawn.");
        router.refresh();
        return;
      }
      if (res.ok) {
        show("Change withdrawn. You can edit again.");
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not withdraw. Please try again.");
      }
      // Success or a stale view either way: show what is true now.
      router.refresh();
    });
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleWithdraw}
        disabled={isPending}
        className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60"
      >
        {isPending ? "Withdrawing..." : "Withdraw my change"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      )}
      {dialog}
    </div>
  );
}
