"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { groupFaqsByTopic } from "@/lib/faqTopics";

type Faq = { id: string | number; question: string; answer: string; topic?: string | null };

/**
 * /faq's questions, searchable, under topic headings (faqTopics.ts): a
 * "Jump to" row of the headings that have questions, then each heading with
 * its own list. A search keeps the headings and shows only what matched
 * under them, so a hit still says what it is about.
 */
export default function FaqAccordion({ faqs }: { faqs: Faq[] }) {
  const [openId, setOpenId] = useState<Faq["id"] | null>(faqs[0]?.id ?? null);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q)
    );
  }, [faqs, query]);
  const groups = useMemo(() => groupFaqsByTopic(filtered), [filtered]);

  return (
    <div>
      <div className="relative mb-6">
        <i className="fa-solid fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-slate-500" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search questions…"
          aria-label="Search frequently asked questions"
          className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-11 pr-4 text-sm text-slate-800 shadow-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          Nothing matched &ldquo;{query}&rdquo;. Try a different word, or reach
          out and we&apos;ll answer directly.
        </p>
      ) : (
        <>
          {groups.length > 1 && (
            <nav aria-label="FAQ topics" className="mb-8">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Jump to</p>
              <ul className="flex flex-wrap gap-2">
                {groups.map((g) => (
                  <li key={g.topic}>
                    <a
                      href={`#faq-${g.topic}`}
                      data-testid={`faq-jump-${g.topic}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-teal-300 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                    >
                      <i className={`fa-solid ${g.icon} text-xs text-teal-600`} aria-hidden="true" />
                      {g.label}
                      <span className="text-xs font-bold tabular-nums text-slate-500">{g.rows.length}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="space-y-10">
            {groups.map((g) => (
              <section
                key={g.topic}
                id={`faq-${g.topic}`}
                aria-labelledby={`faq-${g.topic}-title`}
                data-testid={`faq-topic-${g.topic}`}
                className="scroll-mt-28"
              >
                <h3
                  id={`faq-${g.topic}-title`}
                  className="mb-4 flex items-center gap-2.5 font-display text-lg font-extrabold text-slate-900"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700" aria-hidden="true">
                    <i className={`fa-solid ${g.icon} text-sm`} />
                  </span>
                  {g.label}
                </h3>
                <div className="space-y-3">
                  {g.rows.map((f, i) => {
                    const isOpen = openId === f.id;
                    return (
                      <motion.div
                        key={f.id}
                        layout
                        // Drawn visible in the server HTML and on the first render
                        // (HY-003: a public page never ships content at opacity:0).
                        // Only a row a search brings in gets the entrance.
                        initial={query ? { opacity: 0, y: 14 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.35, delay: Math.min(i * 0.05, 0.3), ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                      >
                        <button
                          onClick={() => setOpenId(isOpen ? null : f.id)}
                          className="flex w-full cursor-pointer items-center justify-between gap-4 p-5 text-left text-sm font-bold text-slate-900 hover:text-teal-800"
                          aria-expanded={isOpen}
                        >
                          {f.question}
                          <motion.i
                            className="fa-solid fa-chevron-down shrink-0 text-xs text-teal-600"
                            animate={{ rotate: isOpen ? 180 : 0 }}
                            transition={{ duration: 0.25 }}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                              className="overflow-hidden"
                            >
                              <p className="px-5 pb-5 text-sm leading-relaxed text-slate-600">
                                {f.answer}
                              </p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
