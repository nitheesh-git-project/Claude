import { describe, expect, it } from "vitest";
import { ANGLE_MOVEMENTS } from "./angleMeasure";
import {
  POSE_POINTS,
  POSE_POINT_COUNT,
  betterHeld,
  cameraCanMeasure,
  cameraViewFor,
  fingertipToFloor,
  heldReading,
  imageToolPoints,
  measurePose,
  splitVariant,
  standingScale,
  type PoseLandmark,
} from "./poseMeasure";

const FRAME = { width: 1000, height: 1000 };

/** A pose with every point hidden, then the given points placed (0-1). */
function pose(points: Partial<Record<keyof typeof POSE_POINTS, [number, number]>>, visibility = 0.9): PoseLandmark[] {
  const out: PoseLandmark[] = Array.from({ length: POSE_POINT_COUNT }, () => ({ x: 0, y: 0, visibility: 0 }));
  for (const [name, xy] of Object.entries(points)) {
    out[POSE_POINTS[name as keyof typeof POSE_POINTS]] = { x: xy![0], y: xy![1], visibility };
  }
  return out;
}

describe("measurePose: joint angles use the image tool's conventions", () => {
  it("reads a straight knee as 0 and a right-angle bend as 90", () => {
    const straight = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55], right_ankle: [0.5, 0.8] });
    expect(measurePose({ movement: "knee_flexion", side: "right", landmarks: straight, frame: FRAME })).toMatchObject({ ok: true, value: 0 });
    const bent = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55], right_ankle: [0.75, 0.55] });
    expect(measurePose({ movement: "knee_flexion", side: "right", landmarks: bent, frame: FRAME })).toMatchObject({ ok: true, value: 90 });
  });

  it("measures the side asked for, not the other leg", () => {
    const landmarks = pose({
      left_hip: [0.4, 0.3],
      left_knee: [0.4, 0.55],
      left_ankle: [0.4, 0.8],
      right_hip: [0.6, 0.3],
      right_knee: [0.6, 0.55],
      right_ankle: [0.85, 0.55],
    });
    expect(measurePose({ movement: "knee_flexion", side: "left", landmarks, frame: FRAME })).toMatchObject({ ok: true, value: 0 });
    expect(measurePose({ movement: "knee_flexion", side: "right", landmarks, frame: FRAME })).toMatchObject({ ok: true, value: 90 });
  });

  it("reads shoulder flexion with the arm overhead near 180", () => {
    const landmarks = pose({ right_hip: [0.5, 0.7], right_shoulder: [0.5, 0.4], right_elbow: [0.5, 0.15] });
    const r = measurePose({ movement: "shoulder_flexion", side: "right", landmarks, frame: FRAME });
    expect(r.ok && r.value).toBe(180);
  });

  it("refuses rather than guesses when a point it needs is hidden", () => {
    const landmarks = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55] });
    expect(measurePose({ movement: "knee_flexion", side: "right", landmarks, frame: FRAME })).toMatchObject({ ok: false, code: "not_seen" });
    const faint = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55], right_ankle: [0.5, 0.8] }, 0.2);
    expect(measurePose({ movement: "knee_flexion", side: "right", landmarks: faint, frame: FRAME })).toMatchObject({ ok: false, code: "not_seen" });
  });

  it("covers every movement the image tool draws, and nothing it cannot see", () => {
    for (const movement of Object.keys(ANGLE_MOVEMENTS)) expect(cameraCanMeasure(movement), movement).toBe(true);
    for (const movement of ["neck_rotation", "trunk_rotation", "forearm_supination", "neck_flexion"]) {
      expect(cameraCanMeasure(movement), movement).toBe(false);
    }
    expect(cameraViewFor("knee_flexion")).toBe("side");
    expect(cameraViewFor("shoulder_abduction")).toBe("front");
  });
});

describe("measurePose: the movements only the camera measures", () => {
  it("reads a side bend as the trunk's tilt from upright", () => {
    const upright = pose({ left_hip: [0.45, 0.6], right_hip: [0.55, 0.6], left_shoulder: [0.42, 0.3], right_shoulder: [0.58, 0.3] });
    expect(measurePose({ movement: "trunk_side_bend", side: "left", landmarks: upright, frame: FRAME })).toMatchObject({ ok: true, value: 0 });
    // Shoulders' middle 0.3 across for 0.3 up: 45 degrees.
    const bent = pose({ left_hip: [0.45, 0.6], right_hip: [0.55, 0.6], left_shoulder: [0.72, 0.3], right_shoulder: [0.88, 0.3] });
    expect(measurePose({ movement: "trunk_side_bend", side: "left", landmarks: bent, frame: FRAME })).toMatchObject({ ok: true, value: 45 });
  });

  it("reads a straight leg raise from lying flat (0) to straight up (90)", () => {
    const flat = pose({ right_shoulder: [0.2, 0.7], right_hip: [0.5, 0.7], right_ankle: [0.8, 0.7] });
    expect(measurePose({ movement: "straight_leg_raise", side: "right", landmarks: flat, frame: FRAME })).toMatchObject({ ok: true, value: 0 });
    const raised = pose({ right_shoulder: [0.2, 0.7], right_hip: [0.5, 0.7], right_ankle: [0.5, 0.4] });
    expect(measurePose({ movement: "straight_leg_raise", side: "right", landmarks: raised, frame: FRAME })).toMatchObject({ ok: true, value: 90 });
  });

  it("reads the neck's side bend as the ears' tilt against the shoulders", () => {
    const level = pose({ left_ear: [0.45, 0.2], right_ear: [0.55, 0.2], left_shoulder: [0.4, 0.35], right_shoulder: [0.6, 0.35] });
    expect(measurePose({ movement: "neck_side_bend", side: "left", landmarks: level, frame: FRAME })).toMatchObject({ ok: true, value: 0 });
    const tilted = pose({ left_ear: [0.45, 0.25], right_ear: [0.55, 0.15], left_shoulder: [0.4, 0.35], right_shoulder: [0.6, 0.35] });
    expect(measurePose({ movement: "neck_side_bend", side: "left", landmarks: tilted, frame: FRAME })).toMatchObject({ ok: true, value: 45 });
  });
});

