// Measuring from the patient's own camera during a video session: the maths
// between a body-tracking model's landmarks and the number the Record a test
// dialog wants. Dependency-free, so every convention is tested without a
// camera (poseMeasure.test.ts); the model itself runs on the patient's device
// (src/components/camera/poseTracker.ts), and only the number this module
// returns ever leaves it.
//
// It does not invent a second set of conventions. A joint angle is worked out
// by the same `measureAngle` the "Measure from an image" tool uses: the
// tracked points simply stand in for the points a physiotherapist would tap
// (ANGLE_MOVEMENTS' landmark keys, mapped below onto the tracker's body
// points). A few movements the image tool does not draw -- bending the back
// to the side or backwards, the straight leg raise, the neck to the side --
// are measured here from the same points, and the forward bend's fingertip-
// to-floor distance from the patient's height.
//
// Everything is an ESTIMATE from a flat picture, as the image tool says. The
// physiotherapist sees the number and saves it, corrects it, or throws it
// away: nothing here is saved on its own.

import { angleMovementFor, measureAngle, type AngleWarning, type Pt } from "@/lib/angleMeasure";

/** The tracker's 33 body points (BlazePose order), by the names used here.
 *  "left" and "right" are the PATIENT's own left and right. */
export const POSE_POINTS = {
  nose: 0,
  left_ear: 7,
  right_ear: 8,
  left_shoulder: 11,
  right_shoulder: 12,
  left_elbow: 13,
  right_elbow: 14,
  left_wrist: 15,
  right_wrist: 16,
  left_pinky: 17,
  right_pinky: 18,
  left_index: 19,
  right_index: 20,
  left_hip: 23,
  right_hip: 24,
  left_knee: 25,
  right_knee: 26,
  left_ankle: 27,
  right_ankle: 28,
  left_heel: 29,
  right_heel: 30,
  left_foot_index: 31,
  right_foot_index: 32,
} as const;
export const POSE_POINT_COUNT = 33;

/** One tracked point: x and y from 0 to 1 across and down the picture, and
 *  how sure the tracker is that the point is in view (0 to 1). */
export type PoseLandmark = { x: number; y: number; visibility?: number };
export type Side = "left" | "right";
export type FrameSize = { width: number; height: number };

/** Below this the tracker is guessing where a hidden point is. */
export const MIN_VISIBILITY = 0.5;

type BodyPart = "shoulder" | "elbow" | "wrist" | "pinky" | "index" | "hip" | "knee" | "ankle" | "heel" | "foot_index" | "ear";

function pointIndex(part: BodyPart, side: Side): number {
  return POSE_POINTS[`${side}_${part}` as keyof typeof POSE_POINTS];
}

const other = (side: Side): Side => (side === "left" ? "right" : "left");

/** Each image-tool landmark key, as a tracked body point on the side measured
 *  (or the other side, for the far hip bone). */
const LANDMARK_TO_POINT: Record<string, (side: Side) => number> = {
  hip: (s) => pointIndex("hip", s),
  knee: (s) => pointIndex("knee", s),
  ankle: (s) => pointIndex("ankle", s),
  shoulder: (s) => pointIndex("shoulder", s),
  elbow: (s) => pointIndex("elbow", s),
  wrist: (s) => pointIndex("wrist", s),
  // The tracker's "pinky" point sits on the little-finger knuckle.
  knuckle: (s) => pointIndex("pinky", s),
  toe: (s) => pointIndex("foot_index", s),
  asis: (s) => pointIndex("hip", s),
  other_asis: (s) => pointIndex("hip", other(s)),
};

/** The movements the tracker measures without help from the image tool, and
 *  how the camera must see the patient for them. */
type ExtraMovement = "trunk_side_bend" | "trunk_extension" | "straight_leg_raise" | "neck_side_bend";
const EXTRA_MOVEMENTS: readonly ExtraMovement[] = ["trunk_side_bend", "trunk_extension", "straight_leg_raise", "neck_side_bend"];

