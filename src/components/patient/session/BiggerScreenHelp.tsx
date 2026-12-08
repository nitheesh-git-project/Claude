"use client";

import { useSyncExternalStore } from "react";
import QrCode from "@/components/patient/QrCode";
import { SECOND_SCREEN_HELP, companionShortLink } from "@/lib/companionScreen";

const noSubscribe = () => () => {};
const readOrigin = () => window.location.origin;
const serverOrigin = () => "";

/**
 * "Use a bigger screen", folded, under the live check on a phone only (the
 * live check banner sends patients here, so the help lives here rather than
 * on every page). The call stays on the phone; a short link to type on a
 * laptop, tablet or TV and a QR code for the same. Hidden from md up: a
 * bigger screen is already one. Outside the display-only live area, so the
 * live screen itself still has nothing to press.
 */
export default function BiggerScreenHelp() {
  const origin = useSyncExternalStore(noSubscribe, readOrigin, serverOrigin);
  const shortLink = origin ? companionShortLink(origin) : null;
  return (
    <details data-testid="guided-check-bigger" className="group mx-4 mb-8 rounded-2xl border border-[#334155] px-4 py-1 md:hidden">
      <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-base font-semibold text-[#5eead4] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4]">
        {SECOND_SCREEN_HELP.bigger}
        <span aria-hidden="true" className="no-underline group-open:rotate-180">▾</span>
      </summary>
      <div className="flex items-start gap-4 border-t border-[#334155] pb-3 pt-3">
        <div className="min-w-0 flex-1 space-y-2">
          <p data-testid="guided-check-help" className="text-base leading-relaxed text-[#e2e8f0]">
            {SECOND_SCREEN_HELP.twoDevices}
          </p>
          {shortLink && (
            <p className="text-sm text-[#cbd5e1]">
              {SECOND_SCREEN_HELP.scan}{" "}
              <span data-testid="guided-check-short-link" className="break-all font-mono text-base font-bold text-white">
                {shortLink.display}
              </span>
            </p>
          )}
        </div>
        {shortLink && (
          <span data-testid="guided-check-qr" className="shrink-0">
            <QrCode text={shortLink.href} label={`QR code for ${shortLink.display}`} size={112} />
          </span>
        )}
      </div>
    </details>
  );
}
