"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import DeclineApplicationDialog from "@/components/admin/DeclineApplicationDialog";

export default function LeadStatusButtons({
  leadId,
  status,
  name,
}: {
  leadId: string;
  status: string;
  name: string;
}) {
  // Prop-derived base: the next status is fully known client-side the
  // moment a button is clicked, so the button set updates instantly instead
  // of waiting on the fetch + router.refresh() round trip. Reverts to the
  // real prop on failure (no refresh happens); matches the new prop on
  // success once router.refresh() lands.
  const [optimisticStatus, setOptimisticStatus] = useOptimistic(status);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [declineOpen, setDeclineOpen] = useState(false);
  const router = useRouter();

  // Declining asks why (DeclineApplicationDialog) and lands the inquiry on
  // People -> Declined; "I've contacted them" stays one tap.
  function setStatus(newStatus: "contacted") {
    setError(null);
    startTransition(async () => {
      setOptimisticStatus(newStatus);
      const res = await fetch("/api/admin/update-lead-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, status: newStatus }),
      });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not update. Please try again.");
      }
    });
  }

  if (optimisticStatus === "declined") {
    return null;
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {optimisticStatus === "new" && (
        <button
          onClick={() => setStatus("contacted")}
          disabled={isPending}
          className="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-200 disabled:opacity-60"
        >
          I&apos;ve contacted them
        </button>
      )}
      <button
        type="button"
        onClick={() => setDeclineOpen(true)}
        disabled={isPending}
        className="min-h-11 rounded-xl bg-red-50 px-4 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
      >
        Decline
      </button>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
      {declineOpen && (
        <DeclineApplicationDialog
          kind="hospital"
          name={name}
          endpoint="/api/admin/update-lead-status"
          body={{ leadId, status: "declined" }}
          onClose={() => setDeclineOpen(false)}
          onDeclined={() => {
            setDeclineOpen(false);
            startTransition(() => {
              setOptimisticStatus("declined");
              router.refresh();
            });
          }}
        />
      )}
    </div>
  );
}
