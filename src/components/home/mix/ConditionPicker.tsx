"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import CatalogImage from "@/components/catalog/CatalogImage";
import Link from "@/components/system/ProgressLink";
import ConditionFilm from "@/components/home/mix/ConditionFilm";
import { usePricing } from "@/components/pricing/PricingProvider";
import QuickStartCard from "@/components/home/mix/QuickStartCard";
import { conditionClipFor } from "@/lib/conditionClips";
import { mayNudge, panelScrollTarget, type PanelScrollInput } from "@/lib/panelScroll";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";

export type PickerCondition = {
  id: string;
  /** The link name /book reads (`?category=`): the slug, else the id. */
  linkKey: string;
  title: string;
  description: string | null;
  points: string[];
  pricePaise: number;
  /** "45 min" from the row's own length; null when it has none. */
  lengthLabel: string | null;
  imageUrl: string | null;
  focalX: number | null;
  focalY: number | null;
};

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The new home page's hero: "What do you need help with?"
 *
 * A tile per condition from the live catalogue (radio group: arrow keys move
 * and pick, as a radio group does), the picked one explained beside the
 * quick-start card (QuickStartCard). The question is asked once: the card
 * carries the pick, and "Change" goes back to the tiles.
 *
 * The tiles are a two-column grid on a phone, every one listed down the
 * page, and four across on a tablet. From a laptop up they become one row
 * that scrolls sideways: arrow buttons, a trackpad swipe, a mouse drag, and
 * a thin bar under it showing how far along the row is. The row snaps to a
 * tile; a drag turns snapping off until it is let go, and a drag never
 * counts as a click on the tile it started on.
 *
 * Server HTML shows the first condition picked, fully drawn. Switching
 * cross-fades the explanation (AnimatePresence, `initial={false}` so the
 * first paint never animates); reduced motion swaps it instantly.
 *
 * Behind the explanation plays the picked condition's film (ConditionFilm,
 * conditionClips.ts) under a wash; the booking card is untouched by it. The
 * panel is a size container: from 1100px wide the words narrow to 35rem so
 * a window of film opens between them and the card.
 *
 * Tapping or clicking a tile glides the page to the panel, landing it just
 * under the sticky header (panelScroll.ts) -- unless the whole panel is
 * already on screen. Arrow keys and keyboard activation pick without
 * moving the page, so browsing with the keyboard never jumps away from the
 * focused tile; reduced motion jumps instead of gliding.
 */
