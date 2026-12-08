// The patient's one next step, named at the top of Overview (owner-approved
// UX change, Dec 2026).
//
// Overview grew one block per thing a patient might need to do -- a payment
// waiting, a payment the clinic could not find, the get-ready list, a plan to
// answer, a health profile to finish, programme sessions to book -- and each
// is right where it is. What no block says is which one matters most right
// now, so a patient with three of them open had to work it out. This picks
// one, by a fixed order of urgency, and the card says it in a sentence with
// one button.
//
// It never repeats a block's controls: its button goes to where the step is
// done (an anchor on this screen, or the page that owns it). Nothing waiting
// is no card at all -- a card that says "nothing to do" is a card about a
// thing that is not happening.
//
// Dependency-free, unit-tested. Labels arrive already formatted (dates in the
// clinic's zone are the caller's job, through formatDateTime/formatSlotTime).

export type NextStepKind =
  | "join"
  | "pay"
  | "payment_not_found"
  | "answer_suggestion"
  | "get_ready"
  | "finish_profile"
  | "book_programme"
  | "book_first";

export type NextStep = {
  kind: NextStepKind;
  title: string;
  detail: string;
  cta: string;
  href: string;
};

export type NextStepInput = {
  /** A video session whose join button is on this screen now. */
  joinSessionWhen: string | null;
  /** That session's start time has passed: it is under way, not coming up.
   *  Read on staging (Dec 2026), the card said "Your session is coming up"
   *  five minutes into the call. */
  joinSessionStarted?: boolean;
  /** That session is held until it is paid: its button says "Pay to unlock",
   *  so "go to the join button" would send the patient to a locked door. */
  joinHeldForPayment?: boolean;
  /** Sessions waiting for payment, earliest first, as "<concern>, <when>". */
  awaitingPayment: { label: string; href: string }[];
  /** The clinic could not find a pay-later payment the patient declared. */
  payLaterRejected: boolean;
  /** Something in Suggested Sessions waits on the patient's answer. */
  suggestion: { kind: "plan" } | { kind: "times"; count: number } | null;
  /** The get-ready list is showing and not yet ticked off. */
  getReadyWhen: string | null;
  /** The health profile is the patient's to fill and is not finished. */
  profileQuestionsLeft: number | null;
  /** Programme sessions paid for and not yet booked. */
  unbookedSessions: number;
  /** Nothing booked at all: no upcoming session and no join. */
  nothingBooked: boolean;
};

/** The most urgent step, or null when nothing is waiting on the patient. */
export function patientNextStep(input: NextStepInput): NextStep | null {
  // A call that is about to start beats everything: it cannot wait. Unless
  // it is held for payment - then paying is the step, and the pay branch
  // below names it.
  if (input.joinSessionWhen && !input.joinHeldForPayment) {
    if (input.joinSessionStarted) {
      return {
        kind: "join",
        title: "Your session has started",
        detail: `It began ${input.joinSessionWhen}. The join button is just below.`,
        cta: "Go to the join button",
        href: "#home-join",
      };
    }
    return {
      kind: "join",
      title: "Your session is coming up",
      detail: `Your session is ${input.joinSessionWhen}. The join button is just below.`,
      cta: "Go to the join button",
      href: "#home-join",
    };
  }
  // A booked time the patient will lose without paying.
  const pay = input.awaitingPayment[0];
  if (pay) {
    const more = input.awaitingPayment.length - 1;
    return {
      kind: "pay",
      title: "Pay to keep your time",
      detail: `${pay.label} is waiting for payment${more > 0 ? `, and ${more} more` : ""}.`,
      cta: "Pay now",
      href: pay.href,
    };
  }
  // Money the patient thinks is settled and the clinic could not find.
  if (input.payLaterRejected) {
    return {
      kind: "payment_not_found",
      title: "Check a payment you told us about",
      detail: "We couldn't find it. The reason, and how to settle, are on your pay-later card.",
      cta: "See what to do",
      href: "#pay-later",
    };
  }
  if (input.suggestion) {
    return input.suggestion.kind === "plan"
      ? {
          kind: "answer_suggestion",
          title: "Your physiotherapist suggested a plan",
          detail: "Have a look and decide whether to go ahead.",
          cta: "Review the plan",
          href: "/patient/dashboard/suggested",
        }
      : {
          kind: "answer_suggestion",
          title: "Pick from suggested times",
          detail: `Your physiotherapist suggested ${input.suggestion.count} time${input.suggestion.count === 1 ? "" : "s"} for your programme.`,
          cta: "Choose a time",
          href: "/patient/dashboard/suggested",
        };
  }
  if (input.getReadyWhen) {
    return {
      kind: "get_ready",
      title: "Have a few things ready",
      detail: `Your session is ${input.getReadyWhen}. Tick off the short list so the call can start straight away.`,
      cta: "See the list",
      href: "#get-ready",
    };
  }
  if (input.profileQuestionsLeft !== null && input.profileQuestionsLeft > 0) {
    return {
      kind: "finish_profile",
      title: "Finish your health profile",
      detail: `${input.profileQuestionsLeft} question${input.profileQuestionsLeft === 1 ? "" : "s"} left, so your physiotherapist has the full picture.`,
      cta: "Continue",
      href: "/patient/dashboard/health-profile",
    };
  }
  if (input.unbookedSessions > 0) {
    return {
      kind: "book_programme",
      title: "Book your programme sessions",
      detail: `You have ${input.unbookedSessions} paid session${input.unbookedSessions === 1 ? "" : "s"} still to book.`,
      cta: "Pick times",
      href: "/patient/dashboard/packages",
    };
  }
  if (input.nothingBooked) {
    return {
      kind: "book_first",
      title: "Book a session",
      detail: "Nothing is booked yet. Pick a time that suits you.",
      cta: "Book now",
      href: "/patient/dashboard/book",
    };
  }
  return null;
}
