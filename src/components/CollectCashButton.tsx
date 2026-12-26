"use client";

import { useState } from "react";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/useRouter";
import ConfirmDialog from "@/components/ConfirmDialog";
import Spinner from "@/components/system/Spinner";
import { formatRupees } from "@/lib/formatMoney";

// The therapist's own confirmation that they took payment at the door. A
// single, fairly irreversible action -- see record-cash-collection's CAS
// guard -- so it goes through the same confirm-dialog pattern as
// CompleteSessionButton rather than firing on a plain click.
export default function CollectCashButton({
  appointmentId,
  amountPaise,
}: {
  appointmentId: string;
  amountPaise: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const { show } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleConfirm() {
    setLoading(true);
    setError(null);
    let res: Response;
    try {
      res = await fetch("/api/therapist/record-cash-collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The amount is not sent: the server derives it from the purchase.
        // The prop below is what to show on the button, not what to record.
        body: JSON.stringify({ appointmentId }),
      });
    } catch {
      // A request that never got an answer may still have landed. Refresh
      // rather than invite a second tap: the server refuses a second
      // collection, and the card will say which way it went.
      setLoading(false);
      setConfirming(false);
      setError("Couldn't reach the server. Refresh to see whether the cash was recorded before trying again.");
      return;
    }
    setLoading(false);
    setConfirming(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Could not record this. Please try again.");
      if (res.status === 409) router.refresh();
      return;
    }
    show("Cash collection recorded. It comes off your next payout.");
    // Recorded, but the programme's history entry could not be written.
    if (typeof data.warning === "string") show(data.warning, "error");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => setConfirming(true)}
        disabled={loading}
        className="min-h-[44px] rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:opacity-60"
      >
        {loading ? (
          <span className="inline-flex items-center gap-1.5">
            <Spinner /> Saving…
          </span>
        ) : (
          `Collect ₹${formatRupees(amountPaise)}`
        )}
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
      {confirming && (
        <ConfirmDialog
          message={`Confirm you collected ₹${formatRupees(amountPaise)} in cash for this visit? This can't be undone.`}
          onConfirm={handleConfirm}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
