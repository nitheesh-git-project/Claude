"use client";

import { useEffect } from "react";

/** Reloads the Join link page at `atMs`, so a patient who tapped early
 *  lands in the call by themselves when it opens. */
export default function JoinLinkRetry({ atMs }: { atMs: number }) {
  useEffect(() => {
    // setTimeout tops out near 24.8 days; a session that far away just waits.
    const wait = Math.min(Math.max(atMs - Date.now(), 1_000) + 1_000, 2_000_000_000);
    const timer = window.setTimeout(() => window.location.reload(), wait);
    return () => window.clearTimeout(timer);
  }, [atMs]);
  return null;
}
