"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRoutePathname } from "@/lib/useRoutePathname";
import { usePendingWork } from "@/lib/pendingWork";
import { isDashboardShellRoute } from "@/lib/dashboardShellRoutes";
import WordRollLoader from "@/components/system/WordRollLoader";
import { LOADER_ESCAPE_AFTER_MS } from "@/lib/navigationHold";

/** Below this a page change reads as instant, and a loader would only flash. */
// Short: on a phone a tap that shows nothing for a third of a second already
// reads as a missed tap.
const APPEAR_AFTER_MS = 150;

/**
 * The word-roll loader over the page while the next page is on its way.
 *
 * Drawn under the chrome rather than instead of it: it sits at z-20, and the
 * public nav, every dashboard's sidebar, rail, top bar and phone tab bar are
 * z-30 and up -- so the navigation you just used stays exactly where it was,
 * and only the content area waits. That is the whole reason the dashboards
 * draw their frame in `loading.tsx` (DashboardLoading) rather than a bare
 * loader: a loading boundary replaces the page, and
 * each dashboard's sidebar lives inside its page, so every tab tap blanked
 * the sidebar until the new one arrived.
 *
 * Only for moving to another page (`begin("navigation")`). A refresh after a
 * button press keeps the person where they are and gets the teal bar alone.
 * The previous page stays faintly visible behind it, so nothing jumps.
 *
 * It is never a lock (navigationHold.ts): every hold behind it expires, the
 * URL changing clears them all, and after a few seconds it offers "Stay on
 * this page" and "Reload", so a navigation that never lands cannot leave a
 * phone staring at a page it can see but not touch.
 */
export default function NavigationLoader({ offsetTop = false }: { offsetTop?: boolean }) {
  const { navigating, endNavigation } = usePendingWork();
  const pathname = useRoutePathname();
  const searchParams = useSearchParams();
  const [shown, setShown] = useState(false);
  const [escape, setEscape] = useState(false);

  // Arriving is arriving, whichever reporter raised the loader: a hold whose
  // owner never calls back (a link unmounted mid-flight, a status hook that
  // never settles) must not outlive the page it was waiting for.
  const search = searchParams?.toString() ?? "";
  useEffect(() => {
    endNavigation();
  }, [pathname, search, endNavigation]);

  // Adjust-state-while-rendering, as RouteProgress does: the navigation
  // ending must hide the loader in the same render, not one frame later.
  // Reset on every change, start as well as end, so a leftover `shown`
  // never skips the next navigation's appear delay.
  const [wasNavigating, setWasNavigating] = useState(navigating);
  if (navigating !== wasNavigating) {
    setWasNavigating(navigating);
    if (shown) setShown(false);
    if (escape) setEscape(false);
  }

  useEffect(() => {
    if (!navigating) return;
    const timer = setTimeout(() => setShown(true), APPEAR_AFTER_MS);
    const way = setTimeout(() => setEscape(true), LOADER_ESCAPE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(way);
    };
  }, [navigating]);

  // Drawn only while a navigation is actually pending. `shown` alone is not
  // enough: the appear timer's update can land in the same render as the
  // navigation ending (the page arrived right at APPEAR_AFTER_MS), after the
  // reset above has already run, leaving `shown` true with nothing pending -
  // a loader no ceiling releases and no escape is offered for, over a page
  // that had already arrived (LCB-001, on the live check page).
  if (!shown || !navigating) return null;

  // Centre the mark in the content area: clear of the debug bar, the top
  // bar or nav, and on a dashboard the rail or sidebar and the phone tab bar.
  const dashboard = isDashboardShellRoute(pathname);
  const top = offsetTop ? (dashboard ? "pt-[97px] lg:pt-[41px]" : "pt-[105px]") : dashboard ? "pt-14 lg:pt-0" : "pt-16";
  const side = dashboard ? "pb-20 lg:pb-0 lg:pl-[88px] 2xl:pl-64" : "";

  return (
    <div
      data-testid="navigation-loader"
      // Once it offers a way out it sits above the cookie banner (z-[60]):
      // on a phone a first-time visitor's banner covered Stay and Reload,
      // and the way out could not be tapped (CHROME-006b). Under dialogs
      // (z-[70] and up).
      className={`navigation-loader fixed inset-0 ${escape ? "z-[65]" : "z-20"} flex items-center justify-center bg-slate-50/90 backdrop-blur-sm ${top} ${side}`}
    >
      <div className="flex flex-col items-center gap-5">
        <WordRollLoader label="Loading the next page…" />
        {escape && (
          <div data-testid="navigation-loader-escape" className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-semibold text-slate-700">This is taking longer than usual.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                data-testid="navigation-loader-stay"
                onClick={() => endNavigation()}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:border-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                Stay on this page
              </button>
              <button
                type="button"
                data-testid="navigation-loader-reload"
                onClick={() => window.location.reload()}
                className="min-h-[44px] rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                Reload
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
