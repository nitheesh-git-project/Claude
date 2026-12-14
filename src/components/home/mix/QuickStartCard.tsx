"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import Price from "@/components/pricing/Price";
import Link from "@/components/system/ProgressLink";
import { WhatsAppGlyph } from "@/components/visuals/BrandGlyphs";
import { quickStartHref } from "@/lib/homeMix";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";
import type { PickerCondition } from "@/components/home/mix/ConditionPicker";

type Mode = "video" | "home";

/** What the pincode check came back with. `unchecked` is "we could not ask"
 *  (503, 429, offline): never a no, so the visitor may carry on and the
 *  wizard asks again. */
type AreaCheck =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "ok"; pincode: string; place: string }
  | { state: "no"; pincode: string }
  | { state: "invalid"; message: string }
  | { state: "paused" }
  | { state: "unchecked" };

const EASE = [0.16, 1, 0.3, 1] as const;

const stepLabel = "text-xs font-bold uppercase tracking-[0.06em] text-slate-700";

/**
 * "Book your first session": the quick-start card beside the picked
 * condition on the new home page, drawn after the canvas's booking card.
 *
 * Numbered steps: how to be seen (video, or a home visit while one can be
 * booked), the condition (chips kept in step with the tiles above), then
 * the third step, which differs by mode. A video session's time is picked in
 * the real booking wizard, so no example times are shown here. A home visit
 * asks for the pincode and checks it against the real service areas
 * (`/api/home-visit/check-area`), the same check the wizard's first step
 * runs, and a pincode that passes is handed to the wizard so it is not typed
 * twice. Nothing is priced or booked here that the wizard does not price
 * again.
 */
