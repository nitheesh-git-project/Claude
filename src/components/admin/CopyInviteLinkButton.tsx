"use client";

import { useState } from "react";

export default function CopyInviteLinkButton({
  inviteToken,
}: {
  inviteToken: string;
}) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    const link = `${window.location.origin}/patient/register?ref=${inviteToken}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      onClick={handleCopy}
      className="min-h-11 text-sm font-semibold text-teal-700 hover:underline"
    >
      {copied ? "Copied!" : "Copy their sign-up link"}
    </button>
  );
}
