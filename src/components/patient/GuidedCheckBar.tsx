"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LIVE_CHECK_BANNER_TEXT, liveCheckEndsPrefix, type LiveCheckBanner } from "@/lib/liveCheckBanner";
import { formatClinicTime } from "@/lib/formatDateTime";

/**
 * The live check banner (owner approved Dec 2026): on every patient page
 * while the physiotherapist has a guided check open. One solid teal banner
 * under the app header that stays as the page scrolls; the whole banner is
 * the link to the live check (/patient/dashboard/session), with View for
 * people who look for a button. The step it shows is the one the
 * physiotherapist is on; wider screens add the session's end time -- "Session
 * ends 6:30 pm", turning to "Session ended 6:30 pm" once that time passes
 * (the banner can stay the clinic's minutes after it).
 *
 * It goes by itself: the shell refreshes on the live display table, so End
 * removes it on every open page, and if End is never tapped it hides at
 * `hideAt` (the session's end time plus the clinic's minutes) -- timed here
 * against the server's clock, so a page left open does not keep it.
 *
 * The companion page itself is not under this shell, so the banner never
 * points at the page it is on. Announced once, politely; the dot does not
 * pulse under Reduce motion.
 */
export default function GuidedCheckBar({
  banner,
  serverNow,
  offsetTop,
}: {
  banner: LiveCheckBanner;
  serverNow: string;
  /** The debug bar is showing: sit below it as well as the app header. */
  offsetTop: boolean;
}) {
  const hidden = useReachedAt(banner.hideAt, serverNow);
  const ended = useReachedAt(banner.endsAt, serverNow);
  if (hidden) return null;

  const endsAt = banner.endsAt ? formatClinicTime(banner.endsAt) : null;
  // At the end time the server's own clock decides; before it, the timer does.
  const endsPrefix = ended
    ? LIVE_CHECK_BANNER_TEXT.endedPrefix
    : banner.endsAt
      ? liveCheckEndsPrefix(banner.endsAt, Date.parse(serverNow))
      : LIVE_CHECK_BANNER_TEXT.endsPrefix;
  return (
    <div
      className={`sticky z-20 mb-6 ${offsetTop ? "top-[105px] lg:top-[49px]" : "top-16 lg:top-2"}`}
      data-testid="guided-check-bar"
    >
      <p role="status" className="sr-only">
        {LIVE_CHECK_BANNER_TEXT.heading}
      </p>
      <Link
        href="/patient/dashboard/session"
        data-testid="guided-check-link"
        className="flex min-h-14 items-center gap-3 rounded-2xl bg-teal-800 py-2.5 pl-4 pr-2.5 text-white shadow-lg shadow-slate-900/20 transition hover:bg-teal-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-400"
      >
        <span aria-hidden="true" className="relative flex h-3.5 w-3.5 shrink-0">
          <span className="absolute inset-0 rounded-full bg-teal-300 opacity-70 motion-safe:animate-ping" />
          <span className="relative h-3.5 w-3.5 rounded-full bg-teal-300" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-bold leading-snug sm:text-lg">
            {LIVE_CHECK_BANNER_TEXT.heading}
          </span>
          <span data-testid="guided-check-step" className="line-clamp-2 block text-sm text-teal-50 sm:text-[15px]">
            {banner.progress} · {banner.title}
            {endsAt && (
              <span data-testid="guided-check-ends" className="hidden sm:inline">
                {" "}
                · {endsPrefix} {endsAt}
              </span>
            )}
          </span>
        </span>
        <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-white px-4 text-base font-bold text-teal-900">
          {LIVE_CHECK_BANNER_TEXT.view}
          <i className="fa-solid fa-arrow-right ml-2 text-sm" aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}

/** True once the server's clock passes `at`; never while it is null. */
function useReachedAt(at: string | null, serverNow: string): boolean {
  const [reachedFor, setReachedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!at) return;
    const atMs = Date.parse(at);
    const offset = Date.parse(serverNow) - Date.now();
    if (!Number.isFinite(atMs) || !Number.isFinite(offset)) return;
    const wait = Math.max(0, atMs - (Date.now() + offset));
    // setTimeout's ceiling is about 24.8 days; a live check is hours at most.
    const id = window.setTimeout(() => setReachedFor(at), Math.min(wait, 2_000_000_000));
    return () => window.clearTimeout(id);
  }, [at, serverNow]);
  return reachedFor !== null && reachedFor === at;
}
