"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// The one thing a person on the stats page can change: close the door again,
// which drops this browser's pass and shows the door on the next render.
export default function StatsCloseDoor() {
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
    <div className="flex flex-col items-end">
      <button
        type="button"
        onClick={closeDoor}
        disabled={closing}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 disabled:opacity-60"
      >
        <i aria-hidden="true" className={`fa-solid ${closing ? "fa-circle-notch fa-spin" : "fa-door-closed"}`}></i>
        {/* On a phone the words are read aloud but not drawn, so the header keeps to one row. */}
        <span className="bx-closetext">{closing ? "Closing…" : "Close the door"}</span>
      </button>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          {problem}
        </p>
      )}
    </div>
  );
}
