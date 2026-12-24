import { describe, expect, it } from "vitest";
import {
  CALL_MEASURE_MOVEMENTS,
  NO_HOLD,
  PICTURE_ASPECT,
  VIEW_FRAME_RGB,
  addReading,
  callMeasures,
  captureProblem,
  findOwnView,
  LOOKS,
  hiddenAdvice,
  hinted,
  isLarge,
  keepRegion,
  lookAt,
  nextPerson,
  onePerPerson,
  peopleBut,
  personBox,
  pickPatient,
  pickPerson,
  imitatesChip,
  isStuck,
  pictureAdvice,
  readsTooSlowly,
  steadyValue,
  nextTry,
  bodyOf,
  READERS,
  viewRegion,
  type Box,
  type HoldState,
} from "./callMeasure";
import { cameraCanMeasure, imageToolPoints, measurePose, POSE_POINTS, POSE_POINT_COUNT, type PoseLandmark } from "./poseMeasure";

const FRAME = { width: 1600, height: 900 };
const patient: Box = { x: 300, y: 200, width: 700, height: 500 };
const physio: Box = { x: 1350, y: 700, width: 150, height: 150 };

function body(over: Record<string, [number, number]> = {}, visibility = 0.9): PoseLandmark[] {
  const at: PoseLandmark[] = Array.from({ length: POSE_POINT_COUNT }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  for (const [name, [x, y]] of Object.entries(over)) at[POSE_POINTS[name as keyof typeof POSE_POINTS]] = { x: x / FRAME.width, y: y / FRAME.height, visibility };
  return at;
}

describe("what is offered on the call", () => {
  it("is the knee bend, and only movements the tracker can read with a drawn joint", () => {
    expect(callMeasures("knee_flexion")).toBe(true);
    expect(callMeasures("neck_rotation")).toBe(false);
    expect(callMeasures(null)).toBe(false);
    for (const m of CALL_MEASURE_MOVEMENTS) {
      expect(cameraCanMeasure(m)).toBe(true);
      const all = Array.from({ length: POSE_POINT_COUNT }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
      expect(imageToolPoints({ movement: m, side: "left", landmarks: all, frame: FRAME })).toHaveLength(3);
    }
  });
});

describe("who is being measured", () => {
  it("boxes the whole body, unsure feet included, inside the picture", () => {
    const at = body({ left_shoulder: [820, 400], right_shoulder: [840, 400], left_hip: [820, 500], right_hip: [840, 500], left_knee: [900, 450], left_ankle: [1000, 520] });
    at[POSE_POINTS.left_foot_index] = { x: 1.1, y: 0.7, visibility: 0.1 };
    expect(personBox(at, FRAME)).toEqual({ x: 800, y: 400, width: 800, height: 230 });
    expect(personBox(body({ nose: [10, 10], left_ear: [12, 10] }), FRAME)).toBeNull();
  });

  it("sees a hint of legs on a patient in a small tile, and none on a physio at a desk", () => {
    // What the finder said of each, in a call where the patient view was presented.
    const legs = (knee: number, ankle: number) => {
      const at = body({ right_hip: [1400, 100], right_knee: [1450, 110], right_ankle: [1500, 130] });
      at[POSE_POINTS.right_knee].visibility = knee;
      at[POSE_POINTS.right_ankle].visibility = ankle;
      return hinted(at);
    };
    const reads = (landmarks: PoseLandmark[]) => measurePose({ movement: "knee_flexion", side: "right", landmarks, frame: FRAME }).ok;
    expect(reads(legs(0.29, 0.16))).toBe(true);
    expect(reads(legs(0.06, 0.02))).toBe(false);
  });

  it("judges size by what the finder is sure of, not by legs it imagines under a desk", () => {
    const desk = body({ nose: [1400, 700], left_ear: [1410, 700], right_ear: [1390, 700], left_shoulder: [1440, 760], right_shoulder: [1360, 760], left_hip: [1430, 850], right_hip: [1370, 850] });
    desk[POSE_POINTS.left_ankle] = { x: 0.9, y: 1.4, visibility: 0.02 };
    expect(isLarge(desk, FRAME)).toBe(false);
    const near = body({ nose: [500, 100], left_ear: [540, 100], right_ear: [460, 100], left_shoulder: [650, 300], right_shoulder: [350, 300], left_hip: [600, 850], right_hip: [400, 850] });
    expect(isLarge(near, FRAME)).toBe(true);
  });

  it("looks at the whole tab, then closer at each corner, missing no part of it", () => {
    expect(lookAt(0, FRAME)).toEqual({ x: 0, y: 0, ...FRAME });
    expect(lookAt(LOOKS, FRAME)).toEqual(lookAt(0, FRAME));
    const corners = [1, 2, 3, 4].map((n) => lookAt(n, FRAME));
    expect(new Set(corners.map((c) => `${c.x > 0} ${c.y > 0}`)).size).toBe(4);
    for (const c of corners) {
      expect(c.x + c.width).toBeLessThanOrEqual(FRAME.width);
      expect(c.y + c.height).toBeLessThanOrEqual(FRAME.height);
      expect(c.width).toBeGreaterThan(FRAME.width / 2);
    }
  });

  it("starts with the largest person: the patient, not the physio's own tile", () => {
    expect(pickPerson([physio, patient], FRAME, null, null)).toBe(1);
    expect(pickPerson([null, null], FRAME, null, null)).toBeNull();
  });

  it("keeps the one it follows, and takes the largest again when they are gone", () => {
    expect(pickPerson([patient, physio], FRAME, { x: 1420, y: 770 }, null)).toBe(1);
    expect(pickPerson([patient], FRAME, { x: 1420, y: 770 }, null)).toBe(0);
  });

  it("never picks the patient's picture inside our own view, however large it is", () => {
    const shownBack: Box = { x: 100, y: 100, width: 1100, height: 700 };
    const mirrored: Box = { x: 200, y: 150, width: 900, height: 560 };
    const small: Box = { x: 1300, y: 100, width: 220, height: 160 };
    expect(pickPerson([mirrored, small], FRAME, null, shownBack)).toBe(1);
    expect(pickPerson([mirrored], FRAME, null, shownBack)).toBeNull();
    expect(nextPerson([mirrored, small], null, shownBack)).toEqual({ x: 1410, y: 180 });
  });

  it("prefers the person whose leg can be read, unless the physio has chosen", () => {
    const tile: Box = { x: 1200, y: 40, width: 120, height: 80 };
    const seen = [{ box: physio, reads: false, large: false }, { box: tile, reads: true, large: false }];
    const onPhysio = { x: 1425, y: 775 };
    expect(pickPatient(seen, FRAME, null, null)).toBe(tile);
    expect(pickPatient(seen, FRAME, onPhysio, null)).toBe(tile);
    expect(pickPatient(seen, FRAME, onPhysio, null, true)).toBe(physio);
    // Nobody rather than the physio's own small tile; a large body may be too near.
    expect(pickPatient([seen[0]], FRAME, null, null)).toBeNull();
    expect(pickPatient([seen[0], { box: patient, reads: false, large: true }], FRAME, null, null)).toBe(patient);
    expect(pickPatient([], FRAME, null, null)).toBeNull();
  });

  it("tries the others first when the person followed could not be measured", () => {
    const seen = [{ box: physio, reads: true, large: false }, { box: patient, reads: true, large: true }];
    expect(peopleBut(seen, { x: 1420, y: 780 }, FRAME)).toEqual([seen[1]]);
    expect(peopleBut(seen, null, FRAME)).toEqual(seen);
  });

  it("counts a person once when two looks both saw them", () => {
    const again = { ...patient, x: patient.x + 12 };
    const people = onePerPerson([{ box: patient, reads: false, large: true }, { box: physio, reads: false, large: false }, { box: again, reads: true, large: true }], FRAME);
    expect(people).toEqual([{ box: again, reads: true, large: true }, { box: physio, reads: false, large: false }]);
  });

  it("switches to the next person and round again", () => {
    const first = { x: 650, y: 450 };
    const second = nextPerson([physio, patient], first, null);
    expect(second).toEqual({ x: 1425, y: 775 });
    expect(nextPerson([physio, patient], second, null)).toEqual(first);
    expect(nextPerson([], first, null)).toBeNull();
  });
});

describe("the part of the call that is shown", () => {
  it("holds the patient with room around them, in the view's shape, inside the tab", () => {
    for (const person of [patient, physio, { x: 0, y: 0, width: 1600, height: 900 }, { x: 0, y: 850, width: 60, height: 50 }]) {
      const r = viewRegion(person, FRAME, PICTURE_ASPECT);
      expect(r.width / r.height).toBeCloseTo(PICTURE_ASPECT);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(FRAME.width + 0.001);
      expect(r.y + r.height).toBeLessThanOrEqual(FRAME.height + 0.001);
    }
    const r = viewRegion(physio, FRAME, PICTURE_ASPECT);
    expect(r.width).toBeLessThan(500);
  });

  it("stays put while the patient is inside it, and moves when they leave or shrink", () => {
    const at = keepRegion(null, patient, FRAME, PICTURE_ASPECT);
    expect(at).toEqual(viewRegion(patient, FRAME, PICTURE_ASPECT));
    const small: Box = { x: 700, y: 400, width: 200, height: 120 };
    const near = keepRegion(null, small, FRAME, PICTURE_ASPECT);
    expect(keepRegion(near, { ...small, x: 720 }, FRAME, PICTURE_ASPECT)).toBe(near);
    expect(keepRegion(near, { ...small, x: 1100 }, FRAME, PICTURE_ASPECT)).not.toBe(near);
    expect(keepRegion(at, small, FRAME, PICTURE_ASPECT)).toEqual(near);
  });

  it("does not chase a patient who fills the tab to its edge", () => {
    const whole: Box = { x: 0, y: 0, width: 1600, height: 780 };
    const at = keepRegion(null, whole, FRAME, PICTURE_ASPECT);
    expect(keepRegion(at, { x: 2, y: 6, width: 1596, height: 780 }, FRAME, PICTURE_ASPECT)).toEqual(at);
  });
});

describe("our own view, shown back by the call", () => {
  const W = 320;
  const H = 180;
  const picture = (draw: (set: (x: number, y: number, rgb: readonly number[]) => void) => void) => {
    const rgba = new Uint8ClampedArray(W * H * 4).fill(30);
    draw((x, y, rgb) => rgb.forEach((v, i) => (rgba[(y * W + x) * 4 + i] = v)));
    return rgba;
  };

  it("is found by its frame", () => {
    const rgba = picture((set) => {
      for (let y = 20; y <= 120; y += 1)
        for (let x = 40; x <= 200; x += 1) if (y < 23 || y > 117 || x < 43 || x > 197) set(x, y, VIEW_FRAME_RGB);
    });
    expect(findOwnView(rgba, W, H)).toEqual({ x: 40, y: 20, width: 160, height: 100 });
  });

  it("is not found in a plain picture, nor from one line of the same colour", () => {
    expect(findOwnView(picture(() => undefined), W, H)).toBeNull();
    const button = picture((set) => {
      for (let y = 50; y < 60; y += 1) for (let x = 40; x < 120; x += 1) set(x, y, VIEW_FRAME_RGB);
    });
    expect(findOwnView(button, W, H)).toBeNull();
  });
});

describe("the number that is held", () => {
  const run = (state: HoldState, values: (number | null)[], from: number, every = 100) =>
    values.reduce<HoldState>((s, v, i) => addReading(s, v, from + i * every), state);
  const still = (v: number) => Array.from({ length: 16 }, () => v);

  it("holds only when the patient does, and keeps the furthest", () => {
    const moving = run(NO_HOLD, [10, 25, 40, 55, 70, 85, 100], 0);
    expect(moving.best).toBeNull();
    expect(steadyValue(moving)).toBe(85);
    const held = run(moving, still(104), 700);
    expect(held.best).toBe(104);
    expect(run(held, still(60), 3000).best).toBe(104);
  });

  it("does not take a few readings that happen to agree for a hold", () => {
    expect(run(NO_HOLD, [90, 91, 90, 91], 0, 480).best).toBeNull();
    expect(run(NO_HOLD, [90, 91, 90, 91, 90, 91, 90], 0, 240).best).toBe(91);
    // A slow computer gets there too, over a longer hold.
    expect(run(NO_HOLD, [90, 91, 90, 91, 90, 91], 0, 480).best).toBe(91);
    expect(run(NO_HOLD, [90, 91, 90, 91, 90, 91], 0, 650).best).toBe(91);
  });

  it("allows for the wobble of a call's picture, and for one stray reading, but not for a moving knee", () => {
    const wobble = [89, 91, 90, 88, 91, 92, 89, 90, 88, 92, 91, 88, 90, 92, 89, 91];
    expect(run(NO_HOLD, wobble, 0).best).toBe(90);
    expect(run(NO_HOLD, wobble.map((v, i) => (i === 8 ? 40 : v)), 0).best).toBe(90);
    expect(run(NO_HOLD, Array.from({ length: 16 }, (_, i) => 60 + i * 2), 0).best).toBeNull();
  });

  it("is not taken while the body moves, however still the number", () => {
    // Leaning forward over a still leg: the number can sit still 10 degrees out.
    const at = (lean: number) => ({ points: [{ x: 400, y: 600 }, { x: 600, y: 580 }, { x: 800, y: 620 }, { x: 380 + lean, y: 300 }], limb: 200 });
    const lying = (lean: (i: number) => number) =>
      still(18).reduce<HoldState>((s, v, i) => addReading(s, v, i * 100, "knee_flexion", at(lean(i))), NO_HOLD);
    expect(lying((i) => i * 8).best).toBeNull();
    expect(lying((i) => (i % 2) * 6).best).toBe(18);
    expect(lying((i) => (i === 5 ? 90 : 0)).best).toBe(18); // one stray picture
  });

  it("keeps the straightest reading of a knee that is straightening", () => {
    const go = (state: HoldState, v: number, from: number) => still(v).reduce<HoldState>((s, x, i) => addReading(s, x, from + i * 100, "knee_extension"), state);
    const first = go(go(NO_HOLD, -12, 0), -4, 4000);
    expect(first.best).toBe(-4);
    expect(go(first, -9, 8000).best).toBe(-4);
    // Only a few degrees to move: the next try is not made to wait for more.
    expect(go(nextTry(-4, "knee_extension"), -5, 0).best).toBe(-5);
  });

  it("judges stillness by the shoulder and the limb, in the tab's own pixels", () => {
    const points = body({ right_shoulder: [400, 300], right_hip: [400, 600], right_knee: [600, 600], right_ankle: [800, 600] });
    const region = { x: 100, y: 50, width: FRAME.width, height: FRAME.height };
    const got = bodyOf({ movement: "knee_flexion", side: "right", landmarks: points, region })!;
    expect(got.limb).toBeCloseTo(200);
    expect(got.points[3].x).toBeCloseTo(500);
    expect(got.points[3].y).toBeCloseTo(350);
  });

  it("starts again when the patient is lost from view, but not for a blink", () => {
    const half = run(NO_HOLD, still(90).slice(0, 8), 0);
    expect(run(half, [...Array(11).fill(null), ...still(90).slice(0, 8)], 800).best).toBeNull();
    expect(run(half, [null, ...still(90).slice(0, 8)], 800).best).toBe(90);
  });

  it("does not offer one hold twice: they move away before the next try counts", () => {
    const used = nextTry(run(NO_HOLD, still(95), 0).best!, "knee_flexion");
    expect(used.best).toBeNull();
    const same = run(used, still(96), 2000);
    expect(same.best).toBeNull();
    expect(steadyValue(same)).toBe(96);
    expect(run(same, [80, 50, 20, 50, 80, ...still(98)], 4000).best).toBe(98);
  });
});

describe("a computer that cannot keep up", () => {
  it("is told from its pictures after the first, not from one slow one", () => {
    expect(readsTooSlowly([3000], 220)).toBe(false);
    expect(readsTooSlowly([3000, 40, 35, 300, 38, 41], 220)).toBe(false);
    expect(readsTooSlowly([500, 260, 270, 250, 280], READERS[0].slowMs)).toBe(true);
    // The accurate tracker is kept a little longer on the processor.
    expect(readsTooSlowly([500, 260, 270, 250, 280], READERS[1].slowMs)).toBe(false);
    expect(readsTooSlowly([500, 2500, 260], 350)).toBe(false);
    expect(readsTooSlowly([500, 2500, 2600], 350)).toBe(true);
    expect(isStuck([2500, 260, 270])).toBe(false);
    expect(isStuck([500, 2500])).toBe(false); // One hiccup keeps the accurate tracker.
    expect(isStuck([500, 2500, 260, 1200])).toBe(true);
  });

  it("is known at once when its graphics chip is an imitation, and an unnamed chip is tried", () => {
    expect(imitatesChip("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(imitatesChip("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)")).toBe(true);
    expect(imitatesChip("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(imitatesChip("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)")).toBe(false);
    expect(imitatesChip(null)).toBe(false);
  });
});

describe("what would help", () => {
  const side = body({ left_shoulder: [500, 300], right_shoulder: [520, 300], left_hip: [500, 600], right_hip: [515, 600], left_knee: [700, 600], left_ankle: [700, 800] });
  const front = body({ left_shoulder: [600, 300], right_shoulder: [420, 300], left_hip: [570, 560], right_hip: [450, 560], left_knee: [570, 700], left_ankle: [570, 850] });

  it("asks for a side-on view only when the body faces the camera", () => {
    expect(pictureAdvice({ landmarks: side, frame: FRAME, box: patient, view: "side" })).toBeNull();
    expect(pictureAdvice({ landmarks: front, frame: FRAME, box: patient, view: "side" })).toMatch(/side-on/);
    expect(pictureAdvice({ landmarks: front, frame: FRAME, box: patient, view: "front" })).toBeNull();
  });

  it("says when the patient is too small in the call", () => {
    expect(pictureAdvice({ landmarks: side, frame: FRAME, box: physio, view: "side" })).toMatch(/pin their video/);
  });

  it("says to turn round when the other leg is the one in view", () => {
    expect(hiddenAdvice("left", true)).toMatch(/left leg nearer|left leg is nearer/);
    expect(hiddenAdvice("left", false)).toMatch(/move back/);
  });

  it("treats closing the picker as a change of mind, not a fault", () => {
    expect(captureProblem("NotAllowedError", "Permission denied by user")).toBeNull();
    expect(captureProblem("NotAllowedError", "Permission denied by system")).toMatch(/privacy settings/);
    expect(captureProblem("NotReadableError")).toMatch(/pick the Google Meet tab/);
  });
});
