// The ways to reach the clinic that /contact lists, from Settings -> Brand &
// Contact Details.
//
// The same reading as the footer and every other contact link on the site
// (contactLinks.ts): **unset means absent.** The shipped phone and WhatsApp
// numbers are "+91 XXXXX XXXXX" placeholders, and a contact page that
// offers a dead number is worse than one that offers two real ways in. The
// order is the order people here reach for: WhatsApp, a call, then email.
// Dependency-free so it is tested without rendering.

import { hasRealEmail, telHref, whatsappHref } from "./contactLinks";

export const CONTACT_WHATSAPP_GREETING = "Hello, I have a question.";

export interface ContactChannel {
  key: "whatsapp" | "call" | "email";
  title: string;
  /** What is shown: the number or the address itself. */
  value: string;
  href: string;
  /** Verb-first text for the card's link. */
  action: string;
  /** WhatsApp leaves the site; a call or an email opens an app instead. */
  newTab: boolean;
}

export function contactChannels(input: {
  whatsappNumber?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}): ContactChannel[] {
  const channels: ContactChannel[] = [];
  const whatsapp = whatsappHref(input.whatsappNumber, CONTACT_WHATSAPP_GREETING);
  if (whatsapp) {
    channels.push({
      key: "whatsapp",
      title: "WhatsApp",
      value: (input.whatsappNumber ?? "").trim(),
      href: whatsapp,
      action: "Chat on WhatsApp",
      newTab: true,
    });
  }
  const call = telHref(input.contactPhone);
  if (call) {
    channels.push({
      key: "call",
      title: "Phone",
      value: (input.contactPhone ?? "").trim(),
      href: call,
      action: "Call the clinic",
      newTab: false,
    });
  }
  const email = (input.contactEmail ?? "").trim();
  if (hasRealEmail(email)) {
    channels.push({
      key: "email",
      title: "Email",
      value: email,
      href: `mailto:${email}`,
      action: "Send an email",
      newTab: false,
    });
  }
  return channels;
}
