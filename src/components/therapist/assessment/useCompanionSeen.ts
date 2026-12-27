"use client";

import { useEffect, useState } from "react";
import { companionSeenState, type CompanionSeen } from "@/lib/companionScreen";

const EVERY_MS = 15_000;
/** Asked more often at the start, until the screen is there: the patient opens
 *  it (or it wakes to the new check) in the first seconds of the run. */
const FAST_MS = 4_000;
const FAST_FOR_MS = 60_000;
/** "Isn't open" is not said before their screen has had time to answer. */
const SETTLE_MS = 12_000;

/**
 * Whether the patient's screen is open (E12), asked every fifteen seconds
 * while the run is open (every four for the first minute, until it is): the last heartbeat the patient's screen left, read
 * against the server's clock (`companionSeenState`). A failed or refused
 * read is "unknown" - said as "couldn't check", never "not open".
 */
export function useCompanionSeen(runId: string, active: boolean): CompanionSeen | null {
  // Null until the first answer: nothing is said before anything is known.
  const [seen, setSeen] = useState<CompanionSeen | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: number | undefined;
    const since = Date.now();
    async function ask() {
      let open = false;
      try {
        const res = await fetch(`/api/therapist/assessment-runs/companion-seen?runId=${encodeURIComponent(runId)}`, { cache: "no-store" });
        const body = res.ok ? ((await res.json()) as { known?: boolean; seenAt?: string | null; serverNow?: string }) : null;
        const next =
          body?.known && typeof body.serverNow === "string"
            ? companionSeenState({ status: "ok", seenAt: body.seenAt ?? null, serverNow: body.serverNow })
            : "unknown";
        open = next === "open";
        if (!cancelled) setSeen((prev) => (next === "not_yet" && prev === null && Date.now() - since < SETTLE_MS ? null : next));
      } catch {
        if (!cancelled) setSeen("unknown");
      }
      if (!cancelled) timer = window.setTimeout(() => void ask(), !open && Date.now() - since < FAST_FOR_MS ? FAST_MS : EVERY_MS);
    }
    void ask();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [runId, active]);
  return seen;
}
