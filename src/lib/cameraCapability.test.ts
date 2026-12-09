import { describe, expect, it } from "vitest";
import { CHECK_TESTS } from "./checkLibrary";
import { EXERCISE_PICTURES } from "./exerciseLibrary";
import {
  ALL_PICTURES,
  EXERCISE_FRAMING,
  FRAMED_PICTURES,
  cameraAudit,
  exerciseCameraAudit,
  exerciseCameraLine,
  stepCamera,
} from "./cameraCapability";
import { containsClinicWord } from "./sessionProtocols";

describe("camera audit: every test and step has an answer", () => {
  const rows = cameraAudit();

  it("covers the whole test library and every built-in step", () => {
    expect(rows.filter((r) => r.source === "library")).toHaveLength(CHECK_TESTS.length);
    for (const r of rows) expect(r.camera.use, r.key).toBeTruthy();
  });

  it("measures the forward bend and every joint-angle test the tracker can see", () => {
    const bend = CHECK_TESTS.find((t) => t.key === "forward_bend")!;
    expect(stepCamera(bend.step, bend.key)).toMatchObject({ use: "measured", measured: ["fingertip_to_floor"], view: "side" });
    const knee = rows.find((r) => r.key === "ortho_knee.knee_bend")!;
    expect(knee.camera).toMatchObject({ use: "measured", measured: ["knee_flexion"], view: "side" });
    // The neck's turn has no line a flat picture can draw: watched, and said so.
    const neck = rows.find((r) => r.key === "ortho_neck.range")!;
    expect(neck.camera).toMatchObject({ use: "watched", notMeasured: ["neck_rotation"] });
  });

  it("puts a hands-on test with a helper, never with the camera alone", () => {
    const handsOn = rows.filter((x) => x.camera.use === "hands_on");
    expect(handsOn.map((r) => r.key).sort()).toEqual(["light_touch", "push_pull"]);
    for (const r of handsOn) expect(r.needsHelper, r.key).toBe(true);
  });
});

describe("camera framing for every home exercise", () => {
  it("has exactly one framing per exercise picture", () => {
    expect([...FRAMED_PICTURES].sort()).toEqual([...EXERCISE_PICTURES].sort());
    expect(ALL_PICTURES.length).toBe(FRAMED_PICTURES.length);
    for (const e of exerciseCameraAudit()) expect(e.framing, e.key).toBeTruthy();
  });

  it("says the set-up in patient words", () => {
    expect(exerciseCameraLine("bridge")).toBe("Put the camera at your side, low down near the floor, with your whole body in view.");
    expect(exerciseCameraLine("wrist_stretch")).toBe("Hold the camera close with your hand and forearm in view.");
    for (const picture of Object.keys(EXERCISE_FRAMING) as (keyof typeof EXERCISE_FRAMING)[]) {
      expect(containsClinicWord(exerciseCameraLine(picture)), picture).toBeNull();
    }
  });
});
