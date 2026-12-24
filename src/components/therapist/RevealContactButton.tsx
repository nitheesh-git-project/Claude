"use client";

import { useRef, useState } from "react";
import { debugNowHeaders } from "@/lib/debugNow";

/**
 * Shows the masked number, and asks for the real one.
 *
 * The masked string is rendered by the server and is all that is in the
 * page: this component has nothing to un-hide locally, so revealing is a
 * round trip by construction rather than by convention. That is what makes
 * the log entry unavoidable -- there is no client-side path to the number
 * to forget to instrument.
 *
 * Guards the submit with a synchronous ref rather than a `disabled`
 * attribute, the rule the suggestion controls document: `disabled` lands a
 * render too late for a double tap, and a double tap here would write two
 * reveal rows for one ask and make the log read as harvesting.
 */
export default function RevealContactButton({
  appointmentId,
  masked,
}: {
  appointmentId: string;
  masked: string;
}) {
  const [phone, setPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);

  async function reveal() {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/therapist/reveal-contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...debugNowHeaders() },
        body: JSON.stringify({ appointmentId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not show the number.");
        return;
      }
      setPhone(data.phone as string);
    } catch {
      setError("Could not show the number. Check your connection.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  if (phone) {
    return (
      <a href={`tel:${phone}`} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-teal-700 hover:underline">
        <i aria-hidden className="fa-solid fa-phone text-[13px]" />
        {phone}
      </a>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-sm">
      {/* Only the end of it: enough to check it is the right person. */}
      <span className="text-slate-600">
        <span className="sr-only">Phone number ending </span>
        <span aria-hidden>…</span>
        {masked.slice(-3)}
      </span>
      <button
        type="button"
        onClick={reveal}
        disabled={loading}
        className="min-h-[44px] font-semibold text-teal-700 transition hover:text-teal-800 hover:underline disabled:opacity-60"
      >
        {loading ? "Showing…" : "Show number"}
      </button>
      {error && <span role="status" className="basis-full pb-1 text-[13px] font-semibold text-amber-800">{error}</span>}
    </span>
  );
}
