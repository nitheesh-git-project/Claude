"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/lib/toast";
import { bannerAnnouncements, stillLive, type DashboardAnnouncement } from "@/lib/announcements";
import { WithDashboardExtras } from "./DashboardExtrasProvider";
import AnnouncementDialog from "./AnnouncementDialog";
import { dismiss, markRead, useNotificationState } from "./notificationStore";

/**
 * The picture banner on a dashboard's home, for the notices an admin asked
 * to show there ("Also show as a banner on Home"). Every notice is under the
 * bell whatever this says; the banner is the opt-in extra for campaigns that
 * want a picture in front of people.
 *
 * Home only. It used to have a one-line `slim` form on every other screen;
 * the bell's count replaced it, because a line on each step of a booking
 * pushed the task down the page for something the bell already says.
 *
 * The slot is a native scroll-snap row rather than a transform carousel, so
 * a swipe is the browser's own gesture -- momentum, rubber-banding and all --
 * and there is no pointer maths to get subtly wrong on one phone.
 *
 * **It moves by itself only until somebody touches it.** Sliding stops for
 * good on the first swipe, arrow or dot, pauses while the pointer or focus
 * is inside, never starts under "reduce motion", and has its own Pause
 * button -- content that moves for more than a few seconds needs a way to
 * stop it that a keyboard can reach.
 *
 * Nothing here decides what is live: the layout's gate did, on the server.
 * This only drops one whose end passes while the tab stays open, and one
 * the person dismisses (here or under the bell -- one shared store). The
 * pop-up that opens by itself is NotificationPopupHost's, not this.
 */

const SLIDE_MS = 6500;
const EMPTY: DashboardAnnouncement[] = [];

function TextBanner({ title }: { title: string }) {
  return (
    <span className="flex aspect-[6/1] w-full items-center gap-3 bg-teal-700 px-4 text-left text-white sm:gap-5 sm:px-8">
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 sm:h-12 sm:w-12"
      >
        <i className="fa-solid fa-bullhorn text-sm sm:text-lg"></i>
      </span>
      <span className="line-clamp-2 min-w-0 flex-1 font-display text-[clamp(0.95rem,2.3vw,1.7rem)] font-bold leading-tight">
        {title}
      </span>
      <span className="hidden shrink-0 items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold md:flex">
        Read more
        <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs"></i>
      </span>
    </span>
  );
}

export default function AnnouncementBar() {
  return (
    <WithDashboardExtras
      render={(extras) => {
        const banners = bannerAnnouncements(extras.announcements);
        return banners.length > 0 ? <Bar source={banners} /> : null;
      }}
    />
  );
}

