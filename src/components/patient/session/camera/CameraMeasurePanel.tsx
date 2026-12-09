"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import QrCode from "@/components/patient/QrCode";
import { cameraMovementWords, FORWARD_BEND, type CameraMeasureView } from "@/lib/cameraMeasure";
import {
  cameraNoticeKey,
  cameraReadingWords,
  cameraStartProblem,
  cameraUnit,
  cameraViewWords,
  parseHeightCm,
  shouldSendHeld,
  type CameraProblem,
} from "@/lib/cameraPanel";
import { companionShortLink, SECOND_SCREEN_HELP } from "@/lib/companionScreen";
import { fingertipToFloor, heldReading, measurePose, standingScale, type PoseLandmark, type Sample } from "@/lib/poseMeasure";
import { loadPoseTracker, type PoseTracker } from "@/components/camera/poseTracker";

export type CameraAsk = Omit<CameraMeasureView, "reading">;

const HEIGHT_KEY = "camera-height-cm";
const FRAME_MS = 66; // about 15 readings a second: plenty for a held position
const BONES: readonly [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [15, 19], [16, 20],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [28, 30], [27, 31], [28, 32], [7, 8],
];

type Stage = "notice" | "height" | "starting" | "running" | "problem";

const noSubscribe = () => () => {};
const readSession = (key: string) => () => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const readOrigin = () => window.location.origin;
const serverNull = () => null;
const serverEmpty = () => "";

/**
 * The patient's own camera measuring one movement during a guided check,
 * over the live screen while the physiotherapist asks for it. The first ask
 * of a check explains itself once (what is measured, that the picture stays
 * on this device) and waits for "Turn on camera"; later asks in the same
 * check start the camera straight away. The body tracker runs here; when the
 * patient holds still at the end of the movement, the held number -- and
 * only the number -- goes to the physiotherapist, who saves, corrects or
 * ignores it. A phone already in the video call usually cannot open its
 * camera twice: the panel says to pause the call's video, or to open this
 * screen on a second device (the short link and QR code).
 */
