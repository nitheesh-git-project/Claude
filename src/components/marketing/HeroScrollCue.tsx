"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";
import { heroCueAtTop } from "@/lib/heroScrollCue";

/**
 * "See what's below", at the foot of a public page's opening screen.
 *
 * On a large screen the hero is a complete composition -- photograph, headline,
 * buttons -- and where the page ends there it reads as a finished landing page
 * with nothing underneath (visitors said exactly that of /conditions, /faq and
 * the rest). A phone never has the problem: the hero runs past the fold and the
 * next band shows. So the cue is for lg and up only, where the fold can land
 * beneath the hero.
 *
 * The owner chose this design from five on a canvas: a short line over three
 * chevrons that light up one after another, with no circle or box around
 * them. It replaced a bouncing arrow in a 40 px circle that was taller than
 * the fixed 64 px row it sat in, so the next band was drawn over its bottom,
 * and that stayed on screen until the visitor had scrolled 120 px.
 *
 * Now the row is as tall as its content plus a reserved margin, so nothing
 * can clip it, and it fades out after the first few pixels of scroll
 * (`HERO_CUE_HIDE_AFTER_PX`) -- the same moment the small corner arrow
 * (ScrollHint) takes over. Hidden, it keeps its space, so the page never
 * shifts. It sits in the hero's own flow rather than over the photograph, so
 * it cannot cover the overlay card or the figures at any width.
 *
 * The wave reads at a glance: 24 px chevrons in the brand teal, the resting
 * ones at 0.3 rather than near-invisible, and the lit one dropping a few
 * pixels so the motion itself points down. Hover underlines the words and
 * nudges the stack -- still no circle or box at rest.
 *
 * The cascade is decoration: under reduced motion the chevrons stand still
 * at a steady tint, and the control works the same. That setting is read
 * hydration-safely, so the server's HTML and the first client render agree.
 */
const STEPS = [0, 1, 2] as const;

export default function HeroScrollCue({
  label = "See what's below",
  tone = "dark",
  everywhere = false,
}: {
  label?: string;
  /** "light": white, for a hero whose background is a clip. */
  tone?: "dark" | "light";
  /** Show it at every width, not only from lg: a clip hero fills the first
   *  screen on a phone too, so nothing below it shows. */
  everywhere?: boolean;
}) {
  const light = tone === "light";
  // Not motion's own useReducedMotion: the server cannot know the setting,
  // so it drew the cascade's first frame while a reduced-motion browser drew
  // the resting tint -- a hydration mismatch on every public page
  // (public-hydration HY-001). This answers "no" on the server and while
  // hydrating, then the real answer.
  const reduceMotion = useHydrationSafeReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const [atTop, setAtTop] = useState(true);

  useEffect(() => {
    function update() {
      setAtTop(heroCueAtTop(window.scrollY));
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  function goDown() {
    // The band right after the hero. Each band carries its own scroll margin
    // for the sticky navbar, which scrollIntoView honours.
    const hero = rootRef.current?.closest("[data-page-hero]");
    const next = hero?.nextElementSibling;
    if (next) {
      next.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      return;
    }
    window.scrollBy({ top: Math.round(window.innerHeight * 0.85), behavior: reduceMotion ? "auto" : "smooth" });
  }

  const animate = !reduceMotion && atTop;

  return (
    <div
      ref={rootRef}
      data-hero-scroll-cue=""
      // Sized by its content plus a reserved bottom margin -- never a fixed
      // height smaller than what it draws. Absent below lg altogether.
      className={`relative justify-center pb-7 pt-2 ${everywhere ? "flex" : "hidden lg:flex"}`}
    >
      <button
        type="button"
        onClick={goDown}
        tabIndex={atTop ? 0 : -1}
        aria-hidden={atTop ? undefined : true}
        // No aria-label: the visible words are the accessible name (an
        // aria-label that does not contain them fails WCAG 2.5.3).
        className={`group flex min-h-11 cursor-pointer flex-col items-center gap-1.5 rounded-xl px-4 py-1.5 transition-[opacity,transform] duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 ${
          light ? "focus-visible:ring-white focus-visible:ring-offset-0" : "focus-visible:ring-teal-500 focus-visible:ring-offset-2"
        } ${
          atTop ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-1.5 opacity-0"
        }`}
      >
        <span
          className={`text-sm font-semibold tracking-[0.01em] underline-offset-4 transition-colors group-hover:underline ${
            light ? "text-white [text-shadow:0_1px_12px_rgba(2,6,23,0.5)]" : "text-teal-800 group-hover:text-teal-950"
          }`}
        >
          {label}
        </span>
        <span aria-hidden="true" className="flex flex-col items-center transition-transform duration-300 group-hover:translate-y-0.5">
          {STEPS.map((step) => (
            <motion.svg
              key={step}
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              // Overlapped so the three read as one downward stroke.
              className={`block ${light ? "text-white" : "text-teal-600 group-hover:text-teal-800"} ${step > 0 ? "-mt-3" : ""}`}
              initial={false}
              // A wave running down the stack: each chevron in turn lights up
              // and drops a few pixels, then settles. The resting chevrons
              // stay readable (0.3, not near-invisible), so the arrow is
              // legible in any frame, and the lit one is the full ink.
              animate={animate ? { opacity: [0.3, 1, 0.3, 0.3], y: [-2, 3, 2, -2] } : { opacity: 0.75, y: 0 }}
              transition={
                animate
                  ? {
                      duration: 1.5,
                      repeat: Infinity,
                      ease: "easeInOut",
                      times: [0, 0.3, 0.55, 1],
                      delay: step * 0.16,
                    }
                  : { duration: 0.2 }
              }
            >
              <path d="M6 9l6 6 6-6" />
            </motion.svg>
          ))}
        </span>
      </button>
    </div>
  );
}
