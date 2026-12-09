"use client";

import { useEffect, useState } from "react";
import type { CameraAsk } from "@/components/patient/session/camera/CameraMeasurePanel";

const POLL_MS = 2000;

function isAsk(raw: unknown): raw is CameraAsk {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Record<string, unknown>;
  return typeof r.stepId === "string" && typeof r.movement === "string" && typeof r.requestedAt === "string";
}

/**
 * Whether the physiotherapist is asking this screen to measure with its
 * camera, polled every two seconds while a guided check is live on it
 * (GET /api/patient/assessment-display/camera). A failed read keeps the
 * last answer rather than closing a camera that is mid-measurement; the
 * next good read decides.
 */
export function useCameraAsk(live: boolean): CameraAsk | null {
  const [ask, setAsk] = useState<CameraAsk | null>(null);
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const read = async () => {
      try {
        const res = await fetch("/api/patient/assessment-display/camera", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { ask?: unknown };
        if (!cancelled) setAsk(isAsk(body.ask) ? body.ask : null);
      } catch {
        // Keep the last answer.
      }
    };
    void read();
    const id = window.setInterval(read, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [live]);
  return live ? ask : null;
}
