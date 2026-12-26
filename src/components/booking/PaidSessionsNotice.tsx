"use client";

import { useEffect, useState } from "react";
import ProgressLink from "@/components/system/ProgressLink";
import { PROGRAMME_BOOKING_HREF } from "@/lib/emptyTabAction";
import { NO_PAID_SESSIONS, paidSessionsLine, type PaidSessions } from "@/lib/paidSessions";

/**
 * Said on every screen that would charge a patient for a session while they
 * still have paid ones left to book: use those first. It informs and offers
 * the free way in; it never blocks, because booking another on purpose (for
 * somebody in the family, say) is fine.
 */
export default function PaidSessionsNotice({ paid, className = "" }: { paid: PaidSessions; className?: string }) {
  const line = paidSessionsLine(paid);
  if (!line) return null;
  return (
    <section
      data-testid="paid-sessions-notice"
      aria-label="Sessions you have already paid for"
      className={`flex flex-col gap-3 rounded-2xl border-2 border-teal-600 bg-teal-50 p-4 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="min-w-0">
        <p className="text-base font-bold text-slate-900">{line}</p>
        <p className="mt-0.5 text-sm text-slate-700">Use those first - there is nothing more to pay. Booking here is a new payment.</p>
      </div>
      <ProgressLink
        href={PROGRAMME_BOOKING_HREF}
        className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-5 text-base font-bold text-white transition hover:bg-teal-800"
      >
        Use a paid one
        <i aria-hidden className="fa-solid fa-arrow-right text-sm" />
      </ProgressLink>
    </section>
  );
}

/** What the signed-in patient has left, for a wizard on a page cached for
 *  everybody. A check that couldn't run says nothing rather than "none". */
export function usePaidSessions(signedIn: boolean): PaidSessions {
  const [paid, setPaid] = useState<PaidSessions>(NO_PAID_SESSIONS);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    fetch("/api/patient/paid-sessions")
      .then((res) => (res.ok ? res.json() : NO_PAID_SESSIONS))
      .then((d: PaidSessions) => {
        if (live) setPaid({ sessions: Number(d.sessions) || 0, visits: Number(d.visits) || 0 });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [signedIn]);
  return signedIn ? paid : NO_PAID_SESSIONS;
}
