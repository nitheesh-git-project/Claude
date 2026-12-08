"use client";

import { useEffect, useState } from "react";
import { useRoutePathname } from "@/lib/useRoutePathname";
import { useRouter } from "@/lib/useRouter";
import { debugNow, getDebugNowOffsetMs, setDebugNowOffsetMs } from "@/lib/debugNow";
import DebugResetButton from "@/components/DebugResetButton";
import DebugTestAccountsButton from "@/components/debug/DebugTestAccountsPanel";
import DebugTestCardOverlay from "@/components/debug/DebugTestCardOverlay";
import { MARKETING_PAGES } from "@/lib/marketingNav";
import { isDeveloperRoute } from "@/lib/dashboardShellRoutes";
import { COUNTRIES, HOME_COUNTRY } from "@/lib/countryPricing";
import { DEBUG_COUNTRY_COOKIE } from "@/lib/countryGeo";
import { usePricing } from "@/components/pricing/PricingProvider";

// datetime-local wants "YYYY-MM-DDTHH:mm" in the browser's local timezone,
// not an ISO/UTC string -- sliceing toISOString would silently shift the
// displayed value by the timezone offset.
function toLocalInputValue(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// The public pages come from marketingNav.ts rather than being listed here.
// This list had gone stale - /faq and /home-visit were missing, so the two
// newest public pages were the two you could not jump to from the debug bar,
// which is exactly when you want it. Home Visit is included unconditionally:
// this is a developer tool, and seeing the 404 is the point when the master
// switch is off. Everything below the public pages is a route the marketing
// nav does not know about, so those stay written out. Their numbers start
// after MARKETING_PAGES' count (eight pages, numbered 1-8 above) -- adding a
// ninth public page means shifting this block down one, or two entries end
// up wearing the same number.
const routes = [
  ...MARKETING_PAGES.map((page, index) => ({
    value: page.href,
    label: `${index + 1}. ${page.label}`,
  })),
  { value: "/get-started", label: "9. Get Started Hub" },
  { value: "/book", label: "10. Booking Enquiry" },
  { value: "/book-home-visit", label: "10b. Home Visit Booking" },
  { value: "/patient/login", label: "11. Patient Login / Register" },
  { value: "/patient/dashboard", label: "11b. Patient Dashboard (protected)" },
  { value: "/therapist/login", label: "12. Therapist Login / Apply" },
  { value: "/therapist/dashboard", label: "12b. Therapist Dashboard (protected)" },
  { value: "/pending-approval", label: "13. Pending Approval" },
  { value: "/admin/login", label: "14. Admin Login" },
  { value: "/admin/dashboard", label: "14b. Admin Dashboard (protected)" },
  { value: "/hospital/login", label: "15. Partner (Hospital) Login" },
  { value: "/hospital/dashboard", label: "15b. Partner Dashboard (protected)" },
];

export default function DebugNav() {
  const router = useRouter();
  const pathname = useRoutePathname();
  // Read once, on mount -- and in an effect, not a lazy useState: this bar
  // is in the root layout on every page, and the server has no localStorage
  // and no browser clock. A lazy read rendered "Reset to Real Time" on the
  // client but not in the server's HTML whenever a simulated time was set,
  // which is React #418 on every page for anyone testing with the clock.
  const [simInput, setSimInput] = useState("");
  const [active, setActive] = useState(false);
  // The country the whole app is priced for, forced from here so local
  // prices and the home-visit rule can be tried without a VPN. Honoured by
  // the browser and by every checkout route only while this bar exists.
  const { country } = usePricing();
  const [forcedCountry, setForcedCountry] = useState("");
  useEffect(() => {
    // Mount-time reads of the browser's clock, storage and cookies; there
    // are none on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSimInput(toLocalInputValue(debugNow()));
    setActive(getDebugNowOffsetMs() !== 0);
    const match = document.cookie.match(new RegExp(`(?:^|; )${DEBUG_COUNTRY_COOKIE}=([A-Z]{2})`));
    if (match) setForcedCountry(match[1]);
  }, []);

  function applyCountry(code: string) {
    document.cookie = code
      ? `${DEBUG_COUNTRY_COOKIE}=${code}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`
      : `${DEBUG_COUNTRY_COOKIE}=; path=/; max-age=0; samesite=lax`;
    // A full reload, like the clock: prices, the nav and the server's
    // checkout all read the country once per page.
    window.location.reload();
  }

  function applySimulatedTime() {
    const target = new Date(simInput).getTime();
    if (Number.isNaN(target)) return;
    setDebugNowOffsetMs(target - Date.now());
    setActive(true);
    // A full reload, not a soft re-render -- every component reading
    // debugNow() does so via a one-time lazy useState initializer (same
    // convention as this codebase's existing Date.now() reads), so only a
    // fresh page load picks up the new simulated clock everywhere at once.
    window.location.reload();
  }

  function resetSimulatedTime() {
    setDebugNowOffsetMs(null);
    setActive(false);
    window.location.reload();
  }

  // The developer pages carry no chrome at all -- see isDeveloperRoute.
  if (isDeveloperRoute(pathname)) return null;

  return (
    // Exactly 41px tall at every width, on one row. Everything pinned under
    // it -- the public nav, every dashboard's top bar, rail and sidebar --
    // is offset by `top-[41px]`, so the bar must never grow. It used to wrap
    // to two or three rows on a phone: the frosted nav then sat half under
    // it and showed as a blurred "glass" strip while scrolling, and the
    // dashboards' top bars hid behind it. On a narrow screen the row scrolls
    // sideways instead of wrapping.
    <div data-debug-bar className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-50 h-[41px]">
      <div className="max-w-7xl mx-auto h-10 px-4 flex flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
        <span className="bg-amber-500 text-slate-950 text-[10px] font-bold uppercase px-2 py-1 rounded">
          Debug
        </span>
        <span className="text-xs text-slate-400 hidden sm:inline">
          Jump to page:
        </span>
        {/* Named explicitly: the visible "Jump to page:" beside it is a
            <span> that disappears below sm, so on a phone this control had no
            accessible name at all. The app-wide sweep ran with the bar
            switched off and never saw it. */}
        <select
          aria-label="Jump to page"
          value={pathname}
          onChange={(e) => router.push(e.target.value)}
          className="h-7 bg-slate-800 text-teal-300 text-xs font-mono py-0 px-2 rounded-lg border border-slate-700 focus:outline-none focus:border-teal-500"
        >
          {routes.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>

        <span className="text-xs text-slate-400 hidden md:inline ml-2">
          Simulate now:
        </span>
        <input
          type="datetime-local"
          aria-label="Simulate the current date and time"
          value={simInput}
          onChange={(e) => setSimInput(e.target.value)}
          className="h-7 bg-slate-800 text-teal-300 text-xs font-mono py-0 px-2 rounded-lg border border-slate-700 focus:outline-none focus:border-teal-500"
        />
        <button
          type="button"
          onClick={applySimulatedTime}
          className="bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold h-7 px-2.5 py-0 rounded-lg transition"
        >
          Set
        </button>
        {active && (
          <button
            type="button"
            onClick={resetSimulatedTime}
            className="bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold h-7 px-2.5 py-0 rounded-lg transition"
          >
            Reset to Real Time
          </button>
        )}

        <span className="text-xs text-slate-400 hidden md:inline ml-2">Country:</span>
        <select
          aria-label="Test as a visitor from"
          data-testid="debug-country"
          value={forcedCountry}
          onChange={(e) => applyCountry(e.target.value)}
          className="h-7 bg-slate-800 text-teal-300 text-xs font-mono py-0 px-2 rounded-lg border border-slate-700 focus:outline-none focus:border-teal-500"
        >
          <option value="">Real location ({country})</option>
          <option value={HOME_COUNTRY}>India (INR)</option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} ({c.currency})
            </option>
          ))}
        </select>

        {/* Pre-launch only, like the bar itself. The server decides whether
            it actually works -- see DebugResetButton. */}
        <DebugResetButton />

        {/* Throwaway logins and the test card -- see DebugTestAccountsPanel.
            The server decides whether it works. */}
        <DebugTestAccountsButton />
        <DebugTestCardOverlay />

        {/* slate-400 on this near-black bar, not slate-500: the contrast rule
            is by surface, and on the dark chrome -400 is the readable one --
            slate-500 here is 4.2:1. */}
        <span className="text-[11px] text-slate-400 ml-auto hidden sm:inline">
          Remove this bar before real launch
        </span>
      </div>
    </div>
  );
}
