"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Keeps the Live tab live: re-reads the page from the server once a minute
// while the tab is open. Nothing is fetched while the browser tab is hidden.
const EVERY_MS = 60_000;

export default function StatsLiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, EVERY_MS);
    return () => window.clearInterval(tick);
  }, [router]);
  return null;
}