function Bar({ source = EMPTY }: { source?: DashboardAnnouncement[] }) {
  const { show } = useToast();
  const { closed } = useNotificationState();
  // Null on the first render so it matches the server's; set by the tick.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [stopped, setStopped] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const list = useMemo(
    () =>
      (nowMs === null ? source : stillLive(source, nowMs)).filter((a) => !(a.dismissible && closed.has(a.id))),
    [source, nowMs, closed]
  );
  const count = list.length;
  const current = Math.min(index, Math.max(0, count - 1));
  const open = openId ? list.find((a) => a.id === openId) ?? null : null;

  const goTo = useCallback(
    (next: number, byPerson: boolean) => {
      if (count === 0) return;
      const target = ((next % count) + count) % count;
      if (byPerson) setStopped(true);
      setIndex(target);
      const el = scroller.current;
      if (el) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollTo({ left: target * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
      }
    },
    [count]
  );

  // Slides by itself: only with more than one, only until touched, never
  // behind the pop-up, in a hidden tab, or under "reduce motion".
  useEffect(() => {
    if (count < 2 || stopped || hovered || openId) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") goTo(current + 1, false);
    }, SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [count, stopped, hovered, openId, current, goTo]);

  function onScroll() {
    const el = scroller.current;
    if (!el || el.clientWidth === 0) return;
    const at = Math.round(el.scrollLeft / el.clientWidth);
    if (at !== current && at >= 0 && at < count) setIndex(at);
  }

  async function close(a: DashboardAnnouncement) {
    const ok = await dismiss(a.id);
    if (!ok) show("That banner couldn't be closed just now. Please try again.", "error");
  }

  if (count === 0) return null;

  const dialog = open ? <AnnouncementDialog announcement={open} onClose={() => setOpenId(null)} /> : null;

  return (
    <section
      aria-label="Announcements"
      aria-roledescription="carousel"
      data-testid="announcement-bar"
      className="mb-5 print:hidden sm:mb-6"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setHovered(true)}
      onBlurCapture={() => setHovered(false)}
    >
      <div className="group/banner relative overflow-hidden rounded-2xl bg-slate-100 shadow-sm ring-1 ring-slate-900/5">
        <div
          ref={scroller}
          onScroll={onScroll}
          onTouchStart={() => setStopped(true)}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {list.map((a, i) => (
            <div
              key={a.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}`}
              inert={i !== current}
              className="relative w-full shrink-0 snap-center"
            >
              <button
                type="button"
                onClick={() => {
                  setStopped(true);
                  setOpenId(a.id);
                  markRead([a.id]);
                }}
                aria-haspopup="dialog"
                aria-label={`${a.title}. Read more`}
                data-testid="announcement-banner"
                className="block w-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-teal-400"
              >
                {a.bannerImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.bannerImageUrl} alt="" className="block aspect-[6/1] w-full object-cover" />
                ) : (
                  <TextBanner title={a.title} />
                )}
              </button>
              {a.dismissible && (
                <button
                  type="button"
                  onClick={() => close(a)}
                  aria-label={`Close: ${a.title}`}
                  data-testid="announcement-close"
                  className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end"
                >
                  <span className="mr-1.5 mt-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/70 text-white transition hover:bg-slate-900 sm:mr-2.5 sm:mt-2.5 sm:h-7 sm:w-7">
                    <i aria-hidden="true" className="fa-solid fa-xmark text-[11px] sm:text-xs"></i>
                  </span>
                </button>
              )}
            </div>
          ))}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => goTo(current - 1, true)}
              aria-label="Previous announcement"
              className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/60 text-white opacity-0 transition hover:bg-slate-900/80 focus-visible:opacity-100 group-hover/banner:opacity-100 lg:flex"
            >
              <i aria-hidden="true" className="fa-solid fa-chevron-left text-sm"></i>
            </button>
            <button
              type="button"
              onClick={() => goTo(current + 1, true)}
              aria-label="Next announcement"
              className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/60 text-white opacity-0 transition hover:bg-slate-900/80 focus-visible:opacity-100 group-hover/banner:opacity-100 lg:flex"
            >
              <i aria-hidden="true" className="fa-solid fa-chevron-right text-sm"></i>
            </button>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="mt-1 flex items-center justify-center gap-1">
          {list.map((a, i) => (
            <button
              key={a.id}
              type="button"
              onClick={() => goTo(i, true)}
              aria-label={`Show announcement ${i + 1} of ${count}`}
              aria-current={i === current ? "true" : undefined}
              className="flex h-8 w-6 items-center justify-center"
            >
              <span
                className={`h-1.5 rounded-full transition-all ${
                  i === current ? "w-5 bg-teal-700" : "w-1.5 bg-slate-400"
                }`}
              ></span>
            </button>
          ))}
          <span className="ml-1 text-[13px] font-semibold text-slate-600" aria-hidden="true">
            {current + 1} of {count}
          </span>
          <button
            type="button"
            onClick={() => setStopped((s) => !s)}
            aria-label={stopped ? "Slide announcements automatically" : "Stop sliding announcements"}
            aria-pressed={stopped}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800"
          >
            <i aria-hidden="true" className={`fa-solid ${stopped ? "fa-play" : "fa-pause"} text-[11px]`}></i>
          </button>
        </div>
      )}
      {dialog}
    </section>
  );
}
