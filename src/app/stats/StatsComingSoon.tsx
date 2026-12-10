"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// What the door opens onto, until the stats page itself is built (the
// "Final 4 Bento" design on the canvas). Says plainly that it is coming, and
// offers the one thing a person here can do: close the door again, which
// drops this browser's pass.
export default function StatsComingSoon({ belowDebugBar = false }: { belowDebugBar?: boolean }) {
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const [problem, setProblem] = useState("");

  async function closeDoor() {
    setClosing(true);
    setProblem("");
    try {
      const response = await fetch("/api/stats-door", { method: "DELETE" });
      if (!response.ok) throw new Error(String(response.status));
      router.refresh();
    } catch {
      setClosing(false);
      setProblem("We couldn't close the door just now. Please try again.");
    }
  }

  return (
    <div
      className="relative isolate flex flex-col overflow-hidden bg-slate-50"
      style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="sd-float-a absolute -left-24 -top-24 h-80 w-80 rounded-full bg-teal-200/50 blur-3xl" />
        <div className="sd-float-b absolute -bottom-32 right-[-6rem] h-96 w-96 rounded-full bg-sky-200/40 blur-3xl" />
      </div>
      <div className="flex flex-1 items-center px-5 py-10 sm:px-10">
        <div className="sd-up mx-auto w-full max-w-xl" data-testid="stats-coming-soon">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
            <i aria-hidden="true" className="fa-solid fa-circle-check mr-1.5"></i>
            You&apos;re in
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight text-slate-900 sm:text-6xl">
            Your stats are on the way.
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            The door works. The page behind it, with the clinic&apos;s live figures, is being built next.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 rounded-2xl border border-slate-200 bg-white/70 p-4 shadow-sm">
                <div className="h-2 w-1/2 rounded-full bg-slate-200" />
                <div className="mt-4 h-5 w-3/4 rounded-full bg-teal-100" />
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={closeDoor}
            disabled={closing}
            className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 disabled:opacity-60"
          >
            <i aria-hidden="true" className={`fa-solid ${closing ? "fa-circle-notch fa-spin" : "fa-door-closed"}`}></i>
            {closing ? "Closing…" : "Close the door"}
          </button>
          {problem && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {problem}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
