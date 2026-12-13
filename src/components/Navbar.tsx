"use client";

// Every public-site navigation goes through the bar. A `<Link>` click never
// reaches `useRouter`, so nothing told PendingWorkProvider a page change had
// started -- ProgressLink reports it from inside the link, which is the only
// place Next's own `useLinkStatus` can be read.
import { usePricing } from "@/components/pricing/PricingProvider";
import Link from "@/components/system/ProgressLink";
import { useEffect, useState } from "react";
import { useScrollLock } from "@/lib/pageScrollLock";
import { useRoutePathname } from "@/lib/useRoutePathname";
import { AnimatePresence, motion } from "motion/react";
import { useAccountDestination } from "@/lib/useAccountDestination";
import { isAuthCtaHiddenRoute, isAuthCtaSignedOutRoute, isNavHiddenRoute } from "@/lib/dashboardShellRoutes";
import { BOOK_CONNECTOR, visibleMarketingPages, type MarketingPageKey } from "@/lib/marketingNav";
import BrandMark from "@/components/BrandMark";
import { WhatsAppGlyph } from "@/components/visuals/BrandGlyphs";
import type { PublicContactLinks } from "@/lib/contactLinks";


// The pages a laptop header keeps in its row -- what a first-time visitor
// reads before booking. Mission and Hospitals (the latter written for a
// different audience) go under More until 2xl.
const PRIMARY_KEYS = new Set<MarketingPageKey>(["conditions", "how-it-works", "home-visit", "team", "faq"]);
// Below xl (1024-1279px) the bar keeps the brand's full name and three
// buttons (Sign In, Get Started, Book), so two primary links step into More
// to make room; they are back in the bar from xl.
const LAPTOP_MORE_KEYS = new Set<MarketingPageKey>(["team", "home-visit"]);

