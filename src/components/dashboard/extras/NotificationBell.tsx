"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useToast } from "@/lib/toast";
import { useLeavingPage } from "@/lib/useLeavingPage";
import { formatClinicDate } from "@/lib/formatDateTime";
import { parseRichText, richTextToPlain } from "@/lib/richText";
import { badgeLabel, describeAge, stillLive, type DashboardAnnouncement } from "@/lib/announcements";
import { WithDashboardExtras } from "./DashboardExtrasProvider";
import AnnouncementDialog from "./AnnouncementDialog";
import { dismiss, markRead, useNotificationState } from "./notificationStore";

/**
 * The bell: every live notice from the clinic for this person, with a count
 * of the ones they have not read.
 *
 * A notice arrives one of two ways, chosen by the admin. **Pop-up first**: it
 * opens once by itself (NotificationPopupHost) and, closed, waits here
 * already read. **Bell only**: it adds to the count, and opening it here
 * reads it. Either way it stays until the clinic's end date passes -- then
 * it leaves by itself -- unless the person dismisses it, which hides it for
 * them alone. One the admin made **pinned** has a lock instead of a dismiss.
 *
 * Nothing here decides what is live or who it is for: the layout's gate did,
 * on the server, including that a notice sent to named people reaches only
 * them. This drops one whose end passes while the tab is open, and reflects
 * what the person does, through the shared store so the other bell on the
 * page, the banner and the pop-up agree.
 *
 * A popover, not a modal: it closes on Escape, on a tap outside, and when
 * focus leaves it, and gives focus back to the bell.
 */
export default function NotificationBell({ className = "" }: { className?: string }) {
  return (
    <WithDashboardExtras render={(extras) => <Bell source={extras.announcements} className={className} />} />
  );
}

function excerpt(body: string | null): string {
  return richTextToPlain(parseRichText(body, { tables: true })).replace(/\s+/g, " ").trim();
}

function ScopeIcon({ a }: { a: DashboardAnnouncement }) {
  const icon = a.forYou ? "fa-user" : a.scopeLabel === "Everyone" ? "fa-bullhorn" : "fa-users";
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"
    >
      <i className={`fa-solid ${icon} text-sm`}></i>
    </span>
  );
}

function Bell({ source, className }: { source: DashboardAnnouncement[]; className: string }) {
  const { closed, read } = useNotificationState();
  const { show } = useToast();
  const markLeaving = useLeavingPage();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  // Null on the first render so it matches the server's; set by the tick.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const headingId = useId();

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  const list = useMemo(
    () =>
      (nowMs === null ? source : stillLive(source, nowMs))
        .filter((a) => !(a.dismissible && closed.has(a.id)))
        .map((a) => ({ ...a, read: a.read || read.has(a.id) })),
    [source, nowMs, closed, read]
  );
  const unread = list.filter((a) => !a.read);

  // Escape, a tap outside, or focus leaving closes it.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !reading) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    function onPointer(e: PointerEvent) {
      if (reading) return;
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, reading]);

  async function onDismiss(a: DashboardAnnouncement) {
    const ok = await dismiss(a.id);
    if (!ok) show("That notification couldn't be dismissed just now. Please try again.", "error");
  }

  const readingNow = reading ? list.find((a) => a.id === reading) ?? null : null;
  const count = unread.length;

  return (
    <div
      ref={wrapRef}
      className={`relative ${className}`}
      onBlur={(e) => {
        if (!reading && open && !e.currentTarget.contains(e.relatedTarget as Node | null) && e.relatedTarget) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        data-testid="notification-bell"
        className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
      >
        <i aria-hidden="true" className="fa-solid fa-bell text-base"></i>
        {count > 0 && (
          <span
            aria-hidden="true"
            data-testid="notification-badge"
            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-orange-700 px-1 text-[11px] font-bold leading-none text-white"
          >
            {badgeLabel(count)}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={headingId}
          data-testid="notification-panel"
          className="fixed inset-x-3 top-16 z-50 flex max-h-[min(36rem,calc(100dvh-6rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <h2 id={headingId} className="flex-1 font-display text-base font-bold text-slate-900">
              Notifications
            </h2>
            {count > 0 && (
              <button
                type="button"
                onClick={() => markRead(unread.map((a) => a.id))}
                data-testid="notification-mark-all"
                className="min-h-11 rounded-lg px-2 text-[13px] font-bold text-teal-700 hover:bg-teal-50"
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
              aria-label="Close notifications"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <i aria-hidden="true" className="fa-solid fa-xmark text-sm"></i>
            </button>
          </div>

          {list.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-slate-600" data-testid="notification-empty">
              You&apos;re all caught up. Anything new from the clinic shows here.
            </p>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
              {list.map((a) => {
                const text = excerpt(a.body);
                return (
                  <li key={a.id} className="flex gap-3 px-4 py-3.5" data-testid="notification-item" data-read={a.read ? "true" : "false"}>
                    <ScopeIcon a={a} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          {a.scopeLabel}
                        </span>
                        {!a.dismissible && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            Pinned by the clinic
                          </span>
                        )}
                        <span className="flex-1"></span>
                        {nowMs !== null && (
                          <span className="text-xs text-slate-600">{describeAge(a.startsAt, nowMs, formatClinicDate)}</span>
                        )}
                        {!a.read && (
                          <span className="h-2 w-2 rounded-full bg-orange-700">
                            <span className="sr-only">Unread</span>
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          markRead([a.id]);
                          setReading(a.id);
                        }}
                        aria-haspopup="dialog"
                        className="mt-1.5 block text-left text-sm font-bold text-slate-900 hover:text-teal-800 hover:underline"
                      >
                        {a.title}
                      </button>
                      {text && <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-slate-600">{text}</p>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4">
                        {a.cta ? (
                          <a
                            href={a.cta.href}
                            {...(a.cta.external
                              ? { target: "_blank", rel: "noopener noreferrer", onClick: () => markRead([a.id]) }
                              : {
                                  onClick: () => {
                                    markRead([a.id]);
                                    markLeaving();
                                  },
                                })}
                            className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 text-[13px] font-bold text-teal-700 hover:text-teal-800"
                          >
                            {a.cta.label}
                            <i
                              aria-hidden="true"
                              className={`fa-solid ${a.cta.external ? "fa-arrow-up-right-from-square" : "fa-arrow-right"} text-[11px]`}
                            ></i>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              markRead([a.id]);
                              setReading(a.id);
                            }}
                            className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center text-[13px] font-bold text-teal-700 hover:text-teal-800"
                          >
                            Read more
                          </button>
                        )}
                      </div>
                    </div>
                    {a.dismissible ? (
                      <button
                        type="button"
                        onClick={() => onDismiss(a)}
                        aria-label={`Dismiss: ${a.title}`}
                        data-testid="notification-dismiss"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <i aria-hidden="true" className="fa-solid fa-xmark text-sm"></i>
                      </button>
                    ) : (
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center text-amber-700"
                        title="The clinic keeps this one here until it ends"
                      >
                        <i aria-hidden="true" className="fa-solid fa-lock text-xs"></i>
                        <span className="sr-only">Can&apos;t be dismissed</span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
            Each one stays until the clinic&apos;s end date. Dismissing hides it for you only.
          </p>
        </div>
      )}

      {readingNow && <AnnouncementDialog announcement={readingNow} onClose={() => setReading(null)} />}
    </div>
  );
}
