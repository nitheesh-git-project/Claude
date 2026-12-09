import { describe, expect, it } from "vitest";
import { cameraNoticeKey, cameraReadingWords, cameraStartProblem, cameraUnit, cameraViewWords, parseHeightCm, shouldSendHeld } from "@/lib/cameraPanel";

describe("cameraStartProblem", () => {
  it("tells a phone in a call to pause its video", () => {
    expect(cameraStartProblem("NotReadableError").kind).toBe("busy");
    expect(cameraStartProblem("NotReadableError").message).toMatch(/Turn your video off/);
  });
  it("separates a refused permission, a missing camera and anything else", () => {
    expect(cameraStartProblem("NotAllowedError").kind).toBe("blocked");
    expect(cameraStartProblem("NotFoundError").kind).toBe("missing");
    expect(cameraStartProblem(undefined).kind).toBe("other");
  });
});

describe("the reading the panel sends", () => {
  it("sends the first held reading, then only a better one", () => {
    expect(shouldSendHeld(null, 40, "knee_flexion")).toBe(true);
    expect(shouldSendHeld(110, 108, "knee_flexion")).toBe(false);
    expect(shouldSendHeld(110, 115, "knee_flexion")).toBe(true);
  });
  it("counts nearer the floor as better for the forward bend", () => {
    expect(shouldSendHeld(20, 25, "fingertip_to_floor")).toBe(false);
    expect(shouldSendHeld(20, 12, "fingertip_to_floor")).toBe(true);
  });
  it("says centimetres for the forward bend and degrees otherwise", () => {
    expect(cameraUnit("fingertip_to_floor")).toBe("cm");
    expect(cameraUnit("hip_flexion")).toBe("°");
    expect(cameraReadingWords("fingertip_to_floor", 12)).toBe("12 cm from the floor");
    expect(cameraReadingWords("hip_flexion", 95)).toBe("95°");
  });
});

describe("the panel's words and inputs", () => {
  it("keys the notice on the run, so it shows once per check", () => {
    expect(cameraNoticeKey("r1")).toBe("camera-notice:r1");
  });
  it("says where to stand by the view", () => {
    expect(cameraViewWords("side", "knee_flexion")).toMatch(/side-on/);
    expect(cameraViewWords("front", "hip_abduction")).toMatch(/Face the camera/);
    expect(cameraViewWords("side", "fingertip_to_floor")).toMatch(/head to feet/);
  });
  it("takes a height in whole centimetres within a person's range", () => {
    expect(parseHeightCm("170")).toBe(170);
    expect(parseHeightCm(" 165 ")).toBe(165);
    expect(parseHeightCm("5.7")).toBeNull();
    expect(parseHeightCm("40")).toBeNull();
    expect(parseHeightCm("")).toBeNull();
  });
});
