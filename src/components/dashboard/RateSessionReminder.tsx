"use client";

import { useState } from "react";
import Link from "next/link";
import SessionFeedbackForm from "@/components/SessionFeedbackForm";

export type RateReminderView = {
  appointmentId: string;
  /** "Wed 3 Dec, 6-7 pm, with Dr Anjali" -- formatted on the server in the
   *  clinic's zone (formatSessionWhen). */
  when: string;
  counterpartName: string | null;
  /** Other completed sessions still waiting for this person's rating. */
  more: number;
};

/**
 * Home's "How was your session?" card (rateReminder.ts), for the patient and
 * the therapist. The stars are right here -- the first tap is the rating --
 * and there is no dismiss: it stays until the session is rated.
 *
 * The page refreshes after a rating is sent, which moves the server's answer
 * on to the next unrated session or to none. The session just rated is held
 * here so its thank-you stays on screen, and the next one is offered as a
 * button rather than swapped in under the person's thumb.
 */
export default function RateSessionReminder({
  role,
  reminder,
  viewerName,
  sessionsHref,
}: {
  role: "patient" | "therapist";
  reminder: RateReminderView | null;
  viewerName: string | null;
  sessionsHref: string;
}) {
  const [held, setCurrent] = useState<RateReminderView | null>(reminder);
  const [sent, setSent] = useState(false);
  // A session that finished while Home was open arrives on the next refresh.
  const current = held ?? reminder;
  if (!current) return null;

  const next = sent && reminder && reminder.appointmentId !== current.appointmentId ? reminder : null;
  const heading = role === "patient" ? "How was your session?" : "How did the session go?";
  const why =
    role === "patient"
      ? "Tap the stars - it takes a few seconds and tells the clinic how it went."
      : "Tap the stars - your rating is for the clinic, and the patient never sees it.";

  return (
    <section
      aria-labelledby="rate-reminder-title"
      data-testid="rate-reminder"
      data-appointment={current.appointmentId}
      className="mb-6 rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"
        >
          <i className="fa-solid fa-star" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="rate-reminder-title" className="text-lg font-bold text-slate-900">
            {heading}
          </h2>
          <p className="mt-0.5 text-sm font-semibold text-slate-700">{current.when}</p>
          {!sent && <p className="mt-1 text-sm text-slate-600">{why}</p>}
        </div>
      </div>
      <div className="mt-3">
        <SessionFeedbackForm
          key={current.appointmentId}
          appointmentId={current.appointmentId}
          role={role}
          existingRating={null}
          existingFeedback={null}
          counterpartName={current.counterpartName}
          viewerName={viewerName}
          onSent={() => setSent(true)}
          bare
        />
      </div>
      {!sent && current.more > 0 && (
        <p className="mt-3 text-sm text-slate-600">
          {current.more === 1 ? "1 more session" : `${current.more} more sessions`} to rate after this one.{" "}
          <Link href={sessionsHref} className="font-semibold text-teal-800 underline underline-offset-2">
            See them all
          </Link>
        </p>
      )}
      {next && (
        <button
          type="button"
          data-testid="rate-reminder-next"
          onClick={() => {
            setCurrent(next);
            setSent(false);
          }}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          Rate your next session
          <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
