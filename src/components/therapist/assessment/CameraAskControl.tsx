"use client";

import { useEffect, useState } from "react";
import { cameraMovementNeedsSide, parseCameraMeasureView, type CameraMeasureView } from "@/lib/cameraMeasure";
import { cameraReadingWords, cameraViewWords } from "@/lib/cameraPanel";

const POLL_MS = 2000;

type Phase =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "asked"; requestedAt: string }
  | { kind: "refused"; message: string };

/**
 * "Ask the patient's camera", inside a guided step that the camera can
 * measure (cameraCapability.ts stepCamera "measured"): the patient's screen
 * opens its camera, works the movement out on their own device, and sends
 * back one held number. It shows here; "Use this" puts it in the first empty
 * reading box and marks the reading as estimated over video, exactly as the
 * image tool does -- nothing is saved until the step's Save. Stop asking
 * closes the patient's camera. Polls the request every two seconds while
 * asking (GET /api/therapist/assessment-runs/camera).
 */
export default function CameraAskControl({
  runId,
  stepId,
  movement,
  side,
  onUse,
}: {
  runId: string;
  stepId: string;
  movement: string;
  side: "left" | "right" | null;
  onUse: (value: number) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [camera, setCamera] = useState<CameraMeasureView | null>(null);
  const [unknown, setUnknown] = useState(false);
  const needsSide = cameraMovementNeedsSide(movement);
  const blocked = needsSide && !side ? "Choose the side first." : null;
  const askedAt = phase.kind === "asked" ? phase.requestedAt : null;

  useEffect(() => {
    if (!askedAt) return;
    let cancelled = false;
    const read = async () => {
      try {
        const res = await fetch(`/api/therapist/assessment-runs/camera?runId=${encodeURIComponent(runId)}`, { cache: "no-store" });
        const body = (await res.json().catch(() => null)) as { known?: boolean; camera?: unknown } | null;
        if (cancelled) return;
        if (!res.ok || !body || body.known !== true) {
          setUnknown(true);
          return;
        }
        setUnknown(false);
        setCamera(parseCameraMeasureView(body.camera));
      } catch {
        if (!cancelled) setUnknown(true);
      }
    };
    void read();
    const id = window.setInterval(read, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [askedAt, runId]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/therapist/assessment-runs/camera", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId, ...body }),
    });
    const json = (await res.json().catch(() => null)) as { error?: string; camera?: CameraMeasureView | null } | null;
    return { ok: res.ok, json };
  }

  async function ask() {
    setPhase({ kind: "sending" });
    setCamera(null);
    try {
      const { ok, json } = await post({ stepId, movement, side: needsSide ? side : null });
      if (!ok || !json?.camera) {
        setPhase({ kind: "refused", message: json?.error ?? "Couldn't ask the patient's screen just now. Try again." });
        return;
      }
      setPhase({ kind: "asked", requestedAt: json.camera.requestedAt });
    } catch {
      setPhase({ kind: "refused", message: "Couldn't ask the patient's screen just now. Try again." });
    }
  }

  async function stopAsking() {
    setPhase({ kind: "idle" });
    setCamera(null);
    try {
      await post({ cancel: true });
    } catch {
      // The patient's panel also closes when the step moves on.
    }
  }

  // The reading for this ask only: a reading left from an earlier ask, or an
  // ask for another movement, is not shown.
  const mine = camera && askedAt && camera.requestedAt === askedAt && camera.movement === movement ? camera : null;
  const reading = mine?.reading ?? null;
  const button =
    "inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div data-testid="camera-ask" data-phase={phase.kind} className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
      {phase.kind !== "asked" ? (
        <>
          <button
            type="button"
            data-testid="camera-ask-start"
            onClick={() => void ask()}
            disabled={!!blocked || phase.kind === "sending"}
            className={`${button} border border-teal-700 bg-white text-teal-900 hover:bg-teal-50`}
          >
            <i aria-hidden className="fa-solid fa-video" /> {phase.kind === "sending" ? "Asking…" : "Ask the patient's camera"}
          </button>
          <p className="mt-1 text-xs text-slate-700">
            {blocked ??
              "The patient's screen measures it on their own device and sends you the number. The video stays with them. On one phone, they pause the call's video for a moment."}
          </p>
          {phase.kind === "refused" && (
            <p role="alert" className="mt-1 text-sm font-semibold text-red-800">
              {phase.message}
            </p>
          )}
        </>
      ) : (
        <div className="space-y-2" role="status" aria-live="polite">
          <p className="text-sm text-slate-800">{cameraViewWords(mine?.view ?? null, movement)} Say it to the patient.</p>
          {reading ? (
            <p data-testid="camera-ask-reading" className="text-base font-bold text-slate-900">
              Patient{"'"}s camera reads {cameraReadingWords(movement, reading.value)}
              <span className="block text-xs font-normal text-slate-600">An estimate. Check it against what you see before you use it.</span>
            </p>
          ) : (
            <p data-testid="camera-ask-waiting" className="text-sm font-semibold text-slate-700">
              Waiting for the patient{"'"}s screen…
            </p>
          )}
          {unknown && <p className="text-xs text-amber-800">Couldn{"'"}t check the patient{"'"}s screen just now. Still trying.</p>}
          <div className="flex flex-wrap gap-2">
            {reading && (
              <button
                type="button"
                data-testid="camera-ask-use"
                onClick={() => {
                  onUse(reading.value);
                  void stopAsking();
                }}
                className={`${button} bg-teal-700 text-white hover:bg-teal-800`}
              >
                Use this
              </button>
            )}
            <button
              type="button"
              data-testid="camera-ask-stop"
              onClick={() => void stopAsking()}
              className={`${button} border border-slate-300 bg-white text-slate-800`}
            >
              Stop asking
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

