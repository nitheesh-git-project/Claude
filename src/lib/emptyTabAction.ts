import type { SuggestedTeaser } from "./suggestedTeaser";

export type EmptyTabAction = { line: string | null; label: string; href: string; icon: string };

/** Where a patient with sessions already paid for picks their times. */
export const PROGRAMME_BOOKING_HREF = "/patient/dashboard/packages#your-packages";

/**
 * Where an empty patient tab sends the person instead. Never to another empty
 * page: a recommendation is offered only when one is waiting, a session only
 * when one is booked, and booking is the answer for everybody else. Somebody
 * with programme sessions left is sent to those, never to a page that would
 * charge them for one.
 */
export function emptyTabAction(input: {
  waiting: SuggestedTeaser | null;
  /** The next session as the patient reads it, "Mon 12 Jan, 6:00 pm". */
  nextSessionWhen: string | null;
  /** Sessions left to book in programmes they already own. */
  leftToBook?: number;
  bookHref: string;
}): EmptyTabAction {
  if (input.waiting) {
    return {
      line: input.waiting.kind === "plan" ? "Your physiotherapist has recommended one for you." : "Your physiotherapist has suggested some times.",
      label: input.waiting.kind === "plan" ? "See what they recommend" : "See the times",
      href: "/patient/dashboard/suggested",
      icon: "fa-arrow-right",
    };
  }
  if (input.nextSessionWhen) {
    return {
      line: `Your next session is ${input.nextSessionWhen}.`,
      label: "See your session",
      href: "/patient/dashboard/sessions",
      icon: "fa-arrow-right",
    };
  }
  if (input.leftToBook) {
    return {
      line: `You have ${input.leftToBook} ${input.leftToBook === 1 ? "session" : "sessions"} left to book in your programme.`,
      label: "Pick a time",
      href: PROGRAMME_BOOKING_HREF,
      icon: "fa-arrow-right",
    };
  }
  return { line: null, label: "Book a session", href: input.bookHref, icon: "fa-plus" };
}
