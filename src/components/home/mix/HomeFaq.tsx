"use client";

import { useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/components/system/ProgressLink";
import { useHydrationSafeReducedMotion } from "@/lib/useHydrationSafeReducedMotion";
import type { PublicFaq } from "@/lib/publicFaqsServer";

/**
 * "Before you book": the first few answers from /faq (readPublicFaqs, so the
 * two never disagree), one open at a time, and a link to the rest. The
 * first answer is open in the server HTML, and AnimatePresence starts with
 * `initial={false}`, so the first paint never animates.
 */
export default function HomeFaq({ faqs }: { faqs: PublicFaq[] }) {
  const [open, setOpen] = useState<string | null>(faqs[0]?.id ?? null);
  const reduce = useHydrationSafeReducedMotion();
  const base = useId();
  if (faqs.length === 0) return null;

  return (
    <section id="faq" aria-labelledby="mix-faq-title" className="bg-white px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="mix-faq-title" className="font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Before you book
          </h2>
          <Link
            href="/faq"
            className="group inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-teal-800 underline-offset-4 hover:underline"
          >
            All questions
            <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
        <ul className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
          {faqs.map((f, i) => {
            const isOpen = open === f.id;
            const panelId = `${base}-a${i}`;
            const buttonId = `${base}-q${i}`;
            return (
              <li key={f.id}>
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? null : f.id)}
                    className="flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-base font-semibold text-slate-900 outline-none transition-colors hover:text-teal-800 focus-visible:ring-2 focus-visible:ring-teal-500 sm:text-lg"
                  >
                    {f.question}
                    <motion.span
                      aria-hidden="true"
                      initial={false}
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={{ duration: reduce ? 0 : 0.2 }}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-teal-50 text-teal-800"
                    >
                      <i className="fa-solid fa-plus text-xs" />
                    </motion.span>
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={panelId}
                      role="region"
                      aria-labelledby={buttonId}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: reduce ? 0 : 0.25, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="pb-5 pr-12 leading-relaxed text-slate-600">{f.answer}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