describe("forward bend: fingertip to floor from the patient's height", () => {
  const standing = pose({ nose: [0.5, 0.08], left_heel: [0.5, 0.9], right_heel: [0.5, 0.9] });

  it("needs a height, and a standing pose that fills the picture", () => {
    expect(standingScale({ landmarks: standing, frame: FRAME, heightCm: null })).toMatchObject({ ok: false, code: "no_height" });
    const small = pose({ nose: [0.5, 0.7], left_heel: [0.5, 0.9], right_heel: [0.5, 0.9] });
    expect(standingScale({ landmarks: small, frame: FRAME, heightCm: 170 })).toMatchObject({ ok: false, code: "not_seen" });
  });

  it("reads the gap on the standing scale, and touching the floor as 0", () => {
    const scale = standingScale({ landmarks: standing, frame: FRAME, heightCm: 164 });
    expect(scale.ok).toBe(true);
    if (!scale.ok) return;
    // 164 cm x 0.92 over 820 px: 0.184 cm a pixel. The lower fingertips 100 px up: 18 cm.
    const bent = pose({ left_heel: [0.5, 0.9], right_heel: [0.5, 0.9], left_index: [0.6, 0.791], right_index: [0.62, 0.8] });
    expect(fingertipToFloor({ landmarks: bent, frame: FRAME, cmPerPixel: scale.cmPerPixel })).toMatchObject({ ok: true, value: 18 });
    const touching = pose({ left_heel: [0.5, 0.9], right_heel: [0.5, 0.9], left_index: [0.6, 0.93], right_index: [0.6, 0.93] });
    expect(fingertipToFloor({ landmarks: touching, frame: FRAME, cmPerPixel: scale.cmPerPixel })).toMatchObject({ ok: true, value: 0 });
  });
});

describe("holding still", () => {
  it("is held only once the last moment and a half stays within 3 degrees", () => {
    const steady = Array.from({ length: 16 }, (_, i) => ({ atMs: i * 100, value: 110 + (i % 2) }));
    expect(heldReading(steady, 1500)).toBe(111);
    const moving = Array.from({ length: 16 }, (_, i) => ({ atMs: i * 100, value: 90 + i }));
    expect(heldReading(moving, 1500)).toBeNull();
    expect(heldReading(steady.slice(0, 4), 300)).toBeNull();
  });

  it("keeps the end of the range: the bigger angle, or the shorter distance", () => {
    expect(betterHeld(null, 80)).toBe(80);
    expect(betterHeld(110, 95)).toBe(110);
    expect(betterHeld(-8, -12)).toBe(-12);
    expect(betterHeld(20, 12, true)).toBe(12);
  });

  it("splits a recorded variant into its movement and mode", () => {
    expect(splitVariant("knee_flexion_active")).toEqual({ movement: "knee_flexion", mode: "active" });
    expect(splitVariant("trunk_side_bend_passive")).toEqual({ movement: "trunk_side_bend", mode: "passive" });
    expect(splitVariant("fingertip_to_floor")).toEqual({ movement: "fingertip_to_floor", mode: null });
  });
});

describe("imageToolPoints: Find the points for me", () => {
  it("places the image tool's landmarks, in its order, in the picture's pixels", () => {
    const landmarks = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55], right_ankle: [0.75, 0.55] });
    expect(imageToolPoints({ movement: "knee_flexion", side: "right", landmarks, frame: { width: 800, height: 600 } })).toEqual([
      { x: 400, y: 180 },
      { x: 400, y: 330 },
      { x: 600, y: 330 },
    ]);
  });
  it("gives nothing when a point is hidden or the tool does not draw the movement", () => {
    const hidden = pose({ right_hip: [0.5, 0.3], right_knee: [0.5, 0.55] });
    expect(imageToolPoints({ movement: "knee_flexion", side: "right", landmarks: hidden, frame: FRAME })).toBeNull();
    expect(imageToolPoints({ movement: "neck_side_bend", side: null, landmarks: hidden, frame: FRAME })).toBeNull();
  });
});
