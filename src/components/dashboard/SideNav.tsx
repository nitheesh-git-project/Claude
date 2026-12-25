"use client";

import { useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import AvatarThumbnail from "@/components/profile/AvatarThumbnail";
import { currentNavWidth, setNavWidth } from "@/lib/navWidth";

/**
 * The side menu every dashboard wears from `lg` up: names beside icons, and
 * one button at its foot that leaves the icons only. One set of elements for
 * both widths -- the names are hidden with `nav-mini:sr-only`, never removed,
 * so a link has the same accessible name either way.
 *
 * With only icons showing, pointing at one or tabbing to it says its name
 * beside it (`data-nav-tip`). Drawn once, fixed to the window: inside the
 * scrolling list it would be cut off at the menu's edge.
 */
export default function SideNav({
  label,
  offsetTop,
  icon,
  title,
  subtitle,
  name,
  email,
  code,
  avatarUrl,
  onLeave,
  onSignOut,
  children,
}: {
  /** The landmark's accessible name. */
  label: string;
  offsetTop: boolean;
  icon: string;
  title: string;
  subtitle?: string;
  name: string;
  email: string;
  code?: string | null;
  avatarUrl: string | null;
  /** Called on the way out to the public website. */
  onLeave: () => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);

  function showTip(e: MouseEvent | FocusEvent) {
    const el = (e.target as Element).closest<HTMLElement>("[data-nav-tip]");
    if (!el || currentNavWidth() !== "mini") return setTip(null);
    const box = el.getBoundingClientRect();
    setTip({ text: el.dataset.navTip ?? "", top: box.top + box.height / 2 });
  }
  const hideTip = () => setTip(null);

  return (
    <nav
      aria-label={label}
      data-testid="side-nav"
      onMouseOver={showTip}
      onMouseLeave={hideTip}
      onFocus={showTip}
      onBlur={hideTip}
      onClick={hideTip}
      className={`fixed left-0 z-30 hidden w-[var(--nav-w)] flex-col border-r border-slate-200 bg-white motion-safe:transition-[width] motion-safe:duration-200 lg:flex ${
        offsetTop ? "top-[41px] h-[calc(100vh-41px)]" : "top-0 h-screen"
      }`}
    >
      <div className="flex h-[72px] shrink-0 items-center gap-3 overflow-hidden px-4" data-nav-tip={title}>
        <span className="flex h-10 w-11 shrink-0 items-center justify-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
            <i aria-hidden="true" className={`fa-solid ${icon} text-base`}></i>
          </span>
        </span>
        <span className="min-w-0 nav-mini:sr-only">
          <span className="block font-display text-base font-bold leading-tight text-slate-900">{title}</span>
          {subtitle && <span className="mt-0.5 block text-xs leading-tight text-slate-500">{subtitle}</span>}
        </span>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-4 py-2" onScroll={hideTip}>
        {children}
      </div>

      <div className="shrink-0 space-y-1 overflow-hidden border-t border-slate-100 px-4 py-2">
        <WebsiteLink onLeave={onLeave} />
        <LogOutButton onSignOut={onSignOut} />
        <div className="flex min-h-12 min-w-0 items-center gap-2.5 py-1" data-nav-tip={name}>
          <span className="flex w-11 shrink-0 justify-center">
            <AvatarThumbnail url={avatarUrl} name={name} size={34} />
          </span>
          <span className="min-w-0 nav-mini:sr-only">
            <span className="block truncate text-sm font-bold text-slate-900">{name}</span>
            {/* In full, wrapping where they must: cut to "..." they could not
                be read back to support, which is what they are shown for. */}
            <span className="block text-xs leading-snug text-slate-600 [overflow-wrap:anywhere]">
              {/* A long one breaks before its @, not one letter from the end. */}
              {email.split("@")[0]}
              <wbr />
              {email.slice(email.split("@")[0].length)}
            </span>
            {code && <span className="block font-mono text-xs font-semibold text-slate-700 [overflow-wrap:anywhere]">{code}</span>}
          </span>
        </div>
        <button
          type="button"
          data-testid="nav-width-toggle"
          data-nav-tip="Show names"
          onClick={() => setNavWidth(currentNavWidth() === "mini" ? "wide" : "mini")}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 hover:text-slate-900"
        >
          <span className="flex w-11 shrink-0 justify-center">
            <i aria-hidden="true" className="fa-solid fa-angles-left text-sm nav-mini:rotate-180"></i>
          </span>
          <span className="whitespace-nowrap nav-mini:hidden">Show icons only</span>
          <span className="hidden nav-mini:block nav-mini:sr-only">Show names</span>
        </button>
      </div>

      {tip && (
        <span
          aria-hidden="true"
          data-testid="nav-tip"
          style={{ top: tip.top }}
          className="pointer-events-none fixed left-[calc(var(--nav-w)+0.5rem)] -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white shadow-lg"
        >
          {tip.text}
        </span>
      )}
    </nav>
  );
}

/** A menu entry's box, the same in the side menu and the phone's menus. */
export function navEntryClass(active: boolean) {
  return `group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl text-left text-sm transition-colors ${
    active ? "bg-teal-50 font-bold text-teal-800" : "font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
  }`;
}

/** What is inside it: the icon, its name, and a count or a dot. The mark sits
 *  at the end of the row, and on the icon's corner when only icons show. */
export function NavEntryFace({ icon, label, active = false, mark }: { icon: string; label: string; active?: boolean; mark?: ReactNode }) {
  return (
    <>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
            active ? "bg-teal-700 text-white" : "text-slate-500 group-hover:text-slate-900"
          }`}
        >
          <i aria-hidden="true" className={`fa-solid ${icon} text-base`}></i>
        </span>
      </span>
      <span className="min-w-0 flex-1 py-1 leading-snug nav-mini:sr-only">{label}</span>
      {mark && <span className="mr-3 flex shrink-0 nav-mini:absolute nav-mini:left-7 nav-mini:top-0.5 nav-mini:mr-0">{mark}</span>}
    </>
  );
}

/**
 * Out to the public site, still signed in. Every dashboard hides the public
 * menu, so without this the only way off is Log Out. "Go to website", not
 * "Back to Home": the menu's first entry is already called Home. A plain
 * anchor on purpose -- client-side transitions into a differently-chromed
 * route were silently not completing.
 */
export function WebsiteLink({ onLeave }: { onLeave: () => void }) {
  return (
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a href="/" onClick={onLeave} data-nav-tip="Go to website" className={navEntryClass(false)}>
      <NavEntryFace icon="fa-globe" label="Go to website" />
    </a>
  );
}

export function LogOutButton({ onSignOut, danger = false }: { onSignOut: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onSignOut}
      data-nav-tip="Log Out"
      className={danger ? "group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl text-left text-sm font-semibold text-red-700 transition-colors hover:bg-red-50" : navEntryClass(false)}
    >
      <NavEntryFace icon="fa-arrow-right-from-bracket" label="Log Out" />
    </button>
  );
}
