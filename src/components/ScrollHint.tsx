"use client";

import { heroCueAtTop } from "@/lib/heroScrollCue";
import { useEffect, useRef, useState } from "react";
import { useRoutePathname } from "@/lib/useRoutePathname";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { isFrontPageRoute } from "@/lib/dashboardShellRoutes";
import { useSectionIds } from "@/components/SectionNavContext";
import { nextSectionId, scrollToSection } from "@/lib/scrollToSection";

/**
 * Floating "there's more below" control for the public marketing pages -- a
 * bottom-right chevron that bobs inside a still button (mostly smooth, with
 * a clear jump and a smaller second hop per cycle) to read as "there is more
 * below," fades in on landing, and at the foot of the page turns round to
 * point up: "Back to top" takes the visitor to the start of the page. It is
 * absent only where the page never had enough content to scroll.
 *
 * Tapping it advances one section at a time, using the same section list the
 * left-hand rail renders (published through SectionNavProvider), so the two
 * controls always agree on what "the next section" is. It was previously a
 * decorative div with no handler, which read as a button and did nothing.
 * Where a page publishes no sections it falls back to one viewport-worth of
 * scroll, so the control is never inert. A tap while the page is still
 * gliding to a section moves on to the one after it, so two quick taps
 * advance two sections (nextSectionId's `after`).
 *
 * Scoped to isFrontPageRoute rather than the inverse of the dashboard/auth
 * checks -- see that function's comment. Sign-in and every account/booking
 * route fall outside it by construction.
 */
export default function ScrollHint() {
  const pathname = useRoutePathname();
  const onFrontPage = isFrontPageRoute(pathname);
  const sectionIds = useSectionIds();
  // The bob is decoration on a control, so it goes entirely under reduced
  // motion -- an endlessly moving target is harder to hit, not just showier.
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);
  // At the foot of the page the same button turns round and goes back up.
  const [atBottom, setAtBottom] = useState(false);
  // The section a glide is still heading for; cleared when the scroll ends.
  const gliding = useRef<string | null>(null);

  useEffect(() => {
    // No listeners to attach off a front page -- render already gates on
    // onFrontPage, so a stale `visible` here never actually shows anything.
    if (!onFrontPage) return;

    function update() {
      const scrollable = document.documentElement.scrollHeight > window.innerHeight + 80;
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48;
      // While a page's own hero cue is showing (at the top, at the widths it
      // is drawn: lg and up, or every width on a clip hero) the corner arrow
      // would be a second arrow saying the same thing. Hidden by CSS, the cue
      // has no box.
      const cue = document.querySelector("[data-hero-scroll-cue]");
      const heroCueShowing = heroCueAtTop(window.scrollY) && cue !== null && cue.getClientRects().length > 0;
      setVisible(scrollable && !heroCueShowing);
      setAtBottom(scrollable && nearBottom);
    }

    update();
    // On a client navigation this runs before the new page has painted its
    // hero, so look again once it has.
    const settle = window.setTimeout(update, 400);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [onFrontPage, pathname]);

  function goToNext() {
    if (atBottom) {
      gliding.current = null;
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
      return;
    }
    const id = nextSectionId(sectionIds, gliding.current);
    if (id) {
      gliding.current = id;
      const done = () => {
        if (gliding.current === id) gliding.current = null;
      };
      // scrollend where the browser has it; the timer covers the rest (and a
      // glide that never starts because the page cannot scroll that far).
      window.addEventListener("scrollend", done, { once: true });
      window.setTimeout(done, 1500);
      scrollToSection(id);
      return;
    }
    gliding.current = null;
    // No section left below (or none published): move a screenful rather
    // than nothing, which keeps the last tap before the fade-out useful.
    window.scrollBy({ top: Math.round(window.innerHeight * 0.9), behavior: "smooth" });
  }

  return (
    <AnimatePresence>
      {onFrontPage && visible && (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 14 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-[calc(1.25rem+var(--app-bottom-inset,0px))] right-5 z-30 [[data-cookie-card]_&]:hidden sm:bottom-[calc(1.75rem+var(--app-bottom-inset,0px))] sm:right-7"
        >
          <motion.button
            type="button"
            onClick={goToNext}
            aria-label={atBottom ? "Back to top" : "Scroll to next section"}
            initial={false}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white/90 text-teal-700 shadow-lg shadow-slate-900/10 backdrop-blur-sm transition-colors hover:border-teal-300 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2"
          >
            {/*
              The bob lives on the chevron, not on the button, so the hit
              target itself never moves. It used to be the button that bobbed,
              which made a control whose whole job is being tapped a target
              that is never twice in the same place -- the same reason the bob
              already stopped on hover, applied to the approach rather than
              only the last moment before the tap. It also made the button
              permanently "unstable" to anything that waits for a settled
              element before clicking, which is how the automated checks
              caught it.
            */}
            {/* A real jump: up, a small second hop, then a rest, so it reads
                as "there is more" without being a constant wobble. At the
                bottom the chevron turns to point up and hops upwards. The
                rotation sits on a wrapper so it never fights the hop. */}
            <motion.span
              aria-hidden="true"
              className="flex"
              initial={false}
              animate={{ rotate: atBottom ? 180 : 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.35, ease: [0.16, 1, 0.3, 1] }}
            >
              <motion.i
                key={atBottom ? "up" : "down"}
                className="fa-solid fa-chevron-down text-base"
                initial={false}
                animate={reduceMotion ? { y: 0 } : { y: [0, 7, 0, 3, 0, 0] }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : {
                        duration: 1.8,
                        repeat: Infinity,
                        ease: ["easeOut", "easeIn", "easeOut", "easeIn", "linear"],
                        times: [0, 0.18, 0.36, 0.48, 0.6, 1],
                      }
                }
              />
            </motion.span>
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
