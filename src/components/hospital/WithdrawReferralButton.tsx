"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/useRouter";
import { useConfirm } from "@/lib/useConfirm";

export default function WithdrawReferralButton({
  referralId,
}: {
  referralId: string;
}) {
  // The parent only renders this button while the referral is still
  // pending_review/therapist_assigned, so a real success unmounts it via
  // router.refresh() before this optimistic overlay would need to clear on
  // its own -- a failure just reverts to the base `false`. See
  // PatientActiveToggle's comment.
  const [optimisticWithdrawn, setOptimisticWithdrawn] = useOptimistic(false);
  const { show } = useToast();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { confirm, dialog } = useConfirm();

  async function handleWithdraw() {
    if (!(await confirm("Withdraw this referral? The clinic will no longer act on it.", { confirmLabel: "Withdraw", cancelLabel: "Keep it" }))) {
      return;
    }
    setError(null);
    startTransition(async () => {
      setOptimisticWithdrawn(true);
      let res: Response;
      try {
        res = await fetch("/api/hospital/withdraw-referral", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ referralId }),
        });
      } catch {
        // A rejected fetch -- offline, a dropped connection. This used to
        // escape the transition unhandled: the optimistic "Withdrawing..."
        // reverted silently, or stayed, with nothing said either way. The
        // request may still have landed, so refresh to show which.
        setError("Couldn't reach the clinic. Check your connection - the list below shows whether it was withdrawn.");
        router.refresh();
        return;
      }
      if (res.ok) {
        show("Referral withdrawn.");
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not withdraw. Please try again.");
        // A stale status snapshot (e.g. an invite went out moments ago) is
        // the most likely cause of a failure here -- refresh so this option
        // stops being offered once that's no longer true.
        router.refresh();
      }
    });
  }

  if (optimisticWithdrawn && !error) {
    return <span className="text-xs font-semibold text-slate-500">Withdrawing...</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleWithdraw}
        disabled={isPending}
        className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:border-red-400 hover:text-red-700 disabled:opacity-60"
      >
        Withdraw
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
      {dialog}
    </div>
  );
}
