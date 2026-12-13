"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import CatalogImage from "@/components/catalog/CatalogImage";
import Price from "@/components/pricing/Price";
import Link from "@/components/system/ProgressLink";
import { quickStartHref } from "@/lib/homeMix";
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

type Mode = "video" | "home";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The new home page's hero: "What do you need help with?"
 *
 * A tile per condition from the live catalogue (radio group: arrow keys move
 * and pick, as a radio group does), the picked one explained beside a
 * quick-start card, and the card's own condition list kept in step with the
 * tiles. "Continue" opens the real booking wizard on that condition --
 * /book for a video session, /book-home-visit for a visit -- where step one
 * holds the time picker. Nothing is booked or priced here that the wizard
 * does not price again.
 *
 * The home-visit option exists only while a visit can actually be booked
 * (`homeVisitBookable`); its price depends on the visitor's own area, so
 * the card says it is shown before paying rather than quoting one.
 *
 * Server HTML shows the first condition picked, fully drawn. Switching
 * cross-fades the explanation (AnimatePresence, `initial={false}` so the
 * first paint never animates); reduced motion swaps it instantly.
 */
export default function ConditionPicker({
  conditions,
  homeVisitBookable,
  hasMore,
  subtitle,
}: {
  conditions: PickerCondition[];
  homeVisitBookable: boolean;
  hasMore: boolean;
  subtitle: string;
}) {
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("video");
  const reduce = useHydrationSafeReducedMotion();
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const selectId = useId();
  const picked = conditions[index] ?? conditions[0];

  function pick(next: number, focus = false) {
    const n = (next + conditions.length) % conditions.length;
    setIndex(n);
    if (focus) tiles.current[n]?.focus();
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

  const activeMode: Mode = homeVisitBookable ? mode : "video";
  const href = quickStartHref(activeMode, picked?.linkKey ?? null);

  return (
    <section id="what-hurts" aria-labelledby="what-hurts-title" className="relative overflow-hidden bg-slate-50">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-teal-200/40 blur-3xl"
      />
      <div className="relative mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-12 pt-8 sm:px-6 sm:pt-12 lg:gap-8 lg:px-8 lg:pb-16 2xl:max-w-[1440px]">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <h1
            id="what-hurts-title"
            className="font-display min-w-0 flex-[1_1_32rem] text-4xl font-extrabold leading-[1.04] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl"
          >
            What do you need help with?
          </h1>
          <p className="min-w-0 flex-[0_1_24rem] text-base leading-relaxed text-slate-600">{subtitle}</p>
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
            <div
              role="radiogroup"
              aria-label="What do you need help with"
              // A swipeable strip on a phone (eight tiles in a grid pushed the
              // booking card three screens down), a grid from tablets up.
              className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 sm:pb-0 sm:pt-0 lg:grid-cols-8"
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
                    onClick={() => pick(i)}
                    onKeyDown={(e) => onTileKey(e, i)}
                    whileHover={reduce ? undefined : { y: -4 }}
                    whileTap={reduce ? undefined : { scale: 0.97 }}
                    transition={{ type: "spring", stiffness: 380, damping: 26 }}
                    className={`group flex w-36 flex-none snap-start flex-col overflow-hidden rounded-2xl border bg-white p-1.5 sm:w-auto text-left shadow-sm outline-none transition-[border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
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

            <div className="flex flex-wrap items-start gap-x-14 gap-y-8 rounded-[28px] bg-white p-5 shadow-xl shadow-slate-900/5 ring-1 ring-slate-200/70 sm:p-8 lg:p-10">
              <div className="min-w-0 flex-[1_1_22rem]" aria-live="polite">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={picked.id}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? { opacity: 1 } : { opacity: 0, y: -8 }}
                    transition={{ duration: reduce ? 0 : 0.28, ease: EASE }}
                    className="flex flex-col gap-3.5"
                    data-testid="mix-picked"
                  >
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-700">You picked</p>
                    <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-4xl">
                      {picked.title}
                    </h2>
                    {picked.description && (
                      <p className="text-base leading-relaxed text-slate-700 sm:text-lg">{picked.description}</p>
                    )}
                    {picked.points.length > 0 && (
                      <ul className="flex flex-col gap-2.5 text-slate-700">
                        {picked.points.map((p, i) => (
                          <motion.li
                            key={p}
                            initial={reduce ? false : { opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : 0.06 * i + 0.08, ease: EASE }}
                            className="flex gap-2.5"
                          >
                            <i aria-hidden="true" className="fa-solid fa-check mt-1 text-sm text-teal-700" />
                            {p}
                          </motion.li>
                        ))}
                      </ul>
                    )}
                    <ul className="mt-1 flex flex-wrap gap-2" aria-label="What every session includes">
                      <li className="rounded-full bg-teal-50 px-3 py-1.5 text-[13px] font-semibold text-teal-900">
                        {picked.lengthLabel ? `${picked.lengthLabel} · one-to-one` : "One-to-one"}
                      </li>
                      <li className="rounded-full bg-teal-50 px-3 py-1.5 text-[13px] font-semibold text-teal-900">
                        Licensed physio
                      </li>
                      <li className="rounded-full bg-teal-50 px-3 py-1.5 text-[13px] font-semibold text-teal-900">
                        Written plan after
                      </li>
                    </ul>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div
                id="quick-start"
                className="mx-auto w-full min-w-0 flex-[0_1_26rem] rounded-3xl border border-slate-200 bg-slate-50 p-5 sm:p-6"
                data-testid="mix-quick-start"
              >
                <h2 className="font-display text-xl font-bold text-slate-900">Book your first session</h2>
                {homeVisitBookable && (
                  <div role="radiogroup" aria-label="How do you want to be seen" className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
                    {(["video", "home"] as const).map((m) => {
                      const on = activeMode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setMode(m)}
                          className={`relative min-h-11 rounded-lg px-3 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-500 ${
                            on ? "text-slate-900" : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {on && (
                            <motion.span
                              layoutId={reduce ? undefined : "mix-mode-pill"}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-lg bg-white shadow-sm"
                              transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            />
                          )}
                          <span className="relative inline-flex items-center gap-2 whitespace-nowrap">
                            <i aria-hidden="true" className={`fa-solid ${m === "video" ? "fa-video" : "fa-house-medical"} text-xs`} />
                            {m === "video" ? "Video" : "Home visit"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <label htmlFor={selectId} className="mt-4 block text-sm font-semibold text-slate-700">
                  Condition
                </label>
                <select
                  id={selectId}
                  value={picked.id}
                  onChange={(e) => pick(Math.max(0, conditions.findIndex((c) => c.id === e.target.value)))}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                >
                  {conditions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>

                <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-4">
                  {activeMode === "video" ? (
                    <>
                      <span className="text-sm text-slate-600">
                        Video session{picked.lengthLabel ? ` · ${picked.lengthLabel}` : ""}
                      </span>
                      <span className="font-display text-2xl font-extrabold text-slate-900">
                        <Price paise={picked.pricePaise} />
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-slate-600">
                      Your area&apos;s price, travel included, is shown before you pay.
                    </span>
                  )}
                </div>

                <motion.div
                  className="mt-4"
                  whileHover={reduce ? undefined : { y: -2 }}
                  whileTap={reduce ? undefined : { scale: 0.98 }}
                  transition={{ type: "spring", stiffness: 400, damping: 22 }}
                >
                  <Link
                    href={href}
                    className="group flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-base font-bold text-white shadow-lg shadow-teal-900/15 transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
                    data-testid="mix-continue"
                  >
                    {activeMode === "video" ? "Book a video session" : "Book a home visit"}
                    <i aria-hidden="true" className="fa-solid fa-arrow-right text-sm transition-transform group-hover:translate-x-1" />
                  </Link>
                </motion.div>
                <p className="mt-3 text-center text-xs text-slate-500">
                  {activeMode === "video"
                    ? "Pick a time next. Pay by UPI, price shown first."
                    : "Check your pincode next. Pay online or in cash."}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
