"use client";

import { useEffect } from "react";

/** The id on the closed *Your answers* block. */
export const ANSWERS_ID = "your-answers";

function openAnswers() {
  const block = document.getElementById(ANSWERS_ID);
  if (!block) return;
  if (block instanceof HTMLDetailsElement) block.open = true;
  block.scrollIntoView({ block: "start" });
  block.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
}

/**
 * From the status card to the questions themselves, which sit in a closed
 * block at the foot of My progress: opens it, brings it up and puts the
 * keyboard there. Also answers `#your-answers`, which Home's "Finish your
 * health profile" links to, so that tap does not land on a closed block.
 */
export default function OpenAnswers({ label }: { label: string }) {
  useEffect(() => {
    if (window.location.hash === `#${ANSWERS_ID}`) openAnswers();
  }, []);
  return (
    <button
      type="button"
      data-testid="open-answers"
      onClick={openAnswers}
      className="inline-flex min-h-11 items-center rounded text-[15px] font-semibold text-teal-800 underline underline-offset-2 hover:text-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
    >
      {label}
    </button>
  );
}
