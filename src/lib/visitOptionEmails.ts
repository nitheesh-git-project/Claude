// The two emails the booking follow-ups send (QA Booking M2, M5), in the same
// shape as sessionChangeEmails.ts: no condition, concern or notes, every typed
// value escaped, unit-tested.
//
//  - a paid home visit the clinic cannot serve as booked: the options (a new
//    time or a full refund), the window, and a promise that nothing changes
//    until the patient answers;
//  - a programme's physiotherapist changed: who it is now. A change of
//    therapist is never made silently.

import { escapeHtml, layout, type Email, type EmailBrand } from "@/lib/legalEmails";
import { unservablePatientMessage, type UnservableReason } from "@/lib/paidUnservableVisit";

function button(url: string, label: string): string {
  return `<a href="${escapeHtml(url)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">${escapeHtml(label)}</a>`;
}

export type VisitNeedsNewTimeFacts = {
  name: string;
  /** The time the patient booked, already formatted in the clinic's zone. */
  when: string;
  reasons: UnservableReason[];
  responseHours: number;
  dashboardUrl: string;
};

export function visitNeedsNewTimeEmail(brand: EmailBrand, f: VisitNeedsNewTimeFacts): Email {
  const message = unservablePatientMessage(f.reasons, f.responseHours);
  const subject = `Your home visit on ${f.when} needs a new time`;
  const text =
    `Hello ${f.name},\n\n${message.detail}\n\n` +
    `The visit you booked was for ${f.when}.\n\nOpen your dashboard to choose: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    message.title,
    [
      `Hello ${escapeHtml(f.name)},`,
      escapeHtml(message.detail),
      `The visit you booked was for <strong>${escapeHtml(f.when)}</strong>.`,
      button(f.dashboardUrl, "Choose a new time or a refund"),
    ],
    "You are receiving this because you paid for a home visit. Your health details are never sent by email; they stay on your dashboard."
  );
  return { subject, text, html };
}

export type TherapistChangedFacts = {
  name: string;
  programmeTitle: string;
  /** The physiotherapist now on the programme. */
  newTherapistName: string;
  dashboardUrl: string;
};

export function programmeTherapistChangedEmail(brand: EmailBrand, f: TherapistChangedFacts): Email {
  const subject = `Your physiotherapist for ${f.programmeTitle} has changed`;
  const body =
    `Your physiotherapist for ${f.programmeTitle} is now ${f.newTherapistName}. ` +
    "Sessions you've already had keep the physiotherapist who ran them; sessions still to come will be with the new one. " +
    "If you'd rather not change, reply to this email or contact us and we'll talk it through.";
  const text = `Hello ${f.name},\n\n${body}\n\nYour dashboard: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Your physiotherapist has changed",
    [`Hello ${escapeHtml(f.name)},`, escapeHtml(body), button(f.dashboardUrl, "Open your dashboard")],
    "You are receiving this because you have a treatment programme. Your health details are never sent by email; they stay on your dashboard."
  );
  return { subject, text, html };
}