export default function Navbar({
  offsetTop = false,
  siteName,
  siteTagline,
  homeVisitEnabled: homeVisitSwitch = false,
  contact = { whatsapp: null, call: null },
  teamVisible = true,
}: {
  offsetTop?: boolean;
  siteName: string;
  siteTagline: string;
  /** Whether home visits are *bookable* (switch on, an area served, a price
   *  set -- homeVisitOffer.ts), not merely switched on. */
  homeVisitEnabled?: boolean;
  /** Only the links the clinic has filled in; an unset number is absent. */
  contact?: PublicContactLinks;
  /** Someone is published on /team; with nobody, the nav does not list it. */
  teamVisible?: boolean;
}) {
  // Off outside India unless an admin allows it (Countries & currency).
  const { homeVisitsOffered } = usePricing();
  const homeVisitEnabled = homeVisitSwitch && homeVisitsOffered;
  // Derived from marketingNav.ts rather than written out here, so the header,
  // the home page's connector grid and every page's "where to go next" strip
  // can never disagree about what pages exist or what they are called. Home
  // Visit is dropped rather than listed when the clinic has switched it off:
  // the page itself 404s while the feature is off, so a link to it is a dead
  // end.
  const links = visibleMarketingPages(homeVisitEnabled, teamVisible);
  // The header row leaves Home to the logo. Every other page shows at 2xl;
  // on a laptop the secondary ones fold into More.
  const navLinks = links.filter((page) => page.key !== "home");
  const moreLinks = navLinks.filter((page) => !PRIMARY_KEYS.has(page.key));
  const laptopMoreLinks = navLinks.filter((page) => LAPTOP_MORE_KEYS.has(page.key));
  const pathname = useRoutePathname();
  // Open only for the page it was opened on, so a new page (a link, Back)
  // closes it without an effect, and the lock with it.
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = (value: boolean) => setOpenPath(value ? pathname : null);
  const [moreOpen, setMoreOpen] = useState(false);
  // The phone menu holds the page still while it is open: a swipe over it, or
  // over the dimmed page beside it, scrolls the menu if it can and nothing if
  // it cannot -- never the home page underneath.
  useScrollLock(open, { guardTouch: true });
  useEffect(() => {
    if (!open) return;
    // The menu only exists below the laptop width (lg, 1024px). Turn a phone
    // sideways or open the window wide with it open and it closes with the
    // lock, instead of leaving a desktop page that cannot scroll.
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => {
      if (wide.matches) setOpenPath(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPath(null);
    };
    wide.addEventListener("change", onWide);
    document.addEventListener("keydown", onKey);
    return () => {
      wide.removeEventListener("change", onWide);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // Just a boolean -- every role's dashboard is now its own app shell with
  // its own profile card and Log Out control, so this nav no longer needs
  // to know WHO is logged in (name/avatar/role), only whether to hide the
  // Sign In / Get Started buttons.


  // Where a signed-in account's own button goes, and what it says --
  // shared with the booking wizard's exit link, so the two surfaces that
  // offer somebody a way back into the app cannot grow different answers
  // about where that is. See useAccountDestination for the three states and
  // why the href is direct rather than /dashboard.
  const { signedIn, destination } = useAccountDestination();
  const [navigating, setNavigating] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Link's onClick sets navigating=true optimistically, but this is a soft
  // client-side nav -- it never resolves to false if the navigation gets
  // interrupted (browser back button, the BookingWizard's unsaved-progress
  // confirm dialog, etc.) and lands back on a route where this Navbar is
  // still mounted. Reset during render on every pathname change (React's
  // adjust-state-while-rendering pattern, not an effect) so the button
  // can't get stuck showing "Loading..." forever.
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (navigating) setNavigating(false);
    if (moreOpen) setMoreOpen(false);
  }

  // More closes on a tap elsewhere or Escape -- a touch laptop never sends
  // the mouseleave that closes it for a pointer.
  useEffect(() => {
    if (!moreOpen) return;
    function onDown(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-nav-more]")) setMoreOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMoreOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);


  // Each of the 4 role dashboards is its own full-height app shell
  // (sidebar + content, no page scroll past the viewport) rather than a page
  // that sits below this marketing nav -- exact match only, so sub-pages
  // like /patient/dashboard/profile (which aren't part of a shell) keep
  // this nav for navigation.
  if (isNavHiddenRoute(pathname)) {
    return null;
  }

  // See isAuthCtaHiddenRoute -- on the auth pages themselves the nav shows
  // no Sign In / Get Started / Go to Dashboard at all, so signing in can't
  // flash a dashboard button before the page it belongs to has opened.
  // Hidden only for somebody signed in: a signed-out visitor on those pages
  // (a bare /patient/register, a bookmarked /pending-approval) gets the same
  // bar as the home page, Sign In and Get started included.
  const authCtaHidden = isAuthCtaHiddenRoute(pathname) && signedIn === true;
  // The sign-in pages show the signed-out cluster whatever the session says,
  // so the nav looks the same as on every other public page.
  const showSignedOut = isAuthCtaSignedOutRoute(pathname) || signedIn !== true;

  return (
    <>
    {/* The dimmed page behind the open menu: a tap closes it, and it catches
        the swipe that used to scroll the home page. It is a SIBLING of the bar,
        never inside it: inside, it paints over the bar's own white and greys
        out the header and the menu itself. z-35 sits over the bottom Book bar
        (z-30) and under this bar (z-40). */}
    {open && (
      <div
        aria-hidden="true"
        data-menu-backdrop
        onClick={() => setOpen(false)}
        className={`fixed inset-x-0 bottom-0 z-[35] bg-slate-900/40 lg:hidden ${offsetTop ? "top-[41px]" : "top-0"}`}
      ></div>
    )}
    {/* Solid, not frosted: a translucent blurred bar showed the page sliding
        under it as a smeared "glass" strip on phones. data-site-nav and
        data-scrolled are hooks for the new home page's header shrink
        (globals.css, html[data-home="mix"] only); nothing else reads them,
        so every other page keeps this bar exactly as it is. */}
    <nav
      data-site-nav=""
      data-scrolled={scrolled ? "" : undefined}
      className={`bg-white border-b sticky z-40 transition-shadow ${
        offsetTop ? "top-[41px]" : "top-0"
      } ${scrolled || open ? "shadow-md border-slate-200" : "shadow-none border-transparent"}`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 2xl:max-w-[1440px]">
        <div data-site-nav-row="" className="flex justify-between gap-3 h-16 items-center xl:gap-6">
          {/* Shrinks rather than shoving the menu button off a 360px phone:
              the name scales with the screen instead of being shortened. The
              link's accessible name is that visible text -- the full name and
              the tagline -- with no aria-label over it: WCAG 2.5.3 (label in
              name) wants what a voice-control user sees to be what they say. */}
          <Link
            href="/"
            // Already on the home page there is nothing to load: the logo
            // goes back to the top instead. That includes `/?something` (a
            // shared link, a campaign tag): the home page reads no query, and
            // Next 16.2 never completes a navigation that only drops the
            // query from the current path -- the tap sat behind the page
            // loader for its full 12s give-up. A modified click (new tab)
            // is left alone.
            // LinkProgress listens in the capture phase, before this
            // onClick, and would start the loader for `/?x` -> `/`.
            data-no-loader={pathname === "/" ? "" : undefined}
            onClick={(event) => {
              if (pathname !== "/" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (window.location.search || window.location.hash) {
                window.history.replaceState(window.history.state, "", "/");
              }
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex min-w-0 shrink-0 items-center gap-2.5 group sm:gap-3"
          >
            <motion.div
              whileHover={{ rotate: -6, scale: 1.05 }}
              transition={{ type: "spring", stiffness: 400, damping: 15 }}
              className="flex shrink-0"
            >
              <BrandMark size={40} variant="flat" />
            </motion.div>
            {/* The full name and the tagline at every width, never the short
                name and never an ellipsis: the brand is the one thing in the
                bar that must read whole. On a phone it scales with the screen
                (15px at 360, 18px from 430); from 1024 to 1279px, where five
                links and two buttons share the bar, it is 16px and the bar's
                gaps tighten instead. */}
            <div className="min-w-0">
              <span
                className="font-display block whitespace-nowrap text-[clamp(15px,4.2vw,18px)] font-bold leading-tight tracking-tight text-slate-800 lg:text-base xl:text-lg"
              >
                {siteName}
              </span>
              <span
                className="block whitespace-nowrap text-[9px] font-semibold uppercase tracking-wider text-teal-700 sm:text-[10px] sm:tracking-widest"
              >
                {siteTagline}
              </span>
            </div>
          </Link>

          {/* Three link sets by width. Laptops (lg-2xl) cannot fit all
              seven pages beside the brand and two buttons, so the five a
              first-time visitor reads most stay and the rest sit under More;
              2xl has room for every page. Home is the logo on both. Below
              lg everything is in the menu, with the phone's own Book bar
              (PublicBookBar) at the foot of the screen. */}
          <div className="hidden lg:flex items-center gap-4 whitespace-nowrap text-sm font-medium text-slate-600 xl:gap-5 2xl:gap-6">
            {navLinks.map((link) => {
              const active = pathname === link.href;
              const secondary = !PRIMARY_KEYS.has(link.key);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative py-1 transition-colors ${
                    secondary ? "hidden 2xl:inline" : LAPTOP_MORE_KEYS.has(link.key) ? "hidden xl:inline" : ""
                  } ${
                    active ? "text-teal-700" : "hover:text-teal-700"
                  }`}
                >
                  {link.label}
                  {active && (
                    <motion.span
                      layoutId="nav-underline"
                      className="absolute left-0 right-0 -bottom-1 h-0.5 rounded-full bg-teal-600"
                      transition={{ type: "spring", stiffness: 500, damping: 35 }}
                    />
                  )}
                </Link>
              );
            })}
            {moreLinks.length > 0 && (
              <div data-nav-more="" className="relative 2xl:hidden" onMouseLeave={() => setMoreOpen(false)}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((o) => !o)}
                  aria-expanded={moreOpen}
                  aria-haspopup="true"
                  className={`flex items-center gap-1 py-1 transition-colors ${
                    moreLinks.some((l) => l.href === pathname) ? "text-teal-700" : "hover:text-teal-700"
                  }`}
                >
                  More <i aria-hidden="true" className="fa-solid fa-chevron-down text-[10px]"></i>
                </button>
                {moreOpen && (
                  <div className="absolute right-0 top-full z-50 pt-2">
                    <div className="w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                      {[...laptopMoreLinks, ...moreLinks].map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setMoreOpen(false)}
                          aria-current={pathname === link.href ? "page" : undefined}
                          className={`flex min-h-10 items-center rounded-lg px-3 text-sm ${
                            LAPTOP_MORE_KEYS.has(link.key) ? "xl:hidden" : ""
                          } ${
                            pathname === link.href
                              ? "bg-teal-50 font-semibold text-teal-800"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {link.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {authCtaHidden ? null : showSignedOut ? (
            <div className="hidden lg:flex items-center gap-2 whitespace-nowrap">
              <Link
                href="/patient/login"
                className="text-sm font-semibold text-slate-700 hover:text-teal-700 px-2 py-2 transition xl:px-3"
              >
                Sign In
              </Link>
              {/* The way in for a therapist or a hospital: Sign In above is the
                  patient's door, and this hub holds the other two (and the
                  patient's too). Quieter than Book, which stays the primary. */}
              <Link
                href="/get-started"
                className="rounded-xl border border-teal-700/40 px-3.5 py-2 text-sm font-semibold text-teal-800 transition-colors hover:border-teal-700 hover:bg-teal-50 xl:px-4"
              >
                Get Started
              </Link>
              <motion.div
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: "spring", stiffness: 400, damping: 20 }}
              >
                <Link
                  href={BOOK_CONNECTOR.href}
                  className="bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors shadow-sm flex items-center gap-1.5"
                >
                  {BOOK_CONNECTOR.label} <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs"></i>
                </Link>
              </motion.div>
            </div>
          ) : destination ? (
            <motion.div
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.96 }}
              className="hidden lg:flex items-center"
            >
              <Link
                href={destination.href}
                onClick={() => setNavigating(true)}
                aria-disabled={navigating}
                className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors shadow-sm flex items-center gap-1.5 aria-disabled:opacity-60 aria-disabled:pointer-events-none"
              >
                {navigating ? "Loading..." : destination.label}{" "}
                {!navigating && <i className="fa-solid fa-arrow-right text-xs"></i>}
              </Link>
            </motion.div>
          ) : null}

          {/* Tablets (640-1023px) have the room phones lack: Sign In and
              Get Started sit in the bar, as on a laptop. Book is already
              in the sticky bar at the foot of the screen. A phone carries
              Get started there too (PublicBookBar). */}
          {authCtaHidden ? null : showSignedOut ? (
            <div className="ml-auto hidden items-center gap-1 whitespace-nowrap sm:flex lg:hidden">
              <Link
                href="/patient/login"
                className="flex min-h-11 items-center px-3 text-sm font-semibold text-slate-700 hover:text-teal-700"
              >
                Sign In
              </Link>
              <Link
                href="/get-started"
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"
              >
                Get Started <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs"></i>
              </Link>
            </div>
          ) : destination ? (
            <Link
              href={destination.href}
              onClick={() => setNavigating(true)}
              aria-disabled={navigating}
              className="ml-auto hidden min-h-11 items-center whitespace-nowrap rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 aria-disabled:pointer-events-none aria-disabled:opacity-60 sm:flex lg:hidden"
            >
              {navigating ? "Loading..." : destination.label}
            </Link>
          ) : null}

          <button
            onClick={() => setOpen(!open)}
            className="lg:hidden flex h-11 w-11 shrink-0 items-center justify-center text-slate-700 text-xl"
            aria-label="Toggle menu"
            aria-expanded={open}
          >
            <i className={`fa-solid ${open ? "fa-xmark" : "fa-bars"}`}></i>
          </button>
        </div>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              // Never taller than what is left of the screen under the bar
              // (4rem), and scrolls by itself when the list is longer than a
              // short phone: only this list moves, not the page.
              data-menu-panel
              className={`lg:hidden overflow-y-auto overscroll-contain ${
                offsetTop ? "max-h-[calc(100dvh-4rem-41px)]" : "max-h-[calc(100dvh-4rem)]"
              }`}
            >
              {/* Every row is a 44px target (the phone menu is thumb-driven)
                  and the one primary button is the mode-named Book. Get Started,
                  the hub where a therapist or a hospital finds their own sign-in,
                  sits under it as the quieter one (and in the footer too). */}
              <div className="pb-4 flex flex-col space-y-1 text-base font-medium text-slate-700">
                {authCtaHidden ? null : (
                  <Link
                    href={BOOK_CONNECTOR.href}
                    onClick={() => setOpen(false)}
                    className="mb-2 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-center font-semibold text-white shadow-sm hover:bg-teal-800"
                  >
                    {BOOK_CONNECTOR.label}
                    <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs"></i>
                  </Link>
                )}
                {authCtaHidden || !showSignedOut ? null : (
                  <Link
                    href="/get-started"
                    onClick={() => setOpen(false)}
                    className="mb-2 flex min-h-12 items-center justify-center rounded-xl border border-teal-700/40 px-4 text-center font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    Get Started
                  </Link>
                )}
                {links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setOpen(false)}
                    aria-current={pathname === link.href ? "page" : undefined}
                    className="flex min-h-11 items-center hover:text-teal-700 transition"
                  >
                    {link.label}
                  </Link>
                ))}
                {authCtaHidden ? null : showSignedOut ? (
                  <div className="mt-1 border-t border-slate-100 pt-3">
                    <Link
                      href="/patient/login"
                      onClick={() => setOpen(false)}
                      className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 font-semibold text-slate-800"
                    >
                      Sign In
                    </Link>
                  </div>
                ) : destination ? (
                  <Link
                    href={destination.href}
                    onClick={() => {
                      setOpen(false);
                      setNavigating(true);
                    }}
                    aria-disabled={navigating}
                    className="mt-1 flex min-h-11 items-center justify-center rounded-xl border border-teal-700 px-4 text-center font-semibold text-teal-800 aria-disabled:opacity-60 aria-disabled:pointer-events-none"
                  >
                    {navigating ? "Loading..." : destination.label}
                  </Link>
                ) : null}
                {/* Questions before booking go to a person, not a form. Only
                    the numbers the clinic has actually filled in. */}
                {(contact.whatsapp || contact.call) && (
                  <div className="mt-2 flex gap-2 border-t border-slate-100 pt-3">
                    {contact.whatsapp && (
                      <a
                        href={contact.whatsapp}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="WhatsApp us (opens in a new tab)"
                        className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900"
                      >
                        <WhatsAppGlyph /> WhatsApp us
                      </a>
                    )}
                    {contact.call && (
                      <a
                        href={contact.call}
                        className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800"
                      >
                        <i aria-hidden="true" className="fa-solid fa-phone text-teal-700" /> Call us
                      </a>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </nav>
    </>
  );
}
