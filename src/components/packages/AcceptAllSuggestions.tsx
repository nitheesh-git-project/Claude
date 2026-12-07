"use client";

import { useRef, useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { leadTimeMsFromHours } from "@/lib/bookingSlots";
import { debugNow } from "@/lib/debugNow";
import { isActionable } from "@/lib/sessionSuggestions";

/**
 * "Accept all" for the times a physiotherapist proposed (owner-approved UX
 * change, Dec 2026): one tap instead of one per session. Each time still
 * goes through the same route as its own Accept button, one after another
 * -- the route is the authorization, the gap rules and the idempotency, and
 * a time that has come too close, or clashes, is refused there exactly as
 * it would be singly. What happened is said in numbers, and anything
 * refused stays on its own card to answer.
 */
export default function AcceptAllSuggestions({
  suggestions,
  leadTimeHours,
}: {
  suggestions: { id: string; slotTime: string }[];
  leadTimeHours: number;
}) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ booked: number; refused: number; offline: boolean } | null>(null);
  const actionable = suggestions.filter((s) =>
    isActionable({ status: "pending", slot_time: s.slotTime }, debugNow(), leadTimeMsFromHours(leadTimeHours))
  );
  if (actionable.length < 2 && !result) return null;

  async function acceptAll() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    let booked = 0;
    let refused = 0;
    let offline = false;
    for (const s of [...actionable].sort((a, b) => a.slotTime.localeCompare(b.slotTime))) {
      try {
        const res = await fetch("/api/patient/respond-suggestion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ suggestionId: s.id, answer: "accept" }),
        });
        if (res.ok) booked += 1;
        else refused += 1;
      } catch {
        offline = true;
        break;
      }
    }
    setResult({ booked, refused, offline });
    setBusy(false);
    inFlight.current = false;
    router.refresh();
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3" data-testid="accept-all-suggestions">
      {result ? (
        <p role="status" className="text-sm text-slate-800">
          {result.booked > 0 ? `${result.booked} ${result.booked === 1 ? "time" : "times"} booked.` : "Nothing was booked."}
          {result.refused > 0 ? ` ${result.refused} couldn't be booked - answer ${result.refused === 1 ? "it" : "them"} below.` : ""}
          {result.offline ? " We lost the connection part way - check your sessions, then try again." : ""}
        </p>
      ) : (
        <>
          <p className="min-w-0 flex-1 text-sm text-slate-800">
            {actionable.length} times proposed. Take them all in one go - each uses one session you already own.
          </p>
          <button
            type="button"
            onClick={acceptAll}
            disabled={busy}
            aria-busy={busy}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-60"
          >
            <i aria-hidden className="fa-solid fa-check-double text-xs" />
            {busy ? "Booking..." : `Accept all ${actionable.length}`}
          </button>
        </>
      )}
    </div>
  );
}
