"use client";

import type { PoseLandmark } from "@/lib/poseMeasure";

// The on-device body tracker: MediaPipe's pose landmarker (Apache-2.0),
// loaded only when a camera measurement starts (the patient's camera panel),
// "Measure on the call" is pressed (the cockpit) or "Find the points for me"
// is pressed (the image tool). Its runtime is served from
// this site (public/vendor/mediapipe/wasm, copied there by
// scripts/copy-pose-wasm.mjs); the models are Google's published pose
// models, fetched when needed and cached by the browser. Every frame is read here,
// on the device it runs on: no picture is sent anywhere.

const WASM_BASE = "/vendor/mediapipe/wasm";
/** "lite" (6 MB) for a phone; "heavy" (31 MB) for the physiotherapist's
 *  laptop reading the call. On one real clip of a still leg, lite's knee
 *  angle ran from 2 to 76 degrees and heavy's from 5 to 20. */
type PoseModel = "lite" | "full" | "heavy";
const modelUrl = (model: PoseModel) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${model}/float16/1/pose_landmarker_${model}.task`;

export type PoseTracker = {
  /** The 33 body points for this video frame, normalised 0-1, or null when nobody is seen. */
  detect: (picture: HTMLVideoElement | HTMLCanvasElement, atMs: number) => PoseLandmark[] | null;
  /** The same for everyone in the frame, up to the `people` it was loaded for. */
  detectAll: (picture: HTMLVideoElement | HTMLCanvasElement, atMs: number) => PoseLandmark[][];
  close: () => void;
};

type Found = { landmarks: { x: number; y: number; visibility?: number }[][] };
type Landmarker = {
  detectForVideo: (picture: HTMLVideoElement | HTMLCanvasElement, ts: number) => Found;
  detect: (image: HTMLCanvasElement) => Found;
  close: () => void;
};

function everyPose(result: Found): PoseLandmark[][] {
  return (result.landmarks ?? [])
    .filter((pose) => pose.length > 0)
    .map((pose) => pose.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })));
}

function firstPose(result: Found): PoseLandmark[] | null {
  return everyPose(result)[0] ?? null;
}

async function create(delegate: "GPU" | "CPU", runningMode: "VIDEO" | "IMAGE", people: number, model: PoseModel): Promise<Landmarker> {
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
  return (await vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelUrl(model), delegate },
    runningMode,
    numPoses: people,
  })) as unknown as Landmarker;
}

/** Loads the tracker, on the graphics chip where the device has one and on
 *  the processor where it does not. Throws when neither will start. */
async function load(runningMode: "VIDEO" | "IMAGE", people = 1, model: PoseModel = "lite"): Promise<Landmarker> {
  try {
    return await create("GPU", runningMode, people, model);
  } catch {
    return await create("CPU", runningMode, people, model);
  }
}

/** `on` names the one chip to use; left out, the graphics chip is tried first. */
export async function loadPoseTracker({ people = 1, model = "lite", on }: { people?: number; model?: PoseModel; on?: "GPU" | "CPU" } = {}): Promise<PoseTracker> {
  const landmarker = on ? await create(on, "VIDEO", people, model) : await load("VIDEO", people, model);
  let last = -1;
  const read = (picture: HTMLVideoElement | HTMLCanvasElement, atMs: number) => {
    // The tracker refuses a timestamp that does not move forward.
    const ts = atMs <= last ? last + 1 : atMs;
    last = ts;
    return landmarker.detectForVideo(picture, ts);
  };
  return {
    detect: (picture, atMs) => firstPose(read(picture, atMs)),
    detectAll: (picture, atMs) => everyPose(read(picture, atMs)),
    close() {
      try {
        landmarker.close();
      } catch {
        // Already closed.
      }
    },
  };
}

/** The body points in one still picture (the image tool's "Find the points
 *  for me"), worked out on this device. The tracker is closed after. */
export async function findPoseInPicture(picture: HTMLCanvasElement): Promise<PoseLandmark[] | null> {
  const landmarker = await load("IMAGE");
  try {
    return firstPose(landmarker.detect(picture));
  } finally {
    landmarker.close();
  }
}
