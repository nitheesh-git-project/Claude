"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "motion/react";
import type { HomeFigure } from "@/lib/homeMix";

/**
 * The slim dark band under the hero: real figures only (homeFigures in
 * src/lib/homeMix.ts decides which exist; the band is not drawn without any).
 *
 * Numbers count up once, the first time the band scrolls into view. Like
 * Reveal, that is an enhancement over a finished page: the server HTML and
 * the first client render print the real value, and only a band still below
 * the fold after mount is rewound to zero to count -- never one already on
 * screen, never for a visitor who asked for reduced motion.
 */
export default function NumbersBand({ figures }: { figures: HomeFigure[] }) {
  if (figures.length === 0) return null;
  return (
    <section aria-label="MoveRestore in numbers" className="bg-teal-950 px-4 py-4 sm:px-6 lg:px-8" data-testid="mix-numbers">
      <ul className="mx-auto flex max-w-7xl flex-wrap gap-2.5 2xl:max-w-[1440px]">
        {figures.map((f) => (
          <li
            key={f.key}
            className="flex min-w-0 flex-[1_1_13rem] items-baseline gap-2.5 rounded-xl border border-teal-800 px-4 py-3"
          >
            <span className="font-display flex-none text-2xl font-extrabold leading-none text-teal-300">
              {typeof f.value === "number" ? (
                <CountUp value={f.value} decimals={f.decimals ?? 0} prefix={f.prefix ?? ""} />
              ) : (
                f.value
              )}
            </span>
            <span className="text-[13px] leading-snug text-teal-50">{f.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CountUp({ value, decimals, prefix }: { value: number; decimals: number; prefix: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const [shown, setShown] = useState(value);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight - 40) return;
    setArmed(true);
    setShown(0);
  }, []);

  useEffect(() => {
    if (!armed || !inView) return;
    const start = performance.now();
    const duration = 1100;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(value * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [armed, inView, value]);

  return (
    <span ref={ref}>
      {/* The final figure for assistive tech; the counting digits are hidden
          from it so a screen reader never reads a number mid-count. */}
      <span className="sr-only">
        {prefix}
        {value.toFixed(decimals)}
      </span>
      <span aria-hidden="true" className="tabular-nums">
        {prefix}
        {shown.toFixed(decimals)}
      </span>
    </span>
  );
}
