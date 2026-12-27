"use client";

import { useState } from "react";
import { whatsappHref } from "@/lib/contactLinks";
import { whatsAppShareHref } from "@/lib/companionScreen";
import { referralInviteMessage } from "@/lib/referralReminder";

/**
 * A referred patient's sign-up link, and the way to send it. The app sends
 * nothing itself, so this opens the clinic's own WhatsApp on the patient's
 * number with the message written; without a number, WhatsApp asks who to.
 */
export default function CopyInviteLinkButton({
  inviteToken,
  patientName,
  phone,
  hospitalName,
}: {
  inviteToken: string;
  patientName: string;
  phone: string | null;
  hospitalName: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const link = () => `${window.location.origin}/patient/register?ref=${inviteToken}`;

  function handleSend() {
    const text = referralInviteMessage({
      firstName: patientName.trim().split(/\s+/)[0] ?? "",
      hospitalName,
      link: link(),
    });
    window.open(whatsappHref(phone, text) ?? whatsAppShareHref(text), "_blank", "noopener,noreferrer");
  }

  function handleCopy() {
    navigator.clipboard
      .writeText(link())
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setCopied(false));
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleSend}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800"
      >
        <i className="fa-solid fa-comment" aria-hidden="true" />
        Send by WhatsApp
      </button>
      <button
        type="button"
        onClick={handleCopy}
        className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-800 transition hover:border-teal-500"
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
