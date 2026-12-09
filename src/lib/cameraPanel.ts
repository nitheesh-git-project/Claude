// What the patient's camera panel says and decides during a guided check,
// kept apart from the component so it is tested without a camera
// (cameraPanel.test.ts). The panel itself is
// src/components/patient/session/camera/CameraMeasurePanel.tsx.

import { FORWARD_BEND } from "@/lib/cameraMeasure";
import type { CameraView } from "@/lib/poseMeasure";

/** Why the camera did not start, in words the patient can act on. "busy" is
 *  the usual one on a phone: the video call already holds the camera. */
export type CameraProblem = { kind: "blocked" | "busy" | "missing" | "other"; message: string };

export function cameraStartProblem(errorName: string | null | undefined): CameraProblem {
  switch (errorName) {
    case "NotAllowedError":
    case "SecurityError":
      return {
        kind: "blocked",
        message: "The camera is switched off for this site. Allow it in your browser's settings, or your physio can measure the usual way.",
      };
    case "NotReadableError":
    case "AbortError":
    case "TrackStartError":
      return {
        kind: "busy",
        message: "The video call is using your camera. Turn your video off in the call for a moment, then tap Try again. Your physio can still hear you.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return { kind: "missing", message: "This device has no camera we can use. Open this screen on a phone or laptop with one." };
    default:
      return { kind: "other", message: "The camera didn't start. Tap Try again, or your physio can measure the usual way." };
  }
}

/** The one-time notice is shown once per guided check (per run), then the
 *  camera starts straight away for every later ask in that check. */
export function cameraNoticeKey(runId: string): string {
  return `camera-notice:${runId}`;
}

/** Where to stand, by the view the movement needs. */
export function cameraViewWords(view: CameraView | null, movement: string): string {
  if (movement === FORWARD_BEND) return "Stand side-on to the camera, a few steps back, so you are seen from head to feet.";
  if (view === "side") return "Turn side-on to the camera, a few steps back, so the whole arm or leg is in the picture.";
  if (view === "front") return "Face the camera, a few steps back, so your whole body is in the picture.";
  return "Step back so your whole body is in the picture.";
}

/** The unit a reading is said in. */
export function cameraUnit(movement: string): "cm" | "°" {
  return movement === FORWARD_BEND ? "cm" : "°";
}

export function cameraReadingWords(movement: string, value: number): string {
  return movement === FORWARD_BEND ? `${value} cm from the floor` : `${value}°`;
}

/** Whether a newly held reading should go to the physiotherapist: the first
 *  one, then only one that beats what was sent (further for an angle, nearer
 *  the floor for the forward bend). Saves sending the same number every
 *  second while the patient holds. */
export function shouldSendHeld(sent: number | null, held: number, movement: string): boolean {
  if (sent === null) return true;
  if (movement === FORWARD_BEND) return held < sent;
  return Math.abs(held) > Math.abs(sent);
}

/** A height typed for the forward bend's scale, as whole centimetres, or null. */
export function parseHeightCm(text: string): number | null {
  const n = Number(text.trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 100 || n > 230) return null;
  return n;
}
