"use client";

import Link from "next/link";
import { MotionConfig, motion } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { SAMPLE_NOTE } from "@/lib/healthProfileShowcase";
import type { DashboardAccent, DashboardMilestoneStatus, ProgressDashboard } from "@/lib/progressDashboard";

// The home page's dashboard deck: one sample patient's dashboard per kind of
// care, swiped (or picked from the tabs, the arrows, the dots or the card
// peeking behind) one at a time, with a scrubber over the first visit and
// the three reviews. It never moves on its own: only a tap, a swipe, a key
// or the Play button changes it, and Play is the one timer (it steps the
// four reviews once, then stops). Reduced motion turns the movement off.

const ACCENTS: Record<DashboardAccent, { ac: string; tint: string; soft: string; mid: string }> = {
  teal: { ac: "#0f766e", tint: "#ccfbf1", soft: "#f0fdfa", mid: "#99f6e4" },
  violet: { ac: "#6d28d9", tint: "#ede9fe", soft: "#f5f3ff", mid: "#c4b5fd" },
  orange: { ac: "#c2410c", tint: "#ffedd5", soft: "#fff7ed", mid: "#fdba74" },
  sky: { ac: "#0369a1", tint: "#e0f2fe", soft: "#f0f9ff", mid: "#7dd3fc" },
  rose: { ac: "#be123c", tint: "#ffe4e6", soft: "#fff1f2", mid: "#fda4af" },
};

function accentVars(a: DashboardAccent): CSSProperties {
  const c = ACCENTS[a];
  return { "--ac": c.ac, "--tint": c.tint, "--soft": c.soft, "--mid": c.mid } as CSSProperties;
}

const STATUS_TEXT: Record<DashboardMilestoneStatus, string> = { reached: "Reached", working: "Working on it", planned: "Planned" };
const STATUS_ROW: Record<DashboardMilestoneStatus, string> = {
  reached: "bg-green-50",
  working: "bg-amber-50",
  planned: "bg-slate-50",
};
const STATUS_DOT: Record<DashboardMilestoneStatus, string> = {
  reached: "bg-green-700 text-white",
  working: "bg-amber-600 text-white",
  planned: "bg-slate-200 text-slate-600",
};
const STATUS_CHIP: Record<DashboardMilestoneStatus, string> = {
  reached: "bg-green-100 text-green-800",
  working: "bg-amber-100 text-amber-900",
  planned: "bg-slate-200 text-slate-700",
};

/** Units printed at the value's own size ("114°", "78%"); the rest are small. */
const INLINE_UNITS = new Set(["°", "%"]);
const SWIPE_PX = 50;
const PLAY_STEP_MS = 1100;