/** Where the camera goes, said to the patient. */
export type CameraView = "side" | "front";

/** The camera view each movement needs: side-on for a bend in the body's
 *  front-to-back plane, facing for one out to the side. */
const VIEW: Record<string, CameraView> = {
  shoulder_flexion: "side",
  shoulder_abduction: "front",
  shoulder_external_rotation: "front",
  shoulder_internal_rotation: "front",
  elbow_flexion: "side",
  wrist_flexion: "side",
  wrist_extension: "side",
  hip_flexion: "side",
  hip_abduction: "front",
  hip_internal_rotation: "front",
  hip_external_rotation: "front",
  knee_flexion: "side",
  knee_extension: "side",
  ankle_dorsiflexion: "side",
  ankle_plantarflexion: "side",
  trunk_side_bend: "front",
  trunk_extension: "side",
  straight_leg_raise: "side",
  neck_side_bend: "front",
  fingertip_to_floor: "side",
};

/** Whether the camera can measure this movement (a joint_range movement key,
 *  without _active/_passive, or "fingertip_to_floor"). */
export function cameraCanMeasure(movement: string): boolean {
  return movement in VIEW;
}

export function cameraViewFor(movement: string): CameraView | null {
  return VIEW[movement] ?? null;
}

/** A joint_range variant ("knee_flexion_active") as its movement and mode. */
export function splitVariant(variant: string): { movement: string; mode: "active" | "passive" | null } {
  const m = /^(.*)_(active|passive)$/.exec(variant);
  return m ? { movement: m[1], mode: m[2] as "active" | "passive" } : { movement: variant, mode: null };
}

export type PoseRefusal = "unknown_movement" | "not_seen" | "no_height" | "not_measurable";
export type PoseResult =
  | { ok: true; value: number; warnings: readonly AngleWarning[] }
  | { ok: false; code: PoseRefusal; message: string };

function seen(landmarks: readonly PoseLandmark[], indexes: readonly number[]): boolean {
  return indexes.every((i) => {
    const p = landmarks[i];
    return !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 1) >= MIN_VISIBILITY;
  });
}

function px(p: PoseLandmark, frame: FrameSize): Pt {
  return { x: p.x * frame.width, y: p.y * frame.height };
}

function mid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Degrees between the line a->b and straight up in the picture (0 to 180). */
function fromUpright(a: Pt, b: Pt): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  return (Math.acos(Math.max(-1, Math.min(1, -dy / len))) * 180) / Math.PI;
}

/** A line's slope in degrees, folded to -90..90 so a line drawn either way
 *  across the picture reads the same. */
function tiltOf(a: Pt, b: Pt): number {
  let deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg < -90) deg += 180;
  return deg;
}

const NOT_SEEN = {
  ok: false as const,
  code: "not_seen" as const,
  message: "The camera can't see the whole movement. Step back so the body is in view.",
};

/**
 * The reading for one tracked pose, or why there is none. `opposite` is the
 * image tool's "the joint went the other way" box. Refuses rather than
 * guesses when a point it needs is hidden.
 */
