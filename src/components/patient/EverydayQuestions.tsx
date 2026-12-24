"use client";

import { useEffect, useRef, useState } from "react";
import { createLatestWins, type LatestWins } from "@/lib/latestWins";
import { answeredCount, prepAnswersComplete, prepQuestions, type PrepAnswers } from "@/lib/prepQuestions";

/**
 * The everyday questions on the get-ready card: one at a time, one tap each,
 * saved as they go, so the call starts with the answers. Any can be skipped,
 * and none is needed: the physiotherapist goes over them on the call either
 * way. No score is shown, because nothing is scored until then.
 */
export default function EverydayQuestions({ appointmentId, measureKey, saved }: { appointmentId: string; measureKey: string; saved: PrepAnswers | null }) {
  const questions = prepQuestions(measureKey)!;
  const total = questions.items.length;
  const [answers, setAnswers] = useState<PrepAnswers>(() => saved ?? Array<number | null>(total).fill(null));
  const [at, setAt] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const senderRef = useRef<LatestWins<PrepAnswers> | null>(null);

  useEffect(() => {
    const sender = createLatestWins<PrepAnswers>(async (next) => {
      try {
        const res = await fetch("/api/patient/session-ready/answers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appointmentId, measureKey, answers: next }),
          keepalive: true, // The last answer still goes if they leave the page on it.
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setFailed(res.ok ? null : body.error ?? "Your last answer didn't save. Please try again.");
      } catch {
        setFailed("Your last answer didn't save: no connection. Please try again.");
      }
    }, 600);
    senderRef.current = sender;
    const leave = () => sender.flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      sender.flush();
      senderRef.current = null;
    };
  }, [appointmentId, measureKey]);

  // The next question takes the focus, so a screen reader reads it and the
  // keyboard carries on from there.
  useEffect(() => {
    if (at !== null) headingRef.current?.focus({ preventScroll: true });
  }, [at]);
  // Opened from the foot of a long card: bring the whole question on screen.
  const asking = at !== null;
  useEffect(() => {
    if (asking) panelRef.current?.scrollIntoView({ block: "start" });
  }, [asking]);

  const done = answeredCount(answers);
  const complete = prepAnswersComplete(questions, answers);

  function open() {
    const next = answers.findIndex((a) => a === null);
    setAt(complete || next < 0 ? 0 : next);
  }

  function answer(value: number | null) {
    if (at === null) return;
    const next = answers.map((a, i) => (i === at ? value : a));
    setAnswers(next);
    senderRef.current?.push(next);
    if (at === total - 1) {
      senderRef.current?.flush();
      setAt(null);
    } else setAt(at + 1);
  }

  const retry = failed && (
    <p role="alert" className="mt-2 text-sm font-semibold text-red-800">
      {failed}{" "}
      <button
        type="button"
        onClick={() => {
          senderRef.current?.push(answers);
          senderRef.current?.flush();
        }}
        className="min-h-[44px] px-1 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
      >
        Save again
      </button>
    </p>
  );

  if (at === null) {
    return (
      <div data-testid="everyday-questions" data-answered={done} className="mt-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
        <p className="text-[15px] font-bold text-slate-900">
          {complete ? (
            <>
              <i aria-hidden="true" className="fa-solid fa-circle-check mr-1.5 text-emerald-700" />
              Your everyday answers are in
            </>
          ) : (
            `${total} quick questions about everyday tasks`
          )}
        </p>
        <p className="mt-0.5 text-sm text-slate-700">
          {complete
            ? "Your physiotherapist will go over them with you on the call."
            : done > 0
              ? `You have answered ${done}. They are saved.`
              : "One tap each, about 3 minutes. It leaves more of your session for you."}
        </p>
        <button
          type="button"
          data-testid="everyday-open"
          onClick={open}
          className={`mt-2 inline-flex min-h-[48px] items-center rounded-xl px-5 text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${
            complete ? "border border-slate-300 bg-white text-slate-900 hover:border-teal-500" : "bg-teal-700 text-white hover:bg-teal-800"
          }`}
        >
          {complete ? "Change an answer" : done > 0 ? "Carry on" : "Answer now"}
        </button>
        {retry}
      </div>
    );
  }

  return (
    <div ref={panelRef} data-testid="everyday-questions" data-at={at + 1} role="group" aria-labelledby="everyday-question" className="mt-3 scroll-mt-28 rounded-xl border-2 border-teal-600 bg-white p-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-700">
          {at + 1} of {total}
        </p>
        <button
          type="button"
          onClick={() => {
            senderRef.current?.flush();
            setAt(null);
          }}
          className="min-h-[44px] rounded-lg px-2 text-sm font-semibold text-slate-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          Finish later
        </button>
      </div>
      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${((at + 1) / total) * 100}%` }} />
      </div>
      <p className="mt-2 text-[15px] leading-snug text-slate-700">{questions.ask}</p>
      <h3 id="everyday-question" ref={headingRef} tabIndex={-1} className="min-h-[3.25rem] font-display text-xl font-bold leading-snug text-slate-900 outline-none">
        {questions.items[at]}
      </h3>
      <div className="mt-2 flex flex-col gap-2">
        {questions.options.map((o) => (
          <button
            key={o.value}
            type="button"
            data-testid={`everyday-answer-${o.value}`}
            aria-pressed={answers[at] === o.value}
            onClick={() => answer(o.value)}
            className={`min-h-[48px] rounded-xl border px-4 py-1.5 text-left text-base leading-tight font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 ${
              answers[at] === o.value ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-300 bg-white text-slate-900 hover:border-teal-500"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between">
        <button
          type="button"
          onClick={() => setAt(at - 1)}
          disabled={at === 0}
          className="min-h-[44px] rounded-lg px-2 text-[15px] font-semibold text-slate-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:invisible"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="everyday-skip"
          onClick={() => answer(null)}
          className="min-h-[44px] rounded-lg px-2 text-[15px] font-semibold text-slate-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          Not sure, skip
        </button>
      </div>
      {retry}
    </div>
  );
}
