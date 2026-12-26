"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { joinRealtimeChannel } from "@/lib/realtimeJoin";
import { parseLiveDisplayRow, type LiveDisplayView } from "@/lib/assessmentRun";
import { COMPANION_HEARTBEAT_MS, COMPANION_POLL_MS, COMPANION_REALTIME_GRACE_MS, asLiveDisplayView, serverOffsetMs } from "@/lib/companionScreen";
import { displayProtocol } from "@/lib/checkPlan";

export type LiveDisplayInitial = { display: LiveDisplayView | null; serverNow: string; unreadable: boolean };

/**
 * The patient's screen following the physiotherapist: it subscribes to the
 * patient's own `assessment_live_display` row on the realtime publication
 * (filtered to their id; row-level security decides what the socket delivers),
 * and falls back to polling the loader every three seconds whenever realtime is
 * not reaching it (never connected, dropped, or refused). Every row it is
 * handed, by either road, is re-checked against the patient-safe whitelist
 * (`parseLiveDisplayRow`); one that fails is dropped and re-read, never drawn.
 * The server's own clock (`serverNow`) is kept as an offset so a countdown is
 * read against server time, not this device's.
 */
export function useLiveDisplay(patientId: string, initial: LiveDisplayInitial) {
  const [view, setView] = useState<LiveDisplayView | null>(initial.display);
  const [offsetMs, setOffsetMs] = useState(0);
  const [unreadable, setUnreadable] = useState(initial.unreadable);
  const [realtimeOk, setRealtimeOk] = useState(false);
  const [failing, setFailing] = useState(false);
  const failures = useRef(0);
  const inFlight = useRef(false);

  const apply = useCallback((next: LiveDisplayView | null, serverNow: string | null) => {
    setView(next);
    setUnreadable(false);
    if (serverNow) setOffsetMs(serverOffsetMs(serverNow, Date.now()));
  }, []);

  const refetch = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/patient/assessment-display", { cache: "no-store" });
      if (!res.ok) {
        // 429 and 503 are "could not check just now", not "nothing to show":
        // keep what is on screen and try again.
        failures.current += 1;
        if (failures.current >= 3) setFailing(true);
        return;
      }
      const body = (await res.json()) as { display: unknown; serverNow: string };
      // The route answers with the view the server already checked against the
      // patient-safe whitelist; the shape is checked again here all the same.
      const parsed = body.display ? asLiveDisplayView(body.display) : null;
      failures.current = 0;
      setFailing(false);
      if (body.display && !parsed) {
        // A row that fails the patient-safe whitelist is never drawn, and the
        // screen already showing is no longer known to be current: the screen
        // says it could not load, and the poll tries again.
        setView(null);
        setUnreadable(true);
        return;
      }
      apply(parsed, body.serverNow);
    } catch {
      failures.current += 1;
      if (failures.current >= 3) setFailing(true);
    } finally {
      inFlight.current = false;
    }
  }, [apply]);

  // One read as soon as the screen opens: it corrects the clock offset (the
  // server-rendered `serverNow` is older than the screen by the page load).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the row
    void refetch();
  }, [refetch]);

  // The realtime channel.
  useEffect(() => {
    const supabase = createClient();
    // Joined through joinRealtimeChannel so the join carries the patient's
    // token: this row is readable by its own patient only, and a channel the
    // server took for `anon` reports SUBSCRIBED and then delivers nothing
    // (src/lib/realtimeJoin.ts).
    return joinRealtimeChannel(
      supabase,
      `companion:${patientId}`,
      (channel) => {
        channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "assessment_live_display", filter: `patient_id=eq.${patientId}` },
          (payload) => {
            if (payload.eventType === "DELETE") {
              apply(null, null);
              return;
            }
            const parsed = parseLiveDisplayRow(payload.new, displayProtocol, "counter");
            if (parsed) apply(parsed, null);
            else void refetch();
          }
        );
      },
      (status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeOk(true);
          // Whatever changed while the socket was joining was never delivered.
          void refetch();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setRealtimeOk(false);
        }
      }
    );
  }, [patientId, apply, refetch]);

  // The heartbeat (E12): while a check is live and realtime is delivering,
  // a read every twenty seconds anyway, so the physiotherapist's cockpit can
  // see this screen is open (the poll route records it). Polling below
  // already reads more often when realtime is down.
  const live = !!view && !view.ended;
  // And once at the start of a run: a screen already open when the check
  // begins hears of it by realtime, which leaves no heartbeat, and the
  // physiotherapist was told it "isn't open" until the first one.
  const liveRunId = live ? view.runId : null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tells the server this screen is open
    if (liveRunId) void refetch();
  }, [liveRunId, refetch]);
  useEffect(() => {
    if (!realtimeOk || !live) return;
    const id = setInterval(() => void refetch(), COMPANION_HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [realtimeOk, live, refetch]);

  // Polling: the fallback, used whenever realtime is not up (after a short
  // grace for the socket to join).
  useEffect(() => {
    if (realtimeOk) return;
    let interval: ReturnType<typeof setInterval> | null = null;
    const grace = setTimeout(() => {
      void refetch();
      interval = setInterval(() => void refetch(), COMPANION_POLL_MS);
    }, COMPANION_REALTIME_GRACE_MS);
    return () => {
      clearTimeout(grace);
      if (interval) clearInterval(interval);
    };
  }, [realtimeOk, refetch]);

  // A tab brought back to the front catches up at once.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refetch]);

  return { view, offsetMs, unreadable, realtimeOk, failing };
}