export default function QuickStartCard({
  conditions,
  index,
  onPick,
  homeVisitBookable,
  homeVisitPlace,
  whatsappHref,
}: {
  conditions: PickerCondition[];
  index: number;
  onPick: (next: number) => void;
  homeVisitBookable: boolean;
  /** "Puttur" or "Puttur and Mangaluru": the cities with an active area. */
  homeVisitPlace: string | null;
  /** The clinic's real WhatsApp link, or null (then no link is drawn). */
  whatsappHref: string | null;
}) {
  const [mode, setMode] = useState<Mode>("video");
  const [pincode, setPincode] = useState("");
  const [check, setCheck] = useState<AreaCheck>({ state: "idle" });
  const checking = useRef(false);
  const chips = useRef<(HTMLButtonElement | null)[]>([]);
  const router = useRouter();
  const reduce = useHydrationSafeReducedMotion();
  const pinId = useId();
  const pinNoteId = useId();
  const picked = conditions[index] ?? conditions[0];
  const activeMode: Mode = homeVisitBookable ? mode : "video";
  const step = (n: number) => (homeVisitBookable ? n : n - 1);

  const checkedPin = check.state === "ok" ? check.pincode : null;
  const href = quickStartHref(activeMode, picked?.linkKey ?? null, checkedPin);

  function onChipKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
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
    const n = (keys[e.key] + conditions.length) % conditions.length;
    onPick(n);
    chips.current[n]?.focus();
  }

  /** Runs the real area check. Returns the pincode when it is served. */
  async function runCheck(): Promise<string | null> {
    if (checking.current) return null;
    const normalized = pincode.replace(/[\s\-‐-―]/g, "");
    if (!/^[1-9]\d{5}$/.test(normalized)) {
      setCheck({ state: "invalid", message: "Enter your 6-digit pincode." });
      return null;
    }
    checking.current = true;
    setCheck({ state: "checking" });
    try {
      const res = await fetch(`/api/home-visit/check-area?pincode=${normalized}`);
      if (res.status === 400) {
        setCheck({ state: "invalid", message: "Enter your 6-digit pincode." });
        return null;
      }
      if (res.status === 403) {
        setCheck({ state: "paused" });
        return null;
      }
      if (!res.ok) {
        setCheck({ state: "unchecked" });
        return null;
      }
      const data = (await res.json()) as {
        serviceable?: boolean;
        area?: { city?: string | null; areaName?: string | null };
      };
      if (data.serviceable) {
        const place = [data.area?.areaName, data.area?.city].filter(Boolean).join(", ");
        setCheck({ state: "ok", pincode: normalized, place });
        return normalized;
      }
      setCheck({ state: "no", pincode: normalized });
      return null;
    } catch {
      setCheck({ state: "unchecked" });
      return null;
    } finally {
      checking.current = false;
    }
  }

  async function onCheck(e: FormEvent) {
    e.preventDefault();
    await runCheck();
  }

  async function checkAndContinue() {
    const served = await runCheck();
    if (served) router.push(quickStartHref("home", picked?.linkKey ?? null, served));
  }

  // The home-visit button: a check first, unless it has passed (go) or could
  // not be run (go anyway: the wizard checks again before anything is asked).
  const homeCanGo = check.state === "ok" || check.state === "unchecked";

  const ctaClass =
    "group flex h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-teal-700 px-5 text-base font-bold text-white shadow-lg shadow-teal-900/15 transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 aria-disabled:opacity-70";
  const arrow = (
    <i aria-hidden="true" className="fa-solid fa-arrow-right text-sm transition-transform group-hover:translate-x-1" />
  );

  if (!picked) return null;

  return (
    <div
      id="quick-start"
      className="mx-auto flex w-full min-w-0 flex-[0_1_28rem] flex-col gap-4 rounded-[22px] border border-slate-200 bg-white p-4 shadow-2xl shadow-slate-900/15 sm:p-[22px]"
      data-testid="mix-quick-start"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900">Book your first session</h2>
        <span className="text-xs text-slate-600">About 2 minutes</span>
      </div>

      {homeVisitBookable && (
        <div className="flex flex-col gap-2">
          <span id={`${pinId}-mode`} className={stepLabel}>
            1 · How do you want to be seen?
          </span>
          <div role="radiogroup" aria-labelledby={`${pinId}-mode`} className="grid grid-cols-2 gap-2">
            {(["video", "home"] as const).map((m) => {
              const on = activeMode === m;
              return (
                <motion.button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setMode(m)}
                  whileTap={reduce ? undefined : { scale: 0.97 }}
                  className={`relative flex min-h-14 items-center gap-2 overflow-hidden rounded-[14px] border px-2.5 py-2.5 sm:gap-2.5 sm:px-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
                    on ? "border-teal-700 text-white" : "border-slate-300 bg-white text-slate-900 hover:border-teal-400"
                  }`}
                  data-testid={`mix-mode-${m}`}
                >
                  {on && (
                    <motion.span
                      layoutId={reduce ? undefined : "mix-mode-fill"}
                      aria-hidden="true"
                      className="absolute inset-0 bg-teal-700"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  <i
                    aria-hidden="true"
                    className={`relative fa-solid ${m === "video" ? "fa-video" : "fa-house"} text-base`}
                  />
                  <span className="relative flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-bold leading-tight">{m === "video" ? "Video session" : "Home visit"}</span>
                    <span className={`text-xs leading-tight ${on ? "text-teal-50" : "text-slate-600"}`}>
                      {m === "video" ? "From anywhere" : (homeVisitPlace ?? "In your area")}
                    </span>
                  </span>
                </motion.button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span id={`${pinId}-cond`} className={stepLabel}>
          {step(2)} · What do you need help with?
        </span>
        <div role="radiogroup" aria-labelledby={`${pinId}-cond`} className="flex flex-wrap gap-1.5" data-testid="mix-chips">
          {conditions.map((c, i) => {
            const on = i === index;
            return (
              <button
                key={c.id}
                ref={(el) => {
                  chips.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => onPick(i)}
                onKeyDown={(e) => onChipKey(e, i)}
                className={`min-h-9 rounded-full border px-3 py-1.5 text-[13px] font-semibold outline-none transition-[background-color,border-color,color,transform] duration-200 focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-1 active:scale-95 ${
                  on
                    ? "border-teal-700 bg-teal-100 text-teal-900"
                    : "border-slate-300 bg-white text-slate-700 hover:border-teal-400 hover:text-slate-900"
                }`}
              >
                {on && <i aria-hidden="true" className="fa-solid fa-check mr-1.5 text-[11px]" />}
                {c.title}
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {activeMode === "video" ? (
          <motion.div
            key="video"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 1 } : { opacity: 0, y: -6 }}
            transition={{ duration: reduce ? 0 : 0.22, ease: EASE }}
            className="flex flex-col gap-2"
          >
            <span className={stepLabel}>
              {step(3)} · Pick a time{" "}
              <span className="font-medium normal-case tracking-normal">(in your timezone)</span>
            </span>
            <p className="flex items-start gap-3 rounded-xl border border-dashed border-slate-300 px-3.5 py-3 text-sm leading-snug text-slate-700">
              <i aria-hidden="true" className="fa-solid fa-calendar-check mt-0.5 text-base text-teal-700" />
              <span>Free times open on the next screen, shown in your own timezone.</span>
            </p>
          </motion.div>
        ) : (
          <motion.form
            key="home"
            noValidate
            onSubmit={onCheck}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 1 } : { opacity: 0, y: -6 }}
            transition={{ duration: reduce ? 0 : 0.22, ease: EASE }}
            className="flex flex-col gap-2"
          >
            <label htmlFor={pinId} className={stepLabel}>
              {step(3)} · Do we reach you?
            </label>
            <div className="flex gap-2">
              <input
                id={pinId}
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={7}
                placeholder="Your pincode"
                value={pincode}
                onChange={(e) => {
                  setPincode(e.target.value);
                  if (check.state !== "idle" && check.state !== "checking") setCheck({ state: "idle" });
                }}
                aria-describedby={pinNoteId}
                aria-invalid={check.state === "invalid" || undefined}
                className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-[15px] text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                data-testid="mix-pincode"
              />
              <button
                type="submit"
                disabled={check.state === "checking"}
                className="h-11 rounded-xl border border-teal-700 bg-teal-50 px-4 text-sm font-bold text-teal-800 outline-none transition hover:bg-teal-100 focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-70"
                data-testid="mix-pincode-check"
              >
                {check.state === "checking" ? "Checking…" : "Check"}
              </button>
            </div>
            <div id={pinNoteId} aria-live="polite" className="min-h-[2.25rem] text-xs leading-snug">
              <AreaNote check={check} onVideo={() => setMode("video")} />
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="flex items-center justify-between gap-3 rounded-[14px] bg-slate-50 px-3.5 py-3">
        <span className="whitespace-nowrap text-[13px] text-slate-700">
          {picked.lengthLabel ? `${picked.lengthLabel} · one-to-one` : "One-to-one"}
        </span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={activeMode === "video" ? `p-${picked.pricePaise}` : "home"}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 1 } : { opacity: 0, y: -6 }}
            transition={{ duration: reduce ? 0 : 0.18, ease: EASE }}
            className={
              activeMode === "video"
                ? "font-display text-lg font-extrabold text-slate-900"
                : "text-right text-[13px] font-semibold text-slate-700"
            }
          >
            {activeMode === "video" ? <Price paise={picked.pricePaise} /> : "Shown before you pay"}
          </motion.span>
        </AnimatePresence>
      </div>

      <motion.div
        whileHover={reduce ? undefined : { y: -2 }}
        whileTap={reduce ? undefined : { scale: 0.98 }}
        transition={{ type: "spring", stiffness: 400, damping: 22 }}
      >
        {activeMode === "video" ? (
          <Link href={href} className={ctaClass} data-testid="mix-continue">
            <span className="whitespace-nowrap">
              Continue to pay <Price paise={picked.pricePaise} />
            </span>
            {arrow}
          </Link>
        ) : homeCanGo ? (
          <Link href={href} className={ctaClass} data-testid="mix-continue">
            {check.state === "ok" ? "Continue to book" : "Continue anyway"}
            {arrow}
          </Link>
        ) : (
          <button
            type="button"
            onClick={checkAndContinue}
            aria-disabled={check.state === "checking" || undefined}
            className={ctaClass}
            data-testid="mix-continue"
          >
            {check.state === "checking" ? "Checking…" : "Check and continue"}
            {arrow}
          </button>
        )}
      </motion.div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-teal-800 underline-offset-4 hover:underline"
          >
            <WhatsAppGlyph />
            Not sure? WhatsApp us
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <span />
        )}
        <span className="text-xs text-slate-600">
          {activeMode === "home" ? "Pay online or in cash" : "UPI · Razorpay · no app needed"}
        </span>
      </div>
    </div>
  );
}

function AreaNote({ check, onVideo }: { check: AreaCheck; onVideo: () => void }) {
  switch (check.state) {
    case "ok":
      return (
        <p className="flex items-start gap-1.5 font-semibold text-emerald-800" data-testid="mix-area-ok">
          <i aria-hidden="true" className="fa-solid fa-circle-check mt-0.5" />
          Yes, we visit {check.place || check.pincode}. Pick a time next.
        </p>
      );
    case "no":
      return (
        <p className="text-slate-700" data-testid="mix-area-no">
          We don&apos;t visit {check.pincode} yet.{" "}
          <button type="button" onClick={onVideo} className="min-h-6 font-semibold text-teal-800 underline underline-offset-2">
            Book a video session instead
          </button>
        </p>
      );
    case "invalid":
      return <p className="font-semibold text-red-700">{check.message}</p>;
    case "paused":
      return (
        <p className="text-slate-700">
          Home visits are paused right now.{" "}
          <button type="button" onClick={onVideo} className="min-h-6 font-semibold text-teal-800 underline underline-offset-2">
            Book a video session
          </button>
        </p>
      );
    case "unchecked":
      return (
        <p className="text-amber-800">
          We couldn&apos;t check just now. You can carry on: your area is checked again before you pay.
        </p>
      );
    default:
      return (
        <p className="text-slate-600">We confirm your area before you give an address or pay.</p>
      );
  }
}
