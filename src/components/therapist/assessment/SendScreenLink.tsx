"use client";

import { useEffect, useState } from "react";
import { companionShortLink, shareScreenMessage, whatsAppShareHref } from "@/lib/companionScreen";
import { useToast } from "@/lib/toast";

/**
 * Sending the patient the screen link is one tap, wherever the therapist is:
 * the device's own share sheet where there is one (a phone or tablet),
 * WhatsApp with the message already written (the therapist picks the chat),
 * or the whole message copied to paste into the call's chat. Used on the
 * start panel and beside "What <name> sees" in the cockpit, so the two never
 * offer different ways.
 */
export default function SendScreenLink({
  firstName,
  tone = "light",
  onLink,
}: {
  firstName: string;
  tone?: "light" | "dark";
  /** The short link once the origin is known, for a caller that also prints it. */
  onLink?: (link: { display: string; href: string } | null) => void;
}) {
  const { show } = useToast();
  const [link, setLink] = useState<{ display: string; href: string } | null>(null);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    // The page's own origin and the device's share support, read once in the browser.
    const l = companionShortLink(window.location.origin);
    /* eslint-disable react-hooks/set-state-in-effect -- browser-only values, read once after mount */
    setLink(l);
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    /* eslint-enable react-hooks/set-state-in-effect */
    onLink?.(l);
    // onLink is a notification, not an input: read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const message = link ? shareScreenMessage(firstName, link.href) : null;

  async function copy() {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
      show(`Message copied - paste it into the call's chat for ${firstName}`);
    } catch {
      show(message);
    }
  }

  async function share() {
    if (!message) return;
    try {
      await navigator.share({ text: message });
    } catch (e) {
      // Closing the share sheet is a choice, not a failure.
      if (e instanceof DOMException && e.name === "AbortError") return;
      await copy();
    }
  }

  const dark = tone === "dark";
  const primary = dark
    ? "bg-teal-500 text-slate-950 hover:bg-teal-400 focus-visible:ring-teal-300"
    : "bg-teal-700 text-white hover:bg-teal-800 focus-visible:ring-teal-600 focus-visible:ring-offset-2";
  const secondary = dark
    ? "border border-slate-600 bg-[#334155] text-white hover:border-teal-300 focus-visible:ring-teal-300"
    : "border border-slate-300 bg-white text-slate-900 hover:border-teal-500 focus-visible:ring-teal-600";
  const base = "inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 disabled:opacity-60";

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="send-screen-link">
      {canShare && (
        <button type="button" data-testid="share-screen-send" onClick={() => void share()} disabled={!message} className={`${base} ${primary}`}>
          Send to {firstName}
        </button>
      )}
      {message && (
        <a
          href={whatsAppShareHref(message)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="share-screen-whatsapp"
          className={`${base} ${canShare ? secondary : primary}`}
        >
          Send on WhatsApp<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      <button type="button" data-testid="share-screen-copy" onClick={() => void copy()} disabled={!message} className={`${base} ${secondary}`}>
        Copy message
      </button>
    </div>
  );
}
