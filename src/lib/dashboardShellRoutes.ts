// Every route inside a dashboard. These render their own full-height app
// shell (DashboardShell / AdminShell) instead of sitting below the public
// marketing Navbar/Footer, so both are hidden there.
//
// Matched by shape rather than by a list of literal paths, because Navbar
// and Footer are client components: a list would ship every role's dashboard
// path -- the back office's included -- in the JavaScript bundle of every
// public page. Nothing in this pattern names a role that isn't already
// public.
//
// Matched by **prefix**, not only the shell roots. This was an exact list,
// written when each dashboard was a single page with tabs. Splitting them
// into real routes (/patient/dashboard/health-profile,
// /therapist/dashboard/earnings, ...) left every new screen off it, so the
// public "Home / Conditions Treated / How It Works" nav reappeared on top
// of a signed-in patient's own dashboard. A prefix cannot go stale the next
// time a screen is added.
//
// The admin detail pages (/admin/dashboard/patients/[id] and friends) are
// plain pages rather than shells, and are covered deliberately: they carry
// their own "Back to Dashboard" link, and the marketing nav is not what an
// admin mid-task needs.
//
// The bare `/dashboard` is included too: it is the server-side hop that
// sends "Go to Dashboard" to whichever dashboard is the caller's own, and
// while it resolved the public Navbar and Footer were drawn round an empty
// page for about a second before the dashboard's skeleton replaced them.
const DASHBOARD_ROUTE = /^(\/[a-z-]+)?\/dashboard(\/|$)/;

export function isDashboardShellRoute(pathname: string | null): boolean {
  return pathname !== null && DASHBOARD_ROUTE.test(pathname);
}

// Routes where the top Navbar specifically should stay hidden, beyond the
// dashboards above -- the booking wizard involves a real payment mid-flow,
// and the nav's Sign In / Get Started / Go to Dashboard links are an easy
// way to accidentally navigate away and lose progress. The Footer isn't
// part of this (it's not a stray-navigation risk), so this is intentionally
// separate from isDashboardShellRoute rather than folded in.
const NAV_HIDDEN_EXTRA = new Set(["/book", "/book-home-visit"]);

export function isNavHiddenRoute(pathname: string | null): boolean {
  return (
    pathname !== null &&
    (isDashboardShellRoute(pathname) ||
      NAV_HIDDEN_EXTRA.has(pathname) ||
      isDeveloperRoute(pathname) ||
      isStatsRoute(pathname))
  );
}

// The developer credit's own pages (/developer, /developer/lets-talk). They
// stand alone: no Navbar, no Footer, no debug bar -- the only way out is the
// single "Back to home" button the /developer layout draws. Chrome here would
// give a visitor who came to say hello two more doors back into the site
// than the one the page is designed around.
const DEVELOPER_ROUTE = /^\/developer(\/|$)/;

export function isDeveloperRoute(pathname: string | null): boolean {
  return pathname !== null && DEVELOPER_ROUTE.test(pathname);
}

// The stats page and its door (/stats). It stands alone like the developer
// pages: no Navbar and no Footer, because a person here came to type an
// identity, not to browse the clinic's site. Unlike the developer pages it
// keeps the debug bar, which is drawn on every page it has always been.
const STATS_ROUTE = /^\/stats(\/|$)/;

export function isStatsRoute(pathname: string | null): boolean {
  return pathname !== null && STATS_ROUTE.test(pathname);
}

// Routes where the nav keeps its links but drops its auth call-to-action
// (Sign In / Get Started / Go to Dashboard) -- for a signed-in visitor only.
// Signed out, these show the home page's bar like any other public page.
//
// These are pages a person usually reaches already signed in, mid-way
// through an account step, where a Sign In button would be wrong and "Go to
// Dashboard" would lead out of something unfinished. /patient/register in
// particular: the invite flow signs the patient in and then keeps them on
// the page for payment, so the button would sit there inviting them to
// abandon a half-paid booking. (The sign-in pages themselves are handled by
// AUTH_CTA_SIGNED_OUT_ROUTES below.)
const AUTH_CTA_HIDDEN_ROUTES = new Set([
  "/patient/register",
  "/pending-approval",
  "/account-suspended",
]);

export function isAuthCtaHiddenRoute(pathname: string | null): boolean {
  return pathname !== null && AUTH_CTA_HIDDEN_ROUTES.has(pathname);
}

// The sign-in pages keep the nav exactly as every other public page shows it
// -- Sign In, Get Started, Book -- because a visitor who tapped Sign In and
// watched two of the three buttons vanish read it as the nav breaking. The
// race the hidden set exists for is still avoided: on these routes the nav
// is pinned to its signed-out cluster, so a session landing mid-login cannot
// flip it to "Go to Dashboard" before the login card's own navigation.
// Registration and the holding pages stay in the hidden set above: a person
// there is often already signed in, where a Sign In button would be wrong.
const AUTH_CTA_SIGNED_OUT_ROUTES = new Set([
  "/patient/login",
  "/therapist/login",
  "/admin/login",
  "/hospital/login",
  "/reset-password",
]);

export function isAuthCtaSignedOutRoute(pathname: string | null): boolean {
  return pathname !== null && AUTH_CTA_SIGNED_OUT_ROUTES.has(pathname);
}

// The public marketing site -- home plus the top-level content sections
// reachable from the public Navbar's own link list. Deliberately an
// allowlist by top-level segment (matches "/x" and "/x/*") rather than the
// inverse (excluding dashboards/auth/booking one by one) -- new account or
// system routes default to *not* being a front page instead of silently
// picking up front-page-only chrome like the scroll hint.
const FRONT_PAGE_PREFIXES = [
  "/conditions",
  "/faq",
  "/get-started",
  "/home-visit",
  "/hospitals",
  "/how-it-works",
  "/team",
];

export function isFrontPageRoute(pathname: string | null): boolean {
  if (pathname === null) return false;
  if (pathname === "/") return true;
  return FRONT_PAGE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// Where the phone's sticky "Book a video session" bar shows: the marketing
// pages, where somebody is reading about the practice and the next step
// should never be a scroll away. Not on /get-started (it is already the
// step), not in the booking wizard or on an auth card (mid-task), and not
// on a dashboard (it has its own tab bar). /mission is a front page in
// every sense but the scroll hint's, so it is named here rather than added
// to FRONT_PAGE_PREFIXES and changing that cue's behaviour.
export function isBookBarRoute(pathname: string | null): boolean {
  if (pathname === null || pathname === "/get-started" || pathname.startsWith("/get-started/")) return false;
  return isFrontPageRoute(pathname) || pathname === "/mission" || pathname.startsWith("/mission/");
}