export default function CameraMeasurePanel({ runId, ask, onNotNow }: { runId: string; ask: CameraAsk; onNotNow: () => void }) {
  const noticed = useSyncExternalStore(noSubscribe, readSession(cameraNoticeKey(runId)), serverNull);
  const origin = useSyncExternalStore(noSubscribe, readOrigin, serverEmpty);
  const forwardBend = ask.movement === FORWARD_BEND;

  const [stage, setStage] = useState<Stage | null>(null);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  // The panel only ever renders in the browser (it opens on a poll's answer),
  // so the remembered height can be read as the state starts.
  const [heightCm, setHeightCm] = useState<number | null>(readStoredHeight);
  const [heightText, setHeightText] = useState(() => (heightCm === null ? "" : String(heightCm)));
  const [live, setLive] = useState<{ value: number | null; message: string | null }>({ value: null, message: null });
  const [standing, setStanding] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<PoseTracker | null>(null);
  const loopRef = useRef<number | null>(null);
  const samplesRef = useRef<Sample[]>([]);
  const scaleRef = useRef<number | null>(null);
  const sentRef = useRef<number | null>(null);
  const sendingRef = useRef(false);

  // The stage before anything is pressed: the notice on the first ask of a
  // check, then the height for the forward bend when it is not known yet.
  const firstStage = useCallback((): Stage => {
    if (!noticed) return "notice";
    if (forwardBend && heightCm === null) return "height";
    return "starting";
  }, [noticed, forwardBend, heightCm]);
  const shown: Stage = stage ?? firstStage();

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const stop = useCallback(() => {
    if (loopRef.current !== null) window.clearInterval(loopRef.current);
    loopRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    trackerRef.current?.close();
    trackerRef.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const send = useCallback(
    async (value: number) => {
      if (sendingRef.current) return;
      sendingRef.current = true;
      try {
        const res = await fetch("/api/patient/assessment-display/camera", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runId, requestedAt: ask.requestedAt, value }),
        });
        if (res.ok) {
          sentRef.current = value;
          setSent(value);
        }
      } catch {
        // Not sent: the next held reading tries again.
      } finally {
        sendingRef.current = false;
      }
    },
    [runId, ask.requestedAt]
  );

  const frame = useCallback(() => {
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker || video.readyState < 2 || video.videoWidth === 0) return;
    const now = performance.now();
    const size = { width: video.videoWidth, height: video.videoHeight };
    let landmarks: PoseLandmark[] | null = null;
    try {
      landmarks = tracker.detect(video, now);
    } catch {
      landmarks = null;
    }
    draw(canvasRef.current, size, landmarks);
    if (!landmarks) {
      samplesRef.current = [];
      setLive({ value: null, message: "We can't see you yet. Step back into the picture." });
      return;
    }

    let result: { ok: true; value: number } | { ok: false; message: string };
    if (forwardBend) {
      if (scaleRef.current === null) {
        // Standing tall first: the scale comes from the height and this pose.
        const scale = standingScale({ landmarks, frame: size, heightCm });
        if (!scale.ok) {
          samplesRef.current = [];
          setLive({ value: null, message: scale.message });
          return;
        }
        // Held still for a moment: take the scale and move on to the bend.
        const spanPct = Math.round(100 / (scale.cmPerPixel * size.height));
        samplesRef.current = [...samplesRef.current.filter((s) => s.atMs >= now - 3000), { atMs: now, value: spanPct }];
        if (heldReading(samplesRef.current, now) !== null) {
          scaleRef.current = scale.cmPerPixel;
          samplesRef.current = [];
          setStanding(true);
        }
        setLive({ value: null, message: "Stand tall and still for a moment." });
        return;
      }
      result = fingertipToFloor({ landmarks, frame: size, cmPerPixel: scaleRef.current });
    } else {
      result = measurePose({ movement: ask.movement, side: ask.side, landmarks, frame: size });
    }
    if (!result.ok) {
      samplesRef.current = [];
      setLive({ value: null, message: result.message });
      return;
    }
    samplesRef.current = [...samplesRef.current.filter((s) => s.atMs >= now - 3000), { atMs: now, value: result.value }];
    const held = heldReading(samplesRef.current, now);
    setLive({ value: result.value, message: held === null ? "Hold still at the end of the movement." : null });
    if (held !== null && shouldSendHeld(sentRef.current, held, ask.movement)) void send(held);
  }, [ask.movement, ask.side, forwardBend, heightCm, send]);

  // Opens the camera and the tracker. Sets no state before its first wait,
  // so the effect below can call it for an ask that needs no tap.
  const launch = useCallback(async () => {
    stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
    } catch (err) {
      setProblem(cameraStartProblem(err instanceof Error ? err.name : null));
      setStage("problem");
      return;
    }
    try {
      trackerRef.current = await loadPoseTracker();
    } catch {
      stop();
      setProblem({ kind: "other", message: "The measuring tool didn't load. Check the internet connection and tap Try again." });
      setStage("problem");
      return;
    }
    setStage("running");
    loopRef.current = window.setInterval(frame, FRAME_MS);
  }, [frame, stop]);

  const start = useCallback(() => {
    setStage("starting");
    setProblem(null);
    void launch();
  }, [launch]);

  // Later asks in a check that already showed the notice start by themselves.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || stage !== null || firstStage() !== "starting") return;
    autoStarted.current = true;
    void launch();
  }, [stage, firstStage, launch]);

  // A new frame callback (the height changed) replaces the running loop's.
  useEffect(() => {
    if (loopRef.current === null) return;
    window.clearInterval(loopRef.current);
    loopRef.current = window.setInterval(frame, FRAME_MS);
  }, [frame]);

  function acceptNotice() {
    try {
      window.sessionStorage.setItem(cameraNoticeKey(runId), "1");
    } catch {
      // Without storage the notice shows again next time; nothing else changes.
    }
    if (forwardBend && heightCm === null) setStage("height");
    else start();
  }

  function saveHeight() {
    const h = parseHeightCm(heightText);
    if (h === null) return;
    setHeightCm(h);
    try {
      window.localStorage.setItem(HEIGHT_KEY, String(h));
    } catch {
      // Asked again next time.
    }
    start();
  }

  const shortLink = origin ? companionShortLink(origin) : null;
  const unit = cameraUnit(ask.movement);
  const heightValid = parseHeightCm(heightText) !== null;
  const button =
    "inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f172a]";

  return (
    <section
      data-testid="camera-panel"
      data-stage={shown}
      aria-labelledby="camera-panel-title"
      className="fixed inset-0 z-40 overflow-y-auto bg-[#0f172a] px-[clamp(16px,4vw,48px)] py-[clamp(16px,3vw,32px)] text-white"
    >
      <div className="mx-auto flex max-w-[720px] flex-col gap-4">
        <h2
          id="camera-panel-title"
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-[clamp(24px,4vw,40px)] font-extrabold leading-tight focus:outline-none"
        >
          Your physio is measuring with your camera
        </h2>
        <p data-testid="camera-instruction" className="text-[clamp(18px,2.4vw,24px)] font-semibold leading-snug text-[#e2e8f0]">
          {forwardBend && !standing && shown === "running" ? "Stand tall and still first." : cameraMovementWords(ask.movement, ask.side)}
        </p>
        <p className="text-base text-[#cbd5e1]">{cameraViewWords(ask.view, ask.movement)}</p>

        {shown === "notice" && (
          <div data-testid="camera-notice" className="space-y-4 rounded-2xl border border-[#334155] p-4">
            <p className="text-base leading-relaxed text-[#e2e8f0]">
              Your camera turns on only while your physio measures. The picture stays on this device: it is not recorded or
              sent. Only the number goes to your physio, who checks it before it is saved.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" data-testid="camera-start" onClick={acceptNotice} className={`${button} bg-[#5eead4] text-[#0f172a]`}>
                Turn on camera
              </button>
              <button type="button" data-testid="camera-not-now" onClick={onNotNow} className={`${button} border border-[#475569] text-white`}>
                Not now
              </button>
            </div>
          </div>
        )}

        {shown === "height" && (
          <form
            data-testid="camera-height"
            className="space-y-3 rounded-2xl border border-[#334155] p-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveHeight();
            }}
          >
            <label htmlFor="camera-height-input" className="block text-base font-semibold">
              Your height, in centimetres
            </label>
            <p id="camera-height-help" className="text-sm text-[#cbd5e1]">
              The camera has no ruler, so it works out distance from your height.
            </p>
            <input
              id="camera-height-input"
              inputMode="numeric"
              autoComplete="off"
              aria-describedby="camera-height-help"
              value={heightText}
              onChange={(e) => setHeightText(e.target.value)}
              className="min-h-[48px] w-40 rounded-xl border border-[#475569] bg-[#1e293b] px-3 text-lg text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4]"
            />
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={!heightValid} className={`${button} bg-[#5eead4] text-[#0f172a] disabled:opacity-50`}>
                Continue
              </button>
              <button type="button" onClick={onNotNow} className={`${button} border border-[#475569] text-white`}>
                Not now
              </button>
            </div>
          </form>
        )}

        {shown === "problem" && problem && (
          <div data-testid="camera-problem" data-kind={problem.kind} role="alert" className="space-y-3 rounded-2xl border border-amber-400/60 bg-amber-950/30 p-4">
            <p className="text-base leading-relaxed text-amber-50">{problem.message}</p>
            {problem.kind === "busy" && shortLink && (
              <div className="flex items-start gap-4 border-t border-amber-400/30 pt-3">
                <p className="min-w-0 flex-1 text-sm text-[#e2e8f0]">
                  Or open this screen on a second device and point its camera at you. {SECOND_SCREEN_HELP.scan}{" "}
                  <span className="break-all font-mono text-base font-bold text-white">{shortLink.display}</span>
                </p>
                <span className="shrink-0">
                  <QrCode text={shortLink.href} label={`QR code for ${shortLink.display}`} size={104} />
                </span>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="button" data-testid="camera-retry" onClick={start} className={`${button} bg-[#5eead4] text-[#0f172a]`}>
                Try again
              </button>
              <button type="button" onClick={onNotNow} className={`${button} border border-[#475569] text-white`}>
                Not now
              </button>
            </div>
          </div>
        )}

        <div className={shown === "running" || shown === "starting" ? "space-y-3" : "hidden"}>
          <div className="relative overflow-hidden rounded-2xl bg-black">
            {/* Mirrored, as a selfie view: the picture never leaves this device. */}
            <video ref={videoRef} playsInline muted aria-hidden="true" className="block w-full -scale-x-100" />
            <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100" />
            {shown === "starting" && (
              <p className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-white">Starting the camera…</p>
            )}
          </div>
          <div role="status" aria-live="polite" className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span data-testid="camera-live" className="font-display text-[clamp(40px,8vw,72px)] font-extrabold tabular-nums">
              {live.value === null ? "–" : `${live.value}${unit === "cm" ? " cm" : "°"}`}
            </span>
            {live.message && <span className="text-lg text-[#e2e8f0]">{live.message}</span>}
          </div>
          {sent !== null && (
            <p data-testid="camera-sent" className="text-lg font-semibold text-[#5eead4]">
              Sent to your physio: {cameraReadingWords(ask.movement, sent)}. Keep going if you can reach further.
            </p>
          )}
          <button type="button" onClick={() => { stop(); onNotNow(); }} className={`${button} border border-[#475569] text-white`}>
            Turn off camera
          </button>
        </div>
      </div>
    </section>
  );
}

function readStoredHeight(): number | null {
  try {
    return parseHeightCm(window.localStorage.getItem(HEIGHT_KEY) ?? "");
  } catch {
    return null;
  }
}

/** The tracked points over the video, so the patient sees they are seen. */
function draw(canvas: HTMLCanvasElement | null, size: { width: number; height: number }, landmarks: PoseLandmark[] | null) {
  if (!canvas) return;
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!landmarks) return;
  const ok = (i: number) => (landmarks[i]?.visibility ?? 1) >= 0.5;
  ctx.lineWidth = Math.max(2, size.width / 160);
  ctx.strokeStyle = "#5eead4";
  for (const [a, b] of BONES) {
    if (!ok(a) || !ok(b)) continue;
    ctx.beginPath();
    ctx.moveTo(landmarks[a].x * size.width, landmarks[a].y * size.height);
    ctx.lineTo(landmarks[b].x * size.width, landmarks[b].y * size.height);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  landmarks.forEach((p, i) => {
    if (!ok(i)) return;
    ctx.beginPath();
    ctx.arc(p.x * size.width, p.y * size.height, Math.max(3, size.width / 120), 0, Math.PI * 2);
    ctx.fill();
  });
}
