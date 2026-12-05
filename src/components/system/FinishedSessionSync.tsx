"use client";

import { useEffect } from "react";
import { useRouter } from "@/lib/useRouter";
import { FINISHED_SESSIONS_KEY, parseFinishedSessions, showsFinishedAsOpen } from "@/lib/sessionChangeSignal";

/**
 * Re-reads a dashboard that is showing, as still open, a session this device
 * has already finished (sessionChangeSignal.ts) - the stale "Next up" after
 * Back from the guided check. Checks on mount (a router-cache restore mounts
 * afresh), on a back/forward restore, when the tab comes back, and when
 * another tab finishes one. Renders nothing; does nothing when nothing is
 * stale.
 */
export default function FinishedSessionSync({ openIds }: { openIds: string[] }) {
  const router = useRouter();
  const key = openIds.join(",");

  useEffect(() => {
    const ids = key ? key.split(",") : [];
    if (ids.length === 0) return;
    let refreshed = false;
    const check = () => {
      if (refreshed) return;
      let raw: string | null = null;
      try {
        raw = window.localStorage.getItem(FINISHED_SESSIONS_KEY);
      } catch {
        return;
      }
      if (showsFinishedAsOpen(ids, parseFinishedSessions(raw, Date.now()))) {
        refreshed = true;
        router.refresh();
      }
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === FINISHED_SESSIONS_KEY) check();
    };
    window.addEventListener("pageshow", check);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", check);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // `router` is stable for the purpose here; the ids decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return null;
}
