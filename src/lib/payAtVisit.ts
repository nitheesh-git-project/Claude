// What a patient is told a cash home visit is, on every surface they see.
//
// A home visit can be settled in cash at the door instead of online. It used
// to be called "Pay at the door" in the booking wizard and on the programme
// widget, "Cash on visit" in the detail modal and "Pay at the visit" on the
// session card, so the same visit read three ways depending on the screen.
// One label, defined here and used by each of them. The admin screens keep
// the operational "Cash on visit" -- this is the patient's word.

export const PAY_AT_VISIT_LABEL = "Pay at the visit";

/** The booking button's text once cash is chosen: `Book - pay ₹1,350 at the visit`. */
export function payAtVisitButtonLabel(formattedTotal: string): string {
  return `Book - pay ₹${formattedTotal} at the visit`;
}

/** The sentence under the choice card. */
export const PAY_AT_VISIT_EXPLAINER = "Nothing charged now. Your therapist collects cash at the visit.";