export default function ProgressDashboardDeck({
  dashboards,
  reviews,
}: {
  dashboards: ProgressDashboard[];
  /** "First visit", "Review 2", ... */
  reviews: string[];
}) {
  const n = dashboards.length;
  const last = reviews.length - 1;
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState(last);
  const [direction, setDirection] = useState(1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pointerX = useRef<number | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const stopPlay = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => stopPlay, []);

  const show = (k: number, focusTab = false) => {
    const next = ((k % n) + n) % n;
    stopPlay();
    setDirection(k > index ? 1 : -1);
    setIndex(next);
    setReview(last);
    if (focusTab) tabRefs.current[next]?.focus();
  };
  const pickReview = (r: number) => {
    stopPlay();
    setReview(r);
  };
  function playReviews() {
    stopPlay();
    setReview(0);
    for (let r = 1; r <= last; r++) timers.current.push(setTimeout(() => setReview(r), r * PLAY_STEP_MS));
  }

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: n - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    show(keys[e.key], true);
  };
  const onPointerDown = (e: PointerEvent) => {
    pointerX.current = e.clientX;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pointerX.current === null) return;
    const dx = e.clientX - pointerX.current;
    pointerX.current = null;
    if (n > 1 && Math.abs(dx) > SWIPE_PX) show(index + (dx < 0 ? 1 : -1));
  };

  if (n === 0) return null;
  const d = dashboards[index];
  const h = d.headline;
  const ringPct = Math.max(0.04, h.values[review] / h.max) * 100;
  const reachedNow = d.milestones.filter((m) => m.statuses[review] === "reached").length;
  const justReached = d.milestones.find((m) => m.statuses[review] === "reached" && (review === 0 || m.statuses[review - 1] !== "reached"));
  const peeks = [1, 2].filter((k) => k < n).map((k) => dashboards[(index + k) % n]);
  const showing = review === 0 ? "Showing the first visit" : `Showing ${reviews[review].toLowerCase()} of ${reviews.length}`;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-w-0" data-testid="progress-dashboard">
        <div className="flex items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Kinds of care"
            className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-0.5 pr-6 [mask-image:linear-gradient(90deg,#000_85%,transparent)] [scrollbar-width:none]"
          >
            {dashboards.map((t, k) => (
              <button
                key={t.specialty}
                ref={(el) => {
                  tabRefs.current[k] = el;
                }}
                type="button"
                role="tab"
                id={`dash-tab-${t.specialty}`}
                aria-controls="dash-panel"
                aria-selected={k === index}
                tabIndex={k === index ? 0 : -1}
                onClick={() => show(k)}
                onKeyDown={onTabKey}
                style={accentVars(t.accent)}
                className={`inline-flex min-h-11 flex-none items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold ${
                  k === index ? "border-white bg-white text-slate-900" : "border-white/20 bg-white/5 text-slate-200 hover:bg-white/10"
                }`}
              >
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[var(--ac)] shadow-[0_0_0_3px_var(--mid)]" />
                {t.careLabel}
              </button>
            ))}
          </div>
          {n > 1 && (
            <div className="hidden flex-none gap-2 sm:flex">
              <button type="button" aria-label="Previous kind of care" onClick={() => show(index - 1)} className="grid h-11 w-11 place-items-center rounded-full border border-white/25 text-white hover:bg-white/10">
                <i className="fa-solid fa-arrow-left text-sm" aria-hidden="true" />
              </button>
              <button type="button" aria-label="Next kind of care" onClick={() => show(index + 1)} className="grid h-11 w-11 place-items-center rounded-full border border-white/25 text-white hover:bg-white/10">
                <i className="fa-solid fa-arrow-right text-sm" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="relative mt-4 pr-3.5 sm:pr-8 lg:pr-12">
          {peeks.map((p, k) => (
            <div
              key={p.specialty}
              aria-hidden="true"
              onClick={() => show(index + k + 1)}
              style={accentVars(p.accent)}
              className={`absolute right-0 cursor-pointer rounded-[28px] bg-gradient-to-br from-[var(--soft)] to-[var(--tint)] text-[var(--ac)] ${
                k === 0 ? "inset-y-5 w-3/5 sm:w-1/2" : "-right-2 inset-y-10 hidden w-1/2 opacity-55 sm:block"
              }`}
            >
              {k === 0 && (
                <span className="absolute right-4 top-5 text-xs font-bold uppercase tracking-[0.12em] [writing-mode:vertical-rl]">{p.careLabel}</span>
              )}
            </div>
          ))}

          <motion.article
            key={d.specialty}
            id="dash-panel"
            role="tabpanel"
            aria-labelledby={`dash-tab-${d.specialty}`}
            initial={{ opacity: 0, x: direction * 40 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              pointerX.current = null;
            }}
            style={accentVars(d.accent)}
            className="relative touch-pan-y select-none rounded-[26px] bg-white p-4 text-slate-900 shadow-[0_30px_80px_rgba(0,0,0,0.45)] sm:p-6"
          >
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-[var(--tint)] font-display text-lg font-extrabold text-[var(--ac)]">
                {d.name.charAt(0)}
              </span>
              <span className="flex min-w-0 flex-col">
                <strong className="font-display text-[17px] leading-tight">
                  {d.name}&rsquo;s dashboard
                  <sup aria-hidden="true" className="ml-0.5 text-[0.6em] font-bold text-slate-500">
                    *
                  </sup>
                </strong>
                <small className="mt-0.5 text-[13px] text-slate-600">{d.line}</small>
              </span>
            </div>

            <div className="mt-3.5 flex flex-nowrap items-center gap-2 rounded-2xl bg-slate-100 p-1.5 sm:gap-3">
              <button
                type="button"
                onClick={playReviews}
                className="inline-flex min-h-9 pointer-coarse:min-h-11 flex-none items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-[13px] font-bold text-white hover:bg-slate-700"
              >
                <i className="fa-solid fa-play text-[10px]" aria-hidden="true" />
                Play<span className="sr-only sm:not-sr-only"> the reviews</span>
              </button>
              <span aria-live="polite" className="sr-only text-[13px] font-semibold text-slate-700 sm:not-sr-only sm:inline">
                {showing}
              </span>
              <div role="group" aria-label="Show the dashboard at" className="ml-auto flex gap-1">
                {reviews.map((label, r) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={r === review}
                    aria-label={label}
                    onClick={() => pickReview(r)}
                    className={`min-h-9 pointer-coarse:min-h-11 min-w-10 pointer-coarse:min-w-11 rounded-[11px] px-2.5 text-[13px] font-bold ${
                      r === review ? "bg-white text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.18)]" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {r === 0 ? "First" : r + 1}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-6 sm:gap-3">
              <section aria-label="Headline" className="flex items-center gap-4 rounded-[18px] border border-slate-200 p-3.5 sm:col-span-3">
                <div
                  className="grid h-[88px] w-[88px] flex-none place-items-center rounded-full motion-safe:transition-[background] motion-safe:duration-500 sm:h-[104px] sm:w-[104px]"
                  style={{ background: `conic-gradient(var(--ac) 0 ${ringPct}%, var(--tint) ${ringPct}% 100%)` }}
                >
                  <div className="grid h-[68px] w-[68px] place-items-center rounded-full bg-white text-center sm:h-20 sm:w-20">
                    <span>
                      <b className="block font-display text-[26px] font-extrabold leading-none tracking-tight">{h.printed[review]}</b>
                      <small className="mt-0.5 block text-[11px] font-semibold text-slate-600">{h.of}</small>
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">Headline</p>
                  <p className="mt-1.5 text-[15px] font-bold leading-snug">{h.metric}</p>
                  <p className="mt-2 inline-flex rounded-full border border-[var(--tint)] bg-[var(--soft)] px-2.5 py-1 text-[13px] font-bold text-[var(--ac)]">
                    {review > 0 && h.values[review] !== h.values[0] && (
                      <i className={`fa-solid ${h.lowerIsBetter ? "fa-arrow-down" : "fa-arrow-up"} mr-1.5 mt-0.5 text-[11px]`} aria-hidden="true" />
                    )}
                    {h.changes[review]}
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-snug text-slate-600">{h.hint}</p>
                </div>
              </section>

              <section aria-label={`${h.metric} at each review`} className="rounded-[18px] border border-slate-200 p-3.5 sm:col-span-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">At each review</p>
                <div className="mt-3 grid h-24 grid-cols-4 items-end gap-2.5 border-b border-slate-300 px-1 sm:h-[120px]">
                  {h.values.map((v, r) => {
                    const future = r > review;
                    return (
                      <button
                        key={reviews[r]}
                        type="button"
                        onClick={() => pickReview(r)}
                        aria-label={future ? `${reviews[r]}: not yet` : `${reviews[r]}: ${h.printed[r]} ${h.of}`}
                        className="flex h-full flex-col items-center justify-end gap-1"
                      >
                        <em className="text-xs font-bold not-italic text-slate-700" aria-hidden="true">
                          {future ? "·" : h.printed[r]}
                        </em>
                        <i
                          aria-hidden="true"
                          className={`block w-full max-w-[46px] rounded-t-[9px] rounded-b-[3px] motion-safe:transition-[height,background-color] motion-safe:duration-500 ${
                            future ? "bg-slate-200" : r === review ? "bg-[var(--ac)]" : "bg-[var(--mid)]"
                          }`}
                          style={{ height: `${future ? 4 : Math.max(6, (v / h.max) * 100)}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div aria-hidden="true" className="grid grid-cols-4 gap-2.5 px-1 pt-1.5 text-center text-[11.5px] font-semibold text-slate-600">
                  {reviews.map((label, r) => (
                    <span key={label}>{r === 0 ? "First" : label}</span>
                  ))}
                </div>
              </section>

              <div className="grid grid-cols-2 gap-2.5 sm:col-span-6 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] sm:gap-3">
                {d.measures.map((m, k) => (
                  <section
                    key={m.name}
                    aria-label={m.name}
                    className={`min-w-0 rounded-[18px] border border-slate-200 p-3.5 ${k === 2 ? "col-span-2 sm:col-span-1" : ""}`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">{m.name}</p>
                    <p className="mt-2 font-display text-2xl font-extrabold leading-none tracking-tight">
                      {m.values[review]}
                      {INLINE_UNITS.has(m.unit) ? m.unit : m.unit && <small className="ml-0.5 text-[13px] font-semibold tracking-normal text-slate-600">{m.unit}</small>}
                    </p>
                    <p className="mt-1.5 text-[12.5px] text-slate-700">{m.firstText[review]}</p>
                    <div aria-hidden="true" className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-200">
                      <i className="block h-full rounded-full bg-[var(--ac)] motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${m.fills[review] * 100}%` }} />
                    </div>
                    <p className="mt-1.5 text-[11.5px] text-slate-600">{m.note}</p>
                  </section>
                ))}
              </div>

              <section aria-label="Goal and milestones" className="rounded-[18px] border border-slate-200 p-3.5 sm:col-span-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">Goal, in {d.goalWhose} words</p>
                <p className="mt-2 font-display text-base font-bold leading-snug">&ldquo;{d.goal}&rdquo;</p>
                <p className="mt-1 text-[13px] text-slate-700">
                  {reachedNow} of {d.milestones.length} milestones reached
                </p>
                {justReached && (
                  <motion.p
                    key={`${d.specialty}-${review}`}
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="mt-2.5 flex items-center gap-2.5 rounded-2xl border border-[var(--tint)] bg-[var(--soft)] px-3 py-2.5 text-[13px] leading-snug"
                  >
                    <span aria-hidden="true" className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full bg-amber-500 text-white">
                      <i className="fa-solid fa-star text-sm" />
                    </span>
                    <span>
                      <b className="block text-[11px] uppercase tracking-[0.1em]">Milestone reached at this review</b>
                      {justReached.title}
                    </span>
                  </motion.p>
                )}
                <div aria-hidden="true" className="mt-2.5 flex gap-1">
                  {d.milestones.map((m) => (
                    <i
                      key={m.title}
                      className={`h-2 flex-1 rounded-full motion-safe:transition-colors ${
                        m.statuses[review] === "reached" ? "bg-[var(--ac)]" : m.statuses[review] === "working" ? "bg-amber-500" : "bg-slate-200"
                      }`}
                    />
                  ))}
                </div>
                <ol className="mt-3 flex flex-col gap-1.5">
                  {d.milestones.map((m, k) => {
                    const s = m.statuses[review];
                    return (
                      <li key={m.title} className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-semibold ${STATUS_ROW[s]}`}>
                        <span aria-hidden="true" className={`grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-extrabold ${STATUS_DOT[s]}`}>
                          {s === "reached" ? <i className="fa-solid fa-check text-[10px]" /> : s === "working" ? "•" : k + 1}
                        </span>
                        <span className="min-w-0 flex-1">{m.title}</span>
                        <span className={`flex-none rounded-full px-2 py-0.5 text-[11.5px] font-bold ${STATUS_CHIP[s]}`}>{STATUS_TEXT[s]}</span>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <section aria-label="After the session" className="rounded-[18px] border border-slate-200 bg-slate-50 p-3.5 sm:col-span-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">After the session</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-800">{d.summaries[review]}</p>
                <p className="mt-2.5 flex items-center gap-2 text-[12.5px] text-slate-700">
                  <span aria-hidden="true" className="grid h-7 w-7 flex-none place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
                    PT
                  </span>
                  Summary and exercise plan from your physiotherapist
                </p>
                <p className="mt-3.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-600">Exercise plan</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {d.plan.map((x) => (
                    <li key={x} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
                      {x}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[12.5px] text-slate-700">
              <span>{reviews[review]} · fresh scores after every session</span>
              <span>
                <b className="text-slate-900">The whole chart</b>, as a PDF you keep
              </span>
            </div>
            <p className="mt-2 text-right text-[11.5px] leading-snug text-slate-600">
              <span aria-hidden="true">* </span>
              {SAMPLE_NOTE}
            </p>
          </motion.article>
        </div>

        {n > 1 && (
          <>
            <div className="mt-4 flex items-center justify-center gap-1" aria-hidden="true">
              {dashboards.map((t, k) => (
                <span
                  key={t.specialty}
                  onClick={() => show(k)}
                  className={`h-2.5 cursor-pointer rounded-full motion-safe:transition-[width] ${k === index ? "w-7 bg-teal-300" : "w-2.5 bg-white/30"}`}
                />
              ))}
            </div>
            <p className="mt-2 text-center text-[12.5px] text-slate-400">
              {index + 1} of {n} · swipe the card, or tap the one behind it
            </p>
          </>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] border border-white/10 bg-white/5 p-3.5">
          <span aria-hidden="true" className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-teal-400/15 text-teal-300">
            <i className="fa-solid fa-lock-open" />
          </span>
          <p className="min-w-[200px] flex-1 text-sm leading-snug text-slate-300">
            <b className="block text-[15px] text-white">Your own dashboard opens with your first booking.</b>
            Your physiotherapist fills it in from session one.
          </p>
          <Link
            href="/book"
            className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full bg-teal-400 px-5 text-[15px] font-bold text-teal-950 hover:bg-teal-300"
          >
            Book a video session
            <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
          </Link>
          <Link href="/how-it-works#health-profile" className="whitespace-nowrap text-sm font-semibold text-teal-200 underline underline-offset-4 hover:text-white">
            See every health profile
          </Link>
        </div>
      </div>
    </MotionConfig>
  );
}
