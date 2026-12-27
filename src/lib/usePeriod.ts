"use client";

import { useMemo, useSyncExternalStore } from "react";
import { istDateKey } from "@/lib/formatSlotRange";
import { comparisonFor, earliestDay, periodFor, periodMs, type Period, type PeriodKey } from "@/lib/moneyPeriod";

// The dates every figures screen is showing. One choice for all of them: an
// owner who picks Last month and moves on to "By treatment & therapist" is
// still asking about last month, and four screens each keeping their own dates
// is how two of them come to disagree.
//
// Held in memory only, so a reload starts at This month again.
let chosen: Period | null = null;
const listeners = new Set<() => void>();

function choose(next: Period) {
  chosen = next;
  for (const l of listeners) l();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePeriod(nowMs: number, slotTimes: (string | null)[]) {
  const today = istDateKey(new Date(nowMs).toISOString());
  const stored = useSyncExternalStore(
    subscribe,
    () => chosen,
    () => null
  );
  const earliest = useMemo(() => earliestDay(slotTimes, istDateKey), [slotTimes]);

  return useMemo(() => {
    const period = stored ?? periodFor("this_month", today, earliest);
    const compare = comparisonFor(period);
    return {
      period,
      ...periodMs(period),
      compare: compare ? { ...periodMs(compare), name: compare.name } : null,
      pick: (key: Exclude<PeriodKey, "custom">) => choose(periodFor(key, today, earliest)),
      setFrom: (from: string) => {
        if (from) choose({ key: "custom", from, to: from > period.to ? from : period.to });
      },
      setTo: (to: string) => {
        if (to) choose({ key: "custom", from: to < period.from ? to : period.from, to });
      },
      own: () => choose({ ...period, key: "custom" }),
    };
  }, [stored, today, earliest]);
}

export type PeriodControls = ReturnType<typeof usePeriod>;
