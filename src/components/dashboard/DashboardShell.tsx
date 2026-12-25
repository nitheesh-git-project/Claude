"use client";

import { lockPageScroll } from "@/lib/pageScrollLock";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import TutorialInfoButton from "@/components/tutorial/TutorialInfoButton";
import { useRoutePathname } from "@/lib/useRoutePathname";
import { createClient } from "@/lib/supabase/client";
import AvatarThumbnail from "@/components/profile/AvatarThumbnail";
import { useIdleTimeout } from "@/lib/useIdleTimeout";
import RealtimeRefresh from "@/components/RealtimeRefresh";
import RefreshButton from "@/components/dashboard/RefreshButton";
import { useLeavingPage } from "@/lib/useLeavingPage";
import SessionTimeoutDialog from "@/components/SessionTimeoutDialog";
import { LOGIN_HREF_BY_BASE_PATH, TABS_BY_BASE_PATH } from "@/lib/dashboardNavItems";
import { isMoreActive, isNavItemActive, splitTabs } from "@/lib/dashboardTabs";
import AnnouncementBar from "@/components/dashboard/extras/AnnouncementBar";
import NotificationBell from "@/components/dashboard/extras/NotificationBell";
import NotificationPopupHost from "@/components/dashboard/extras/NotificationPopupHost";
import SideNav, { LogOutButton, NavEntryFace, WebsiteLink, navEntryClass } from "@/components/dashboard/SideNav";
import ProgressLink from "@/components/system/ProgressLink";
import NotebookLauncher from "@/components/dashboard/extras/NotebookLauncher";

// Every entry is a real page: a nav item is somewhere you go.
export type ShellNavItem = {
  id: string;
  label: string;
  icon: string;
  href: string;
  /** The one-word name the phone's tab bar has room for
   *  ("Sessions" for "Your Sessions"). Falls back to `label`. The full
   *  label stays the accessible name everywhere, so a link is found by the
   *  same words whichever of the four navs is on screen. */
  short?: string;
  /** A count of things waiting on this person behind the entry. */
  badge?: number;
};

