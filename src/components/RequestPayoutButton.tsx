"use client";

import { useState } from "react";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/useRouter";
import Spinner from "@/components/system/Spinner";

/** On the Earnings page's teal card, so it is drawn for it. A therapist and a
 *  hospital ask the same way; only the route differs. */
export default function RequestPayoutButton({
  owedPaise,
  requestStatus,
  payee = "therapist",
}: {
  owedPaise: number;
  requestStatus: "none" | "pending" | "reviewing";
  payee?: "therapist" | "hospital";
}) {
  const [loading, setLoading] = useState(false);
  const { show } = useToast();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleRequest() {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/${payee}/request-payout`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Could not send the request. Please try again.");
      if (res.status === 409) {
        // Another tab (or a stale cache of this page) already sent one --
        // refresh so this button reflects that instead of still inviting a
        // second request.
        router.refresh();
      }
      return;
    }
    show("Payout requested. The clinic will review it.");
    router.refresh();
  }

  // Nothing to ask for, or already asked: the card this sits in says which,
  // so there is no button that cannot be pressed.
  if (requestStatus !== "none" || owedPaise <= 0) return null;

  return (
    <div className="flex w-full flex-col gap-1.5 sm:w-auto">
      <button
        type="button"
        onClick={handleRequest}
        disabled={loading}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-base font-bold text-teal-800 transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-teal-700 disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto"
      >
        {loading ? (
          <span className="inline-flex items-center gap-1.5">
            <Spinner /> Sending…
          </span>
        ) : (
          "Request payout"
        )}
      </button>
      {error && (
        <span role="alert" className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
