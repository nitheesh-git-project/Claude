// The hand-off between the physiotherapist's cockpit and the patient's own
// camera during a guided check (assessment_camera_measure, end of
// schema.sql). Dependency-free: what a request may ask for, what a reading
// may say, and how a row reads back, so the two routes on each side agree
// and the rules are tested without a database (cameraMeasure.test.ts).
//
// The physiotherapist asks for ONE movement on ONE side in the step that is
// open; the patient's device measures it (poseMeasure.ts) and sends back one
// whole number. Nothing else crosses: no picture, no body point, no text.
// The number is not a saved measurement - the physiotherapist saves it
// through the ordinary measurement route, corrects it, or ignores it.

import { stepCamera } from "@/lib/cameraCapability";
import { JOINT_MOVEMENTS } from "@/lib/outcomeMeasures";
import { cameraViewFor, type CameraView } from "@/lib/poseMeasure";
import type { SessionProtocol } from "@/lib/sessionProtocols";

/** The forward bend's movement key: a distance, not an angle. */
export const FORWARD_BEND = "fingertip_to_floor";

/** Movements measured on the trunk or neck as a whole: no side. */
const UNSIDED = new Set(["trunk_side_bend", "trunk_extension", "neck_side_bend", FORWARD_BEND]);

export function cameraMovementNeedsSide(movement: string): boolean {
  return !UNSIDED.has(movement);
}

export type CameraRequest = { stepId: string; movement: string; side: "left" | "right" | null };

export type CameraRefusal = { status: 400 | 409; code: string; message: string };

/**
 * Whether the cockpit may ask for this measurement in this run: the step is
 * in the run's protocol, the camera can measure the movement there, and the
 * side is given exactly when the movement has one.
 */
export function validateCameraRequest(
  protocol: SessionProtocol,
  body: Record<string, unknown>
): { ok: true; request: CameraRequest } | { ok: false; refusal: CameraRefusal } {
  const bad = (message: string): { ok: false; refusal: CameraRefusal } => ({ ok: false, refusal: { status: 400, code: "bad_request", message } });
  const stepId = typeof body.stepId === "string" ? body.stepId.trim() : "";
  const movement = typeof body.movement === "string" ? body.movement.trim() : "";
  if (!stepId || !movement) return bad("Choose the movement to measure.");
  const step = protocol.steps.find((s) => s.id === stepId);
  if (!step) return bad("That step is not in this check.");
  const camera = stepCamera(step);
  if (camera.use !== "measured" || !camera.measured.includes(movement)) {
    return bad("The camera can't measure that in this step. Use the usual way.");
  }
  const rawSide = body.side;
  const side = rawSide === "left" || rawSide === "right" ? rawSide : null;
  if (rawSide !== undefined && rawSide !== null && side === null) return bad("The side is left or right.");
  if (cameraMovementNeedsSide(movement) && !side) return bad("Choose the side first.");
  if (!cameraMovementNeedsSide(movement) && side) return bad("This one has no side.");
  return { ok: true, request: { stepId, movement, side } };
}

/** The range a camera reading may take for a movement: the forward bend in
 *  centimetres (0-100, as the measure), an angle from -45 to the movement's
 *  usual range plus 30 (a little past what a goniometer would expect). */
export function cameraReadingRange(movement: string): { min: number; max: number } {
  if (movement === FORWARD_BEND) return { min: 0, max: 100 };
  const usual = JOINT_MOVEMENTS.find((m) => m.key === movement)?.usualDegrees ?? 180;
  return { min: -45, max: Math.min(200, usual + 30) };
}

/** A reading the patient's screen sends: one whole number in range. */
export function validateCameraReading(movement: string, raw: unknown): { ok: true; value: number } | { ok: false; refusal: CameraRefusal } {
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    return { ok: false, refusal: { status: 400, code: "bad_request", message: "A reading is one whole number." } };
  }
  const { min, max } = cameraReadingRange(movement);
  if (raw < min || raw > max) {
    return { ok: false, refusal: { status: 400, code: "out_of_range", message: "That reading is outside what the camera can give. Try again." } };
  }
  return { ok: true, value: raw };
}