export function measurePose(input: {
  movement: string;
  side: Side | null;
  landmarks: readonly PoseLandmark[];
  frame: FrameSize;
  opposite?: boolean;
  previous?: number | null;
}): PoseResult {
  const { movement, landmarks, frame } = input;
  if (!cameraCanMeasure(movement) || movement === "fingertip_to_floor") {
    return { ok: false, code: "unknown_movement", message: "The camera can't measure this one. Use the usual way." };
  }
  const side: Side = input.side ?? "right";

  const def = angleMovementFor(movement);
  if (def) {
    const indexes = def.landmarks.map((l) => LANDMARK_TO_POINT[l.key]?.(side));
    if (indexes.some((i) => i === undefined) || !seen(landmarks, indexes as number[])) return NOT_SEEN;
    const result = measureAngle({
      movement,
      points: (indexes as number[]).map((i) => px(landmarks[i], frame)),
      image: frame,
      opposite: input.opposite,
      previous: input.previous ?? null,
    });
    if (!result.ok) return { ok: false, code: "not_measurable", message: result.message };
    return { ok: true, value: result.value, warnings: result.warnings };
  }

  const extra = movement as ExtraMovement;
  if (!EXTRA_MOVEMENTS.includes(extra)) return { ok: false, code: "unknown_movement", message: "The camera can't measure this one." };
  const P = (part: BodyPart, s: Side) => landmarks[pointIndex(part, s)];
  const need = (parts: readonly [BodyPart, Side][]) => seen(landmarks, parts.map(([part, s]) => pointIndex(part, s)));

  let value: number | null = null;
  switch (extra) {
    case "trunk_side_bend":
    case "trunk_extension": {
      // The trunk's line, hips' middle to shoulders' middle, against upright.
      if (!need([["hip", "left"], ["hip", "right"], ["shoulder", "left"], ["shoulder", "right"]])) return NOT_SEEN;
      const hips = mid(px(P("hip", "left"), frame), px(P("hip", "right"), frame));
      const shoulders = mid(px(P("shoulder", "left"), frame), px(P("shoulder", "right"), frame));
      value = fromUpright(hips, shoulders);
      break;
    }
    case "straight_leg_raise": {
      // Lying on the back, side-on: the leg's line against the trunk's line.
      if (!need([["shoulder", side], ["hip", side], ["ankle", side]])) return NOT_SEEN;
      const shoulder = px(P("shoulder", side), frame);
      const hip = px(P("hip", side), frame);
      const ankle = px(P("ankle", side), frame);
      const a = Math.atan2(shoulder.y - hip.y, shoulder.x - hip.x);
      const b = Math.atan2(ankle.y - hip.y, ankle.x - hip.x);
      let between = Math.abs(((a - b) * 180) / Math.PI);
      if (between > 180) between = 360 - between;
      value = 180 - between;
      break;
    }
    case "neck_side_bend": {
      // The line across the ears against the line across the shoulders.
      if (!need([["ear", "left"], ["ear", "right"], ["shoulder", "left"], ["shoulder", "right"]])) return NOT_SEEN;
      const ears = tiltOf(px(P("ear", "left"), frame), px(P("ear", "right"), frame));
      const shoulders = tiltOf(px(P("shoulder", "left"), frame), px(P("shoulder", "right"), frame));
      // Both lines are drawn the same way across the body, so the
      // difference between their slopes is the head's tilt on the shoulders.
      value = Math.abs(ears - shoulders);
      break;
    }
  }
  if (value === null || !Number.isFinite(value)) return NOT_SEEN;
  return { ok: true, value: Math.round(value), warnings: [] };
}

/**
 * "Find the points for me" in the image tool: the tracked body points the
 * tool's landmarks sit on, in the tool's own order and in the picture's
 * pixels, for the physiotherapist to check and drag. Null when the movement
 * is not one the tool draws, or a point it needs is hidden -- then the
 * points are tapped by hand as before.
 */
export function imageToolPoints(input: {
  movement: string;
  side: Side | null;
  landmarks: readonly PoseLandmark[];
  frame: FrameSize;
}): Pt[] | null {
  const def = angleMovementFor(input.movement);
  if (!def) return null;
  const side: Side = input.side ?? "right";
  const indexes = def.landmarks.map((l) => LANDMARK_TO_POINT[l.key]?.(side));
  if (indexes.some((i) => i === undefined) || !seen(input.landmarks, indexes as number[])) return null;
  return (indexes as number[]).map((i) => px(input.landmarks[i], input.frame));
}

/**
 * The forward bend's fingertip-to-floor distance, in whole centimetres.
 *
 * A picture has no ruler, so the scale comes from the patient's height and
 * one standing pose: standing tall, the nose sits at about NOSE_HEIGHT_SHARE
 * of a person's height, so the distance from the heels to the nose in the
 * picture is that share of their height. Bending forward, the fingertips'
 * height above the heels is read on the same scale. Touching or past the
 * floor reads 0, as the measure does.
 */
