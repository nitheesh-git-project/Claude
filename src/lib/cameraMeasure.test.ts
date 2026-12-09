import { describe, expect, it } from "vitest";
import { SESSION_PROTOCOLS, containsClinicWord } from "./sessionProtocols";
import { CHECK_TESTS } from "./checkLibrary";
import {
  cameraMovementWords,
  cameraReadingRange,
  parseCameraMeasureRow,
  patientCameraAsk,
  validateCameraReading,
  validateCameraRequest,
} from "./cameraMeasure";
import { cameraCanMeasure } from "./poseMeasure";
import { cameraAudit } from "./cameraCapability";

const knee = SESSION_PROTOCOLS.find((p) => p.key === "ortho_knee")!;
const withBend = { ...knee, steps: [...knee.steps, CHECK_TESTS.find((t) => t.key === "forward_bend")!.step] };

describe("validateCameraRequest", () => {
  it("accepts a movement the camera measures in that step, with its side", () => {
    expect(validateCameraRequest(knee, { stepId: "knee_bend", movement: "knee_flexion", side: "left" })).toEqual({
      ok: true,
      request: { stepId: "knee_bend", movement: "knee_flexion", side: "left" },
    });
  });

  it("refuses another step's movement, an unknown step and a step the camera cannot measure", () => {
    expect(validateCameraRequest(knee, { stepId: "knee_bend", movement: "knee_extension", side: "left" }).ok).toBe(false);
    expect(validateCameraRequest(knee, { stepId: "nope", movement: "knee_flexion", side: "left" }).ok).toBe(false);
    expect(validateCameraRequest(knee, { stepId: "chair_stand", movement: "knee_flexion", side: "left" }).ok).toBe(false);
  });

  it("needs a side for a limb, and none for the forward bend", () => {
    expect(validateCameraRequest(knee, { stepId: "knee_bend", movement: "knee_flexion" }).ok).toBe(false);
    expect(validateCameraRequest(knee, { stepId: "knee_bend", movement: "knee_flexion", side: "up" }).ok).toBe(false);
    const bendId = withBend.steps[withBend.steps.length - 1].id;
    expect(validateCameraRequest(withBend, { stepId: bendId, movement: "fingertip_to_floor" }).ok).toBe(true);
    expect(validateCameraRequest(withBend, { stepId: bendId, movement: "fingertip_to_floor", side: "left" }).ok).toBe(false);
  });
});

describe("validateCameraReading", () => {
  it("takes one whole number inside the movement's range", () => {
    expect(validateCameraReading("knee_flexion", 112)).toEqual({ ok: true, value: 112 });
    expect(validateCameraReading("knee_flexion", 112.5).ok).toBe(false);
    expect(validateCameraReading("knee_flexion", "112").ok).toBe(false);
    expect(validateCameraReading("fingertip_to_floor", -1).ok).toBe(false);
    expect(validateCameraReading("fingertip_to_floor", 0)).toEqual({ ok: true, value: 0 });
    expect(cameraReadingRange("knee_extension").min).toBe(-45);
  });
});

describe("rows and what the patient is told", () => {
  const row = parseCameraMeasureRow({
    step_id: "knee_bend",
    movement: "knee_flexion",
    side: "right",
    requested_at: "2026-12-09T10:00:00Z",
    reading_value: 108,
    reading_at: "2026-12-09T10:00:20Z",
  });

  it("reads a row with its reading and camera view", () => {
    expect(row).toMatchObject({ movement: "knee_flexion", side: "right", view: "side", reading: { value: 108 } });
    expect(parseCameraMeasureRow({ step_id: 3 })).toBeNull();
  });

  it("asks the patient only on the step their screen is on, never with the number", () => {
    expect(patientCameraAsk(row, "knee_bend")).not.toHaveProperty("reading");
    expect(patientCameraAsk(row, "chair_stand")).toBeNull();
    expect(patientCameraAsk(null, "knee_bend")).toBeNull();
  });

  it("tells the patient what to do in plain words, for every movement the camera measures", () => {
    const measured = new Set(cameraAudit().flatMap((r) => r.camera.measured));
    expect(measured.size).toBeGreaterThan(15);
    for (const movement of measured) {
      const words = cameraMovementWords(movement, "left");
      expect(words, movement).not.toMatch(/as is comfortable/);
      expect(containsClinicWord(words), movement).toBeNull();
    }
    expect(cameraCanMeasure("knee_flexion")).toBe(true);
  });
});

describe("parseCameraMeasureView", () => {
  it("reads back what a route sent, and refuses anything else", async () => {
    const { parseCameraMeasureView, parseCameraMeasureRow } = await import("@/lib/cameraMeasure");
    const row = parseCameraMeasureRow({
      step_id: "s1",
      movement: "knee_flexion",
      side: "left",
      requested_at: "2026-12-09T10:00:00Z",
      reading_value: 112,
      reading_at: "2026-12-09T10:00:05Z",
    });
    expect(parseCameraMeasureView(JSON.parse(JSON.stringify(row)))).toEqual(row);
    expect(parseCameraMeasureView({ stepId: "s1" })).toBeNull();
    expect(parseCameraMeasureView(null)).toBeNull();
  });
});