export type CameraMeasureView = {
  stepId: string;
  movement: string;
  side: "left" | "right" | null;
  view: CameraView | null;
  requestedAt: string;
  reading: { value: number; at: string } | null;
};

/** One row of assessment_camera_measure as both screens read it, or null for
 *  a row that is not well formed. */
export function parseCameraMeasureRow(raw: unknown): CameraMeasureView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.step_id !== "string" || typeof r.movement !== "string" || typeof r.requested_at !== "string") return null;
  const side = r.side === "left" || r.side === "right" ? r.side : null;
  const reading =
    typeof r.reading_value === "number" && typeof r.reading_at === "string" ? { value: r.reading_value, at: r.reading_at } : null;
  return { stepId: r.step_id, movement: r.movement, side, view: cameraViewFor(r.movement), requestedAt: r.requested_at, reading };
}

/** A CameraMeasureView as a route sent it (the cockpit's poll), or null for
 *  anything not shaped like one. */
export function parseCameraMeasureView(raw: unknown): CameraMeasureView | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const r = v.reading as Record<string, unknown> | null | undefined;
  return parseCameraMeasureRow({
    step_id: v.stepId,
    movement: v.movement,
    side: v.side,
    requested_at: v.requestedAt,
    reading_value: r && typeof r === "object" ? r.value : null,
    reading_at: r && typeof r === "object" ? r.at : null,
  });
}

/** What the patient's screen is told: the request for the step it is on,
 *  without the reading (it sent it) - or nothing. */
export function patientCameraAsk(row: CameraMeasureView | null, currentStepId: string | null): Omit<CameraMeasureView, "reading"> | null {
  if (!row || !currentStepId || row.stepId !== currentStepId) return null;
  const { reading: _reading, ...ask } = row;
  void _reading;
  return ask;
}

/** The patient-facing words for what to do, by movement. Plain and short:
 *  the physiotherapist is talking them through it on the call. */
export function cameraMovementWords(movement: string, side: "left" | "right" | null): string {
  const s = side ? `${side} ` : "";
  const words: Record<string, string> = {
    fingertip_to_floor: "Stand tall first. Then bend forward, reaching down your legs, and hold at the bottom.",
    knee_flexion: `Bend your ${s}knee as far as it goes, and hold.`,
    knee_extension: `Straighten your ${s}knee as far as it goes, and hold.`,
    hip_flexion: `Bring your ${s}knee up towards your chest, and hold.`,
    hip_abduction: `Take your ${s}leg out to the side, and hold.`,
    hip_internal_rotation: `Sitting, swing your ${s}foot out to the side, and hold.`,
    hip_external_rotation: `Sitting, swing your ${s}foot in across the other leg, and hold.`,
    ankle_dorsiflexion: `Pull your ${s}foot up towards you, and hold.`,
    ankle_plantarflexion: `Point your ${s}foot down, and hold.`,
    shoulder_flexion: `Lift your ${s}arm forward and up as high as it goes, and hold.`,
    shoulder_abduction: `Lift your ${s}arm out to the side and up, and hold.`,
    shoulder_external_rotation: `Elbow bent at your side, turn your ${s}hand out, and hold.`,
    shoulder_internal_rotation: `Elbow bent at your side, turn your ${s}hand in, and hold.`,
    elbow_flexion: `Bend your ${s}elbow as far as it goes, and hold.`,
    wrist_flexion: `Bend your ${s}wrist down, and hold.`,
    wrist_extension: `Bend your ${s}wrist back, and hold.`,
    trunk_side_bend: "Slide one hand down the side of your leg, and hold.",
    trunk_extension: "Hands on your hips, lean back gently, and hold.",
    straight_leg_raise: `Lying on your back, lift your ${s}leg up straight, and hold.`,
    neck_side_bend: "Tip your ear towards your shoulder, and hold.",
  };
  return words[movement] ?? "Move as far as is comfortable, and hold.";
}