export const NOSE_HEIGHT_SHARE = 0.92;

export function standingScale(input: {
  landmarks: readonly PoseLandmark[];
  frame: FrameSize;
  heightCm: number | null;
}): { ok: true; cmPerPixel: number } | { ok: false; code: PoseRefusal; message: string } {
  if (!input.heightCm || !Number.isFinite(input.heightCm) || input.heightCm < 50 || input.heightCm > 250) {
    return { ok: false, code: "no_height", message: "Enter the patient's height first." };
  }
  const { landmarks, frame } = input;
  if (!seen(landmarks, [POSE_POINTS.nose, POSE_POINTS.left_heel, POSE_POINTS.right_heel])) return NOT_SEEN;
  const heel = Math.max(landmarks[POSE_POINTS.left_heel].y, landmarks[POSE_POINTS.right_heel].y) * frame.height;
  const nose = landmarks[POSE_POINTS.nose].y * frame.height;
  const span = heel - nose;
  if (span < 0.3 * frame.height) {
    return { ok: false, code: "not_seen", message: "Stand tall with the whole body in view, head to feet." };
  }
  return { ok: true, cmPerPixel: (input.heightCm * NOSE_HEIGHT_SHARE) / span };
}

export function fingertipToFloor(input: {
  landmarks: readonly PoseLandmark[];
  frame: FrameSize;
  cmPerPixel: number;
}): PoseResult {
  const { landmarks, frame, cmPerPixel } = input;
  const heels = [POSE_POINTS.left_heel, POSE_POINTS.right_heel].filter((i) => seen(landmarks, [i]));
  const tips = [POSE_POINTS.left_index, POSE_POINTS.right_index].filter((i) => seen(landmarks, [i]));
  if (heels.length === 0 || tips.length === 0 || !(cmPerPixel > 0)) return NOT_SEEN;
  const floor = Math.max(...heels.map((i) => landmarks[i].y)) * frame.height;
  // The lower hand is the one that reached further.
  const tip = Math.max(...tips.map((i) => landmarks[i].y)) * frame.height;
  const cm = Math.max(0, Math.round((floor - tip) * cmPerPixel));
  return { ok: true, value: Math.min(cm, 100), warnings: [] };
}

/**
 * Whether the patient is holding still, and the reading they are holding.
 *
 * The tracker's numbers wobble by a degree or two from frame to frame, and a
 * patient reaching the end of a movement holds it for a moment: a reading is
 * "held" once every sample in the last `holdMs` lies within `tolerance` of the
 * others, and the held value is their median. The best held reading of a
 * try is the largest one -- the end of the range is what the test asks for.
 */
export type Sample = { atMs: number; value: number };

export const HOLD_MS = 1500;
export const HOLD_TOLERANCE = 3;

export function heldReading(samples: readonly Sample[], nowMs: number, holdMs = HOLD_MS, tolerance = HOLD_TOLERANCE): number | null {
  const recent = samples.filter((s) => s.atMs >= nowMs - holdMs);
  if (recent.length < 3) return null;
  const earliest = Math.min(...recent.map((s) => s.atMs));
  // Not held for long enough yet: the window must be (nearly) full.
  if (nowMs - earliest < holdMs * 0.8) return null;
  const values = recent.map((s) => s.value);
  if (Math.max(...values) - Math.min(...values) > tolerance) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)]);
}

/** Which of two held readings is the better end of range: the larger size,
 *  or for the forward bend (lower is better) the smaller distance. */
export function betterHeld(current: number | null, next: number, lowerIsBetter = false): number {
  if (current === null) return next;
  if (lowerIsBetter) return Math.min(current, next);
  return Math.abs(next) > Math.abs(current) ? next : current;
}
