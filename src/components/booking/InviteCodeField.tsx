"use client";

import { useRef, useState } from "react";
import { isWellFormedInviteCode, normalizeInviteCode } from "@/lib/inviteRewards";

/**
 * "Got a code from a friend?" on the booking wizard's pay step.
 *
 * Until this, a friend's invite code could only be entered on the patient's
 * dashboard -- and a new patient booking through the wizard reaches the
 * dashboard only after paying, at which point the code is refused because
 * they are no longer new. The one patient the invite exists for had no
 * moment at which it worked. By Step 3 the wizard has made their account,
 * so the claim here is the same claim the dashboard makes
 * (/api/patient/invite/claim, every rule inside `claim_invite()`), and the
 * quote is asked again so the welcome shows on the bill if it is the
 * largest discount.
 *
 * Collapsed like the promo field, for the same reason, unless the patient
 * arrived on a friend's link (`/book?invite=CODE`) -- then it is open with
 * the code in it, one tap from applied.
 */
export default function InviteCodeField({
  initialCode = "",
  onClaimed,
}: {
  /** From the invite link, already in the field. */
  initialCode?: string;
  /** Called once the code is attached, so the parent re-quotes. */
  onClaimed: () => void;
}) {
  const [open, setOpen] = useState(Boolean(initialCode));
  const [entry, setEntry] = useState(initialCode);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  // A disabled attribute lands a render too late to stop a double tap.
  const inFlight = useRef(false);

  async function claim() {
    if (inFlight.current) return;
    const code = normalizeInviteCode(entry);
    if (!isWellFormedInviteCode(code)) {
      setMessage({ ok: false, text: "That invite code isn't recognised." });
      return;
    }
    inFlight.current = true;
    setClaiming(true);
    setMessage(null);
    try {
      const res = await fetch("/api/patient/invite/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: data.error ?? "That code couldn't be applied." });
        return;
      }
      if (!data.claimed) {
        setMessage({ ok: false, text: data.message ?? "That code couldn't be applied." });
        return;
      }
      setClaimed(true);
      setMessage({
        ok: true,
        text: "Invite applied. The bill above takes off whichever of your discounts is largest.",
      });
      onClaimed();
    } catch {
      setMessage({ ok: false, text: "Could not reach the server. Please try again." });
    } finally {
      inFlight.current = false;
      setClaiming(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-semibold text-teal-800 underline underline-offset-2"
        data-testid="invite-code-open"
      >
        Got a code from a friend?
      </button>
    );
  }

  return (
    <div data-testid="invite-code-field">
      <label htmlFor="bw-invite-code" className="block text-sm font-semibold text-slate-900">
        Friend&apos;s invite code
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="bw-invite-code"
          value={entry}
          onChange={(e) => {
            setEntry(e.target.value);
            setMessage(null);
          }}
          disabled={claimed}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="ABCD-2345"
          className="min-h-12 flex-1 rounded-xl border border-slate-300 p-3 text-base uppercase disabled:bg-slate-50"
        />
        {!claimed && (
          <button
            type="button"
            onClick={claim}
            disabled={claiming}
            className="min-h-12 rounded-xl bg-slate-800 px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            {claiming ? "Checking…" : "Apply"}
          </button>
        )}
      </div>
      {message && (
        <p
          role="status"
          className={`mt-1.5 text-sm font-semibold ${message.ok ? "text-teal-800" : "text-red-700"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
