// What a person does about a refund that Money -> Payments & refunds -> Refunds says "needs a look".
// No database in here.
//
// The row already carried the app's note on why it stopped ("Refunded on
// Razorpay against a programme..."), but not what to do next, so "Mark as
// dealt with" was the only thing on it and it read as the fix. These are the
// steps, in order, and the screen that owns them.

import { adminScreenHref } from "./adminNav";

export type RefundAttentionRow = {
  status: string;
  source: string;
  applied: string;
  against: "session" | "programme" | "home visits" | null;
  patientId: string | null;
  sessionCode: string | null;
};

export type RefundNextSteps = {
  steps: string[];
  link: { label: string; href: string } | null;
};

export function refundNextSteps(r: RefundAttentionRow): RefundNextSteps | null {
  const patient = r.patientId ? { label: "Open the patient", href: `/admin/dashboard/patients/${r.patientId}` } : null;
  const session = r.sessionCode
    ? { label: `Open ${r.sessionCode}`, href: adminScreenHref("sessions", "all", `session:${r.sessionCode}`) }
    : null;

  if (r.status === "failed" && r.source === "app") {
    return {
      steps: [
        "Ask the patient whether the card or bank account they paid with has changed - a closed account or expired card is the usual cause.",
        "Pay them back another way (a bank transfer or cash) and write down how, or start the refund again once their details are sorted.",
        "Then mark it dealt with, so it leaves this list.",
      ],
      link: session ?? patient,
    };
  }
  if (r.applied !== "needs_review") return null;

  if (r.against === "programme" || r.against === "home visits") {
    const what = r.against === "programme" ? "sessions" : "visits";
    return {
      steps: [
        `Open the patient and find the ${r.against === "programme" ? "programme" : "home-visit package"} this payment bought.`,
        `Cancel the ${what} the refund paid back, so they can't still be booked, and check the therapist's pay for any already delivered.`,
        "Then mark it dealt with.",
      ],
      link: patient,
    };
  }
  return {
    steps: [
      "Copy the payment ID above and look it up in the Razorpay dashboard to see who paid, how much and when.",
      "If it matches a booking here, check that booking's payment and refund look right.",
      "Then mark it dealt with.",
    ],
    link: patient,
  };
}