export default function ConditionPicker({
  conditions,
  homeVisitBookable: homeVisitLive,
  hasMore,
  intro,
  subtitle,
  homeVisitPlace = null,
  whatsappHref = null,
}: {
  conditions: PickerCondition[];
  homeVisitBookable: boolean;
  hasMore: boolean;
  /** Who this is, said before the question: the first words on the page. */
  intro: ReactNode;
  subtitle: string;
  homeVisitPlace?: string | null;
  whatsappHref?: string | null;
}) {
  const { homeVisitsOffered } = usePricing();
  // Not offered to a visitor in a country we do not visit.
  const homeVisitBookable = homeVisitLive && homeVisitsOffered;
  const [index, setIndex] = useState(0);
  const reduce = useHydrationSafeReducedMotion();
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const row = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picked = conditions[index] ?? conditions[0];

  // The PC row: which ends can still be scrolled to (arrows), and the bar.
  const [ends, setEnds] = useState({ scrollable: false, atStart: true, atEnd: true, thumbW: 1, thumbX: 0 });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const scrollable = el.scrollWidth > el.clientWidth + 2;
    setEnds({
      scrollable,
      atStart: el.scrollLeft <= 2,
      atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      thumbW: el.clientWidth / el.scrollWidth,
      thumbX: el.scrollLeft / el.scrollWidth,
    });
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  function page(direction: 1 | -1) {
    const el = row.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
  }

  // Mouse drag on the PC row. Touch and trackpad already scroll it natively.
  const drag = useRef<{ x: number; left: number; moved: boolean; id: number } | null>(null);
  const suppressClick = useRef(false);
  function onRowPointerDown(e: PointerEvent<HTMLDivElement>) {
    const el = row.current;
    if (!el || e.pointerType !== "mouse" || e.button !== 0 || el.scrollWidth <= el.clientWidth + 2) return;
    drag.current = { x: e.clientX, left: el.scrollLeft, moved: false, id: e.pointerId };
  }
  function onRowPointerMove(e: PointerEvent<HTMLDivElement>) {
    const el = row.current;
    const d = drag.current;
    if (!el || !d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      el.setPointerCapture(d.id);
      el.style.scrollSnapType = "none";
      el.dataset.dragging = "";
    }
    if (d.moved) el.scrollLeft = d.left - dx;
  }
  function endDrag() {
    const el = row.current;
    const d = drag.current;
    drag.current = null;
    if (!el || !d?.moved) return;
    suppressClick.current = true;
    if (el.hasPointerCapture(d.id)) el.releasePointerCapture(d.id);
    delete el.dataset.dragging;
    el.style.scrollSnapType = "";
  }

  function pick(next: number, focus = false) {
    const n = (next + conditions.length) % conditions.length;
    setIndex(n);
    if (focus) tiles.current[n]?.focus();
  }

  // Glide to "You picked" after a tap: the panel's top lands under the
  // sticky header as it will be once scrolled (the debug bar on staging, and
  // the new home's bar, which eases from 64px to 56px on scroll and, being in
  // the page's flow, lifts everything under it by the difference). When the
  // glide ends, one settling pass puts it on the exact spot -- browsers
  // differ on whether they absorb that lift -- unless the visitor scrolled
  // during it.
  const settle = useRef<(() => void) | null>(null);
  useEffect(() => () => settle.current?.(), []);

  function measurePicked(): PanelScrollInput | null {
    const el = stage.current;
    if (!el) return null;
    const nav = document.querySelector<HTMLElement>("[data-site-nav]");
    let headerBottom = 0;
    // The bar as it will be once scrolled: 56px, not the 64px it starts at.
    let shrink = 0;
    if (nav) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const navRow = nav.querySelector<HTMLElement>("[data-site-nav-row]");
      const shrinks = document.documentElement.dataset.home === "mix" && !nav.hasAttribute("data-scrolled");
      shrink = shrinks && navRow ? Math.max(0, navRow.offsetHeight - 3.5 * rem) : 0;
      headerBottom = (parseFloat(getComputedStyle(nav).top) || 0) + nav.offsetHeight - shrink;
    }
    const bar = document.querySelector<HTMLElement>("[data-tabbar]");
    const bottomInset = bar && getComputedStyle(bar).display !== "none" ? bar.offsetHeight : 0;
    const rect = el.getBoundingClientRect();
    return {
      scrollY: window.scrollY,
      panelTop: rect.top,
      panelHeight: rect.height,
      viewportHeight: window.innerHeight,
      headerBottom,
      bottomInset,
      gap: window.innerWidth >= 1024 ? 16 : 12,
    };
  }

  function revealPicked() {
    settle.current?.();
    const first = measurePicked();
    const target = first && panelScrollTarget(first);
    if (target == null) return;
    // "instant", not "auto": the page's CSS scroll-behavior is smooth.
    window.scrollTo({ top: target, behavior: reduce ? "instant" : "smooth" });

    let timer = 0;
    const done = () => {
      window.removeEventListener("scrollend", done);
      window.clearTimeout(timer);
      settle.current = null;
      const now = measurePicked();
      if (!now || !mayNudge(target, now.scrollY)) return;
      const exact = panelScrollTarget({ ...now, force: true, minMove: 2 });
      if (exact != null) window.scrollTo({ top: exact, behavior: "instant" });
    };
    // scrollend where supported; the timer covers browsers without it.
    window.addEventListener("scrollend", done);
    timer = window.setTimeout(done, 1200);
    settle.current = () => {
      window.removeEventListener("scrollend", done);
      window.clearTimeout(timer);
      settle.current = null;
    };
  }

  /** "Change": back to the tile that is picked, focused, mid-screen. */
  function backToTiles() {
    settle.current?.();
    const tile = tiles.current[index];
    tile?.focus({ preventScroll: true });
    tile?.scrollIntoView({ block: "center", inline: "nearest", behavior: reduce ? "instant" : "smooth" });
  }

  function onTileKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const keys: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowDown: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - 1,
      Home: 0,
      End: conditions.length - 1,
    };
    if (!(e.key in keys)) return;
    e.preventDefault();
    pick(keys[e.key], true);
  }

  return (
    <section id="what-hurts" aria-labelledby="what-hurts-title" className="relative overflow-hidden bg-slate-50">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-teal-200/40 blur-3xl"
      />
      <div className="relative mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-12 pt-8 sm:px-6 sm:pt-12 lg:gap-8 lg:px-8 lg:pb-16 2xl:max-w-[1440px]">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <p className="font-display min-w-0 flex-[1_1_100%] text-lg font-bold leading-snug text-teal-800 sm:text-xl" data-testid="mix-intro">
            {intro}
          </p>
          <h1
            id="what-hurts-title"
            className="font-display min-w-0 flex-[1_1_32rem] text-[2rem] font-extrabold leading-[1.04] tracking-tight text-slate-900 sm:text-5xl lg:flex-[1_0_auto] lg:text-[3.375rem] 2xl:text-6xl"
          >
            What do you need help with?
          </h1>
          <p className="min-w-0 flex-[0_1_24rem] text-base leading-relaxed text-slate-600 lg:flex-[0_1_20rem]">{subtitle}</p>
        </div>

        {conditions.length === 0 && (
          // An empty catalogue (or a failed read) still leaves a way in.
          <div className="flex flex-wrap gap-3">
            <Link
              href="/book"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-teal-700 px-6 font-bold text-white shadow-lg shadow-teal-900/15 transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
            >
              Book a video session
            </Link>
            {homeVisitBookable && (
              <Link
                href="/book-home-visit"
                className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-6 font-bold text-slate-800 transition hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
              >
                Book a home visit
              </Link>
            )}
          </div>
        )}

        {conditions.length > 0 && (
          <>
            <div className="relative">
            <div
              ref={row}
              role="radiogroup"
              aria-label="What do you need help with"
              // Phone: two across, every tile listed down. Tablet: four
              // across. Laptop up: one row that scrolls sideways (arrows,
              // swipe, drag), snapping to a tile.
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:-mx-2 lg:flex lg:snap-x lg:snap-mandatory lg:scroll-px-2 lg:gap-3 lg:overflow-x-auto lg:overscroll-x-contain lg:px-2 lg:pb-3 lg:pt-1.5 [scrollbar-width:none] lg:cursor-grab lg:data-[dragging]:cursor-grabbing lg:data-[dragging]:select-none [&::-webkit-scrollbar]:hidden"
              onPointerDown={onRowPointerDown}
              onPointerMove={onRowPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onClickCapture={(e) => {
                if (suppressClick.current) {
                  suppressClick.current = false;
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onDragStart={(e) => e.preventDefault()}
              data-testid="mix-condition-tiles"
            >
              {conditions.map((c, i) => {
                const on = i === index;
                return (
                  <motion.button
                    key={c.id}
                    ref={(el) => {
                      tiles.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    onClick={(e) => {
                      pick(i);
                      // A pointer tap (detail > 0) glides to the panel; a
                      // keyboard press (detail 0) keeps the page still.
                      if (e.detail > 0) requestAnimationFrame(revealPicked);
                    }}
                    onKeyDown={(e) => onTileKey(e, i)}
                    whileHover={reduce ? undefined : { y: -4 }}
                    whileTap={reduce ? undefined : { scale: 0.97 }}
                    transition={{ type: "spring", stiffness: 380, damping: 26 }}
                    className={`group flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white p-1.5 text-left shadow-sm lg:w-[13.5rem] lg:flex-none lg:snap-start outline-none transition-[border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
                      on
                        ? "border-teal-700 shadow-lg shadow-teal-900/10 ring-2 ring-teal-700/30"
                        : "border-slate-200 hover:border-teal-300"
                    }`}
                  >
                    <span className="relative block overflow-hidden rounded-xl">
                      <CatalogImage
                        src={c.imageUrl}
                        focalX={c.focalX}
                        focalY={c.focalY}
                        className="aspect-[3/2] h-auto transition-transform duration-500 group-hover:scale-105"
                      />
                      {on && (
                        <motion.span
                          layoutId={reduce ? undefined : "mix-picked-check"}
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 text-[11px] text-white shadow"
                        >
                          <i className="fa-solid fa-check" />
                        </motion.span>
                      )}
                    </span>
                    <span className="block px-1 pb-0.5 pt-2 text-sm font-bold leading-snug text-slate-900">{c.title}</span>
                  </motion.button>
                );
              })}
            </div>

            {/* PC row controls. Only drawn while the row is wider than the
                screen; each arrow fades out at its own end. */}
            {ends.scrollable && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 -left-2 hidden w-16 bg-gradient-to-r from-slate-50 to-transparent transition-opacity duration-300 lg:block ${ends.atStart ? "opacity-0" : "opacity-100"}`}
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 -right-2 hidden w-16 bg-gradient-to-l from-slate-50 to-transparent transition-opacity duration-300 lg:block ${ends.atEnd ? "opacity-0" : "opacity-100"}`}
                />
                {([-1, 1] as const).map((dir) => {
                  const hidden = dir === -1 ? ends.atStart : ends.atEnd;
                  return (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => page(dir)}
                      aria-label={dir === -1 ? "Show earlier conditions" : "Show more conditions"}
                      tabIndex={hidden ? -1 : 0}
                      aria-hidden={hidden || undefined}
                      className={`absolute top-[38%] hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-lg shadow-slate-900/10 outline-none transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-teal-700 hover:text-white focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 active:scale-95 lg:flex ${
                        dir === -1 ? "-left-4" : "-right-4"
                      } ${hidden ? "pointer-events-none opacity-0" : "opacity-100"}`}
                      data-testid={dir === -1 ? "mix-row-prev" : "mix-row-next"}
                    >
                      <i aria-hidden="true" className={`fa-solid ${dir === -1 ? "fa-chevron-left" : "fa-chevron-right"} text-sm`} />
                    </button>
                  );
                })}
                <div aria-hidden="true" className="relative mx-auto mt-2 hidden h-1 w-40 overflow-hidden rounded-full bg-slate-200 lg:block">
                  <div
                    className="absolute inset-y-0 rounded-full bg-teal-600"
                    style={{ width: `${ends.thumbW * 100}%`, left: `${ends.thumbX * 100}%` }}
                  />
                </div>
              </>
            )}
            </div>

            {hasMore && (
              <p className="-mt-2 text-sm">
                <Link
                  href="/conditions"
                  className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-teal-800 underline-offset-4 hover:underline"
                >
                  Something else? See every condition we treat
                  <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs" />
                </Link>
              </p>
            )}

            <div
              ref={stage}
              className="group/stage @container relative isolate overflow-hidden rounded-[28px] bg-white shadow-xl shadow-slate-900/5 ring-1 ring-slate-200/70"
              data-testid="mix-picked-stage"
            >
              <ConditionFilm clip={conditionClipFor(picked.linkKey)} />
              <div className="relative flex flex-wrap items-start gap-x-14 gap-y-4 p-4 sm:gap-y-8 sm:p-8 lg:p-10 @min-[1100px]:flex-nowrap @min-[1100px]:justify-between">
                <div className="min-w-0 flex-[1_1_22rem] @min-[1100px]:max-w-[35rem] @min-[1100px]:flex-[0_1_35rem]" aria-live="polite">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={picked.id}
                      initial={reduce ? false : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 1 } : { opacity: 0, y: -8 }}
                      transition={{ duration: reduce ? 0 : 0.28, ease: EASE }}
                      className="flex flex-col gap-2 sm:gap-3.5"
                      data-testid="mix-picked"
                    >
                      <div className="flex items-center justify-between gap-3 sm:justify-start">
                        <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-teal-900">You picked</p>
                        {conditions.length > 1 && (
                          <button
                            type="button"
                            onClick={backToTiles}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal-800 underline underline-offset-4 outline-none transition hover:text-teal-950 focus-visible:ring-2 focus-visible:ring-teal-500"
                            data-testid="mix-change"
                          >
                            Change<span className="sr-only"> what you need help with</span>
                          </button>
                        )}
                      </div>
                      <h2 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-4xl @min-[1100px]:text-[44px]">
                        {picked.title}
                      </h2>
                      {picked.description && (
                        <p className="text-base leading-relaxed text-slate-700 sm:text-lg">{picked.description}</p>
                      )}
                      {picked.points.length > 0 && (
                        <ul className="flex flex-col gap-1.5 text-slate-800 sm:gap-2.5">
                          {picked.points.map((p, i) => (
                            <motion.li
                              key={p}
                              initial={reduce ? false : { opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : 0.06 * i + 0.08, ease: EASE }}
                              // Three on a phone, so the booking card stays close.
                              className="flex gap-2.5 max-sm:[&:nth-child(n+4)]:hidden"
                            >
                              <span
                                aria-hidden="true"
                                className="mt-0.5 flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full bg-teal-100 text-teal-700 ring-1 ring-inset ring-teal-200"
                              >
                                <i className="fa-solid fa-check text-[11px]" />
                              </span>
                              {p}
                            </motion.li>
                          ))}
                        </ul>
                      )}
                      {/* Not on a phone: the length is in the card just below, and the
                          card's button should be on the first screen. */}
                      <ul className="mt-1 flex flex-wrap gap-2 max-sm:hidden" aria-label="What every session includes">
                        <li className="rounded-full bg-white/70 px-3 py-1.5 text-[13px] font-semibold text-teal-900 ring-1 ring-inset ring-teal-200 backdrop-blur-sm">
                          {picked.lengthLabel ? `${picked.lengthLabel} · one-to-one` : "One-to-one"}
                        </li>
                        <li className="rounded-full bg-white/70 px-3 py-1.5 text-[13px] font-semibold text-teal-900 ring-1 ring-inset ring-teal-200 backdrop-blur-sm">
                          Licensed physio
                        </li>
                        <li className="rounded-full bg-white/70 px-3 py-1.5 text-[13px] font-semibold text-teal-900 ring-1 ring-inset ring-teal-200 backdrop-blur-sm">
                          Written plan after
                        </li>
                      </ul>
                    </motion.div>
                  </AnimatePresence>
                </div>

                <QuickStartCard
                  picked={picked}
                  homeVisitBookable={homeVisitBookable}
                  homeVisitPlace={homeVisitPlace}
                  whatsappHref={whatsappHref}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