// Shared with the Admin Dashboard's own AdminShell only in spirit, not in
// code -- the admin's nav is grouped sections with sub-tabs, these three
// are a short flat list of screens.
//
// One list of entries, two renders, chosen by width:
//   - below `lg` (phones, small tablets): a bottom tab bar holding the four
//     screens named in `tabIds`, with a More sheet for the rest, the
//     person's profile, Go to website and Log Out;
//   - `lg` and up: the side menu (SideNav), names beside icons, with a button
//     at its foot that leaves the icons only.
// Only one is ever displayed, so only one is ever in the accessibility tree.
export default function DashboardShell({
  brandLabel,
  brandIcon,
  basePath,
  navItems,
  tabIds,
  centerTabId,
  userName,
  userEmail,
  userAvatarUrl,
  userCode,
  offsetTop,
  headerTitle,
  headerSubtitle,
  headerActions,
  sessionTimeoutMinutes = 0,
  realtimeTables,
  children,
}: {
  brandLabel: string;
  brandIcon: string;
  // The dashboard page's own URL (e.g. "/patient/dashboard").
  basePath: string;
  navItems: ShellNavItem[];
  /** The phone tab bar's entries, in bar order (see splitTabs). Ids whose
   *  entry is absent are skipped. Omitted: TABS_BY_BASE_PATH's. */
  tabIds?: string[];
  /** The raised centre button -- the one action this role comes here to
   *  take (Book, Refer). */
  centerTabId?: string;
  userName: string;
  userEmail: string;
  userAvatarUrl: string | null;
  // This person's own PT0001/TH0001/BB0001-style display ID -- null until
  // the backfill has run or while it is still loading.
  userCode?: string | null;
  offsetTop: boolean;
  headerTitle: string;
  headerSubtitle?: ReactNode;
  headerActions?: ReactNode;
  // Admin-configured Session Timeout of Inactivity, in minutes (0 = off).
  sessionTimeoutMinutes?: number;
  // Tables whose changes trigger a live router.refresh() -- see
  // RealtimeRefresh.
  realtimeTables?: string[];
  children: ReactNode;
}) {
  const pathname = useRoutePathname();
  // Every nav entry below is a hard anchor on purpose (see WebsiteLink),
  // so React never learns the navigation happened. This marks the page as
  // leaving on click, so the teal bar is up for the whole wait.
  const markLeaving = useLeavingPage();
  const onBasePage = pathname === basePath;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const { tabs, centerId, more } = splitTabs(
    navItems,
    tabIds ?? TABS_BY_BASE_PATH[basePath]?.tabIds ?? navItems.slice(0, 4).map((item) => item.id),
    centerTabId ?? TABS_BY_BASE_PATH[basePath]?.centerTabId,
    TABS_BY_BASE_PATH[basePath]?.fallbackIds
  );
  const moreActive = isMoreActive(pathname, basePath, more);

  useEffect(() => {
    // Landing here as ...#id from another page: our own scroll, clear of the
    // bars at the top and with a closed row opened.
    const hash = window.location.hash.slice(1);
    if (hash) scrollToSection(hash, offsetTop ? 96 : 88);
  }, [pathname, offsetTop]);

  useEffect(() => {
    // The More sheet is a modal: Escape closes it, focus moves into it and
    // back to the button that opened it, and the page under it stays put.
    if (!sheetOpen) return;
    const opener = moreButtonRef.current;
    // The phone menu keeps the page behind it still, even under a swipe.
    const unlockPageScroll = lockPageScroll({ guardTouch: true });
    sheetRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSheetOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unlockPageScroll();
      opener?.focus();
    };
  }, [sheetOpen]);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    // A hard navigation so the next request carries the cleared cookies.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose: the auth cookies just changed
    window.location.href = "/?farewell=1";
  }

  // Signing out on idle clears the session immediately but shows
  // SessionTimeoutDialog rather than silently dropping them on the home
  // page. scope "local" ends this device's session only.
  async function handleIdleTimeout() {
    const supabase = createClient();
    await supabase.auth.signOut({ scope: "local" });
    setTimedOut(true);
  }

  useIdleTimeout(timedOut ? 0 : sessionTimeoutMinutes, handleIdleTimeout);

  function isActive(item: ShellNavItem) {
    return isNavItemActive(pathname, basePath, item.href);
  }

  // A plain anchor for anything that leaves this chrome (not
  // next/link): client-side transitions into a differently-chromed route
  // were silently not completing in this environment.
  //
  // A screen of this same dashboard is the exception: it shares this chrome,
  // so the reason above does not apply, and it is a prefetched `next/link`
  // (`inApp`). Each one is fetched in the background as its entry comes on
  // screen and kept in the client cache, so a tap opens it at once instead of
  // rebuilding the page -- the way the admin dashboard's screens switch. Any
  // `router.refresh()` (a save, a realtime event) clears that cache, so a
  // prefetched screen is never older than the last change made here.
  function navProps(item: ShellNavItem, onNavigate?: () => void) {
    const active = isActive(item);
    const inApp = item.href === basePath || item.href.startsWith(`${basePath}/`);
    return {
      href: item.href,
      inApp,
      "aria-current": active ? ("page" as const) : undefined,
      onClick: () => {
        if (!inApp && item.href !== pathname) markLeaving();
        onNavigate?.();
      },
    };
  }

  function badge(count: number | undefined, className = "") {
    if (!count) return null;
    return (
      <span
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-700 px-1.5 text-[12px] font-bold leading-none text-white ${className}`}
      >
        <span className="sr-only">, </span>
        {count > 99 ? "99+" : count}
        <span className="sr-only"> waiting</span>
      </span>
    );
  }

  // --- the side menu (lg and up) --------------------------------------------

  function renderSideItem(item: ShellNavItem) {
    const active = isActive(item);
    return (
      <NavEntry key={item.id} {...navProps(item)} data-nav-tip={item.label} className={navEntryClass(active)}>
        <NavEntryFace icon={item.icon} label={item.label} active={active} mark={badge(item.badge, "ring-2 ring-white")} />
      </NavEntry>
    );
  }

  // --- the phone tab bar (below lg) ---------------------------------------

  // Every column is built the same way -- a fixed icon slot, then the label
  // hanging from under it -- so icons share one line and labels share one
  // first line, whatever wraps. A label too wide for a 360px phone's column
  // ("My progress") wraps downward at its space rather than pushing its icon
  // up. The raised centre button rises out of the same slot, so "Book" sits
  // on the same line as its neighbours rather than below them.
  function renderTab(item: ShellNavItem) {
    const active = isActive(item);
    const short = item.short ?? item.label;
    const center = item.id === centerId;
    return (
      <NavEntry
        key={item.id}
        {...navProps(item)}
        aria-label={short !== item.label ? item.label : undefined}
        className={`${TAB_COLUMN} ${
          center ? "font-bold text-slate-900" : active ? "font-bold text-teal-700" : "font-semibold text-slate-600"
        }`}
      >
        {center ? (
          <span className={`${TAB_ICON_SLOT} relative w-14`}>
            <span className="absolute bottom-0 left-1/2 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white bg-teal-700 text-white shadow-lg shadow-teal-900/25">
              <i aria-hidden="true" className={`fa-solid ${item.icon} text-lg`}></i>
            </span>
          </span>
        ) : (
          <span className={TAB_ICON_SLOT}>
            <i aria-hidden="true" className={`fa-solid ${item.icon} text-lg`}></i>
          </span>
        )}
        <span className={TAB_LABEL} data-tab-label="">{short}</span>
        {!center && badge(item.badge, "absolute left-1/2 top-0.5 ml-1.5 ring-2 ring-white")}
      </NavEntry>
    );
  }

  function renderIdentity(size: number) {
    return (
      <div className="flex min-w-0 items-center gap-2.5">
        <AvatarThumbnail url={userAvatarUrl} name={userName} size={size} />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900">{userName}</p>
          {/* The email and ID in full, wrapping where they must: cut to "..."
              they could not be read back to support, which is what they are
              shown for. */}
          <p className="text-sm leading-snug text-slate-600 [overflow-wrap:anywhere]">{userEmail}</p>
          {userCode && <p className="font-mono text-[13px] font-semibold text-slate-700 [overflow-wrap:anywhere]">{userCode}</p>}
        </div>
      </div>
    );
  }

  function renderBrandMark(size = "h-9 w-9") {
    return (
      <span className={`flex ${size} shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white`}>
        <i aria-hidden="true" className={`fa-solid ${brandIcon} text-sm`}></i>
      </span>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <SessionTimeoutDialog
        open={timedOut}
        loginHref={LOGIN_HREF_BY_BASE_PATH[basePath] ?? "/patient/login"}
      />
      {realtimeTables && realtimeTables.length > 0 && <RealtimeRefresh tables={realtimeTables} />}

      {/* Phone top bar: who this is and the way to everything else. The
          screen's own title is the page's h1, just below it. */}
      <header
        className={`sticky z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white pl-4 pr-2 lg:hidden ${
          offsetTop ? "top-[41px]" : "top-0"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {renderBrandMark("h-8 w-8")}
          <span className="truncate text-sm font-bold text-slate-900">{brandLabel}</span>
        </div>
        {/* The bell on a phone: in the bar that stays on screen. Wider
            screens have it beside Refresh in the page header instead. */}
        <NotificationBell className="ml-auto mr-1" />
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label="Open menu"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          className="flex h-11 w-11 items-center justify-center rounded-full"
        >
          <AvatarThumbnail url={userAvatarUrl} name={userName} size={34} />
        </button>
      </header>

      <SideNav
        label={`${brandLabel} navigation`}
        offsetTop={offsetTop}
        icon={brandIcon}
        title={brandLabel}
        name={userName}
        email={userEmail}
        code={userCode}
        avatarUrl={userAvatarUrl}
        onLeave={markLeaving}
        onSignOut={handleSignOut}
      >
        {navItems.map(renderSideItem)}
      </SideNav>

      {/* Phone tab bar. data-tabbar lifts anything else pinned to the
          bottom of the screen (toasts, the live-update banner) above it --
          see --app-bottom-inset in globals.css. */}
      <nav
        aria-label={`${brandLabel} navigation`}
        data-tabbar=""
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-slate-200 bg-white px-1 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-1.5 lg:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
      >
        {tabs.map(renderTab)}
        <button
          ref={moreButtonRef}
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          aria-current={moreActive ? "page" : undefined}
          className={`${TAB_COLUMN} ${moreActive ? "font-bold text-teal-700" : "font-semibold text-slate-500"}`}
        >
          <span className={TAB_ICON_SLOT}>
            <i aria-hidden="true" className="fa-solid fa-bars text-lg"></i>
          </span>
          <span className={TAB_LABEL} data-tab-label="">More</span>
          {badge(more.reduce((n, item) => n + (item.badge ?? 0), 0), "absolute left-1/2 top-0.5 ml-1.5 ring-2 ring-white")}
        </button>
      </nav>

      {sheetOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/45" onClick={() => setSheetOpen(false)}></div>
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="More"
            className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-4 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-2 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden="true"></div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              {renderIdentity(44)}
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <i aria-hidden="true" className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <nav aria-label="More" className="pt-3">
              {more.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5 pb-3">
                  {more.map((item) => {
                    const active = isActive(item);
                    return (
                      <NavEntry
                        key={item.id}
                        {...navProps(item, () => setSheetOpen(false))}
                        className={`relative flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl px-1.5 py-3 text-center text-sm font-bold ${
                          active ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200" : "bg-slate-50 text-slate-800"
                        }`}
                      >
                        <i aria-hidden="true" className={`fa-solid ${item.icon} text-lg text-teal-700`}></i>
                        <span className="leading-tight">{item.label}</span>
                        {badge(item.badge, "absolute right-2 top-2")}
                      </NavEntry>
                    );
                  })}
                </div>
              )}
              <div className="space-y-0.5 border-t border-slate-100 pt-2">
                <WebsiteLink
                  onLeave={() => {
                    markLeaving();
                    setSheetOpen(false);
                  }}
                />
                <LogOutButton onSignOut={handleSignOut} danger />
              </div>
            </nav>
          </div>
        </div>
      )}

      {/* The notebook floats in the corner, so the page ends a little lower
          and its last row can always be scrolled clear of the button. */}
      <div className="dash-content pb-[calc(10.5rem+env(safe-area-inset-bottom))] lg:pb-28 motion-safe:transition-[padding] motion-safe:duration-200 lg:pl-[var(--nav-w)]">
        <div className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {/* The picture banner for notices the admin asked to show on Home.
              Every notice is under the bell; this is the opt-in extra, on the
              dashboard's home only, so it never pushes a task down a screen.
              Renders nothing when no live notice asks for it. */}
          {onBasePage && <AnnouncementBar />}
          <div className="mb-6 flex items-start justify-between gap-3 sm:mb-8 lg:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-slate-900">{headerTitle}</h1>
                {/* Replays this page's chapter of the dashboard tutorial;
                    renders nothing where there is no tutorial. */}
                <TutorialInfoButton label={headerTitle} />
              </div>
              {headerSubtitle && <div className="mt-1 text-sm text-slate-600">{headerSubtitle}</div>}
            </div>
            {/* Always rendered: every dashboard gets the same control in the
                same place. */}
            <div className="flex shrink-0 items-center gap-2 lg:gap-4">
              {headerActions}
              <RefreshButton />
              {/* Phones have the bell in the top bar. */}
              <NotificationBell className="hidden lg:block" />
            </div>
          </div>

          {children}
        </div>
      </div>

      {/* The person's private notebook, on every screen of the dashboard. */}
      <NotebookLauncher />
      {/* A notice the clinic asked to pop up once, on whichever screen the
          person opens first. One host however many bells are drawn. */}
      <NotificationPopupHost />
    </div>
  );
}

function scrollToSection(id: string, clearance: number) {
  const el = document.getElementById(id);
  if (!el) return;
  // A section can be a closed row (the patient's Edit Profile), or sit in
  // one: arriving there means it is open.
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - clearance, behavior: "smooth" });
}

// The phone tab bar's columns (see renderTab): one shape for every entry.
const TAB_COLUMN = "relative flex min-h-12 min-w-0 flex-col items-center justify-start gap-1 pt-1 text-[12px] leading-tight";
const TAB_ICON_SLOT = "flex h-6 shrink-0 items-center justify-center";
// Wraps only at a space: no tab word is wider than a 360px phone's column.
const TAB_LABEL = "max-w-full text-center [overflow-wrap:normal]";

/**
 * One nav entry: a prefetched `next/link` for a screen of this dashboard
 * (`inApp`), a plain anchor for anything that leaves the dashboard's chrome. See navProps in DashboardShell.
 */
function NavEntry({ inApp, href, children, ...rest }: { inApp: boolean; href: string } & ComponentProps<"a">) {
  if (inApp) {
    return (
      <ProgressLink href={href} prefetch {...rest}>
        {children}
      </ProgressLink>
    );
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
