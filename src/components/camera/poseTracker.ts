"use client";

import type { PoseLandmark } from "@/lib/poseMeasure";

// The on-device body tracker: MediaPipe's pose landmarker (Apache-2.0),
// loaded only when a camera measurement starts (the patient's camera panel)
// or "Find the points for me" is pressed (the image tool). Its runtime is served from
// this site (public/vendor/mediapipe/wasm, copied there by
// scripts/copy-pose-wasm.mjs); the model is Google's published "lite" pose
// model, fetched once and cached by the browser. Every frame is read here,
// on the device it runs on: no picture is sent anywhere.

const WASM_BASE = "/vendor/mediapipe/wasm";
export const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

export type PoseTracker = {
  /** The 33 body points for this video frame, normalised 0-1, or null when nobody is seen. */
  detect: (video: HTMLVideoElement, atMs: number) => PoseLandmark[] | null;
  close: () => void;
};

type Found = { landmarks: { x: number; y: number; visibility?: number }[][] };
type Landmarker = {
  detectForVideo: (video: HTMLVideoElement, ts: number) => Found;
  detect: (image: HTMLCanvasElement) => Found;
  close: () => void;
};

function firstPose(result: Found): PoseLandmark[] | null {
  const first = result.landmarks?.[0];
  return first && first.length > 0 ? first.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null;
}

async function create(delegate: "GPU" | "CPU", runningMode: "VIDEO" | "IMAGE"): Promise<Landmarker> {
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE);
  return (await vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
    runningMode,
    numPoses: 1,
  })) as unknown as Landmarker;
}

/** Loads the tracker, on the graphics chip where the device has one and on
 *  the processor where it does not. Throws when neither will start. */
async function load(runningMode: "VIDEO" | "IMAGE"): Promise<Landmarker> {
  try {
    return await create("GPU", runningMode);
  } catch {
    return await create("CPU", runningMode);
  }
}

export async function loadPoseTracker(): Promise<PoseTracker> {
  const landmarker = await load("VIDEO");
  let last = -1;
  return {
    detect(video, atMs) {
      // The tracker refuses a timestamp that does not move forward.
      const ts = atMs <= last ? last + 1 : atMs;
      last = ts;
      return firstPose(landmarker.detectForVideo(video, ts));
    },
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
