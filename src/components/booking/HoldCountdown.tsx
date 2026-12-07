"use client";

import { useEffect, useState } from "react";
import { debugNow } from "@/lib/debugNow";
import { holdLine, holdSecondsLeft } from "@/lib/bookingHold";

/** The time left on the booking hold, ticking once a second (bookingHold.ts). */
export default function HoldCountdown({
  heldAtMs,
  line = holdLine,
}: {
  heldAtMs: number;
  /** The words, in the wizard's language (bookingCopy.ts). */
  line?: (secondsLeft: number) => string;
}) {
  const [now, setNow] = useState(() => debugNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(debugNow()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = holdSecondsLeft(heldAtMs, now);
  return (
    <p data-testid="booking-hold" className={`flex items-center gap-2 text-sm font-semibold ${left > 0 ? "text-teal-800" : "text-amber-800"}`}>
      <i aria-hidden className="fa-solid fa-stopwatch text-xs" />
      {/* Read once a minute, not every second, to a screen reader. */}
      <span aria-live={left % 60 === 0 ? "polite" : "off"}>{line(left)}</span>
    </p>
  );
}
