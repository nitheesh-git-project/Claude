"use client";

import { loadPoseTracker, type PoseTracker } from "@/components/camera/poseTracker";
import { PATIENT_VIEW, drawPatientView, drawPicture, type CallPicture } from "@/components/therapist/assessment/call/drawCall";
import {
  LOOKS,
  NO_HOLD,
  READERS,
  PICTURE_ASPECT,
  addReading,
  boxCentre,
  captureProblem,
  findOwnView,
  hiddenAdvice,
  hinted,
  isLarge,
  keepRegion,
  lookAt,
  nextPerson,
  personBox,
  onePerPerson,
  peopleBut,
  pickPatient,
  pictureAdvice,
  readsTooSlowly,
  steadyValue,
  takeHeld,
  type Box,
  type HoldState,
  type Seen,
} from "@/lib/callMeasure";
import { cameraMovementWords } from "@/lib/cameraMeasure";
import { cameraViewFor, imageToolPoints, measurePose, type PoseLandmark, type Side } from "@/lib/poseMeasure";

// Reads the video call's tab on the physiotherapist's own computer and works
// out the angle (docs/rules/clinical.md "Measuring on the call"). The picture
// is drawn on this computer and nowhere else: this file makes no request, and
// nothing of the picture is kept. One engine per open cockpit, so the tab is
// picked once for the whole check and carries on from step to step.

export type CallTarget = { movement: string; side: Side };
export type CallState = {
  phase: "off" | "starting" | "on";
  problem: string | null;
  value: number | null;
  /** The best reading held still in this try. */
  held: number | null;
  /** What would help just now, for the physiotherapist. */
  advice: string | null;
  /** How many people are in the call's picture. */
  people: number;
  patientView: "closed" | "open" | "blocked";
};

const OFF: CallState = { phase: "off", problem: null, value: null, held: null, advice: null, people: 0, patientView: "closed" };
const PEOPLE = 3; // the patient, the physiotherapist's own tile, and our own view shown back
const FIND_EVERY_MS = 700;
const SEARCH_EVERY_MS = 200;
/** No reading for this long, and the search for the patient starts again. */
const LOST_AFTER_MS = 1500;
/** Followed this long without one reading, a person is probably the wrong one:
 *  the finder only hints at who has legs. */
const GIVE_UP_AFTER_MS = 2500;
const LOOK_WIDTH = 960;
const OWN_VIEW_EVERY_MS = 300;
/** The reader's picture: the patient's part of the tab, at this size. */
const READ = { width: 960, height: 960 / PICTURE_ASPECT };
const SMALL = { width: 320, height: 180 };
/** The patient view's window title: the name to look for in Meet's picker. */
export const PATIENT_VIEW_TITLE = "Patient view";

type Ticker = { next: () => void; end: () => void };

function ticker(onTick: () => void): Ticker {
  try {
    const worker = new Worker(new URL("./tick.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = onTick;
    return { next: () => worker.postMessage(0), end: () => worker.terminate() };
  } catch {
    let id = 0;
    return { next: () => void (id = window.setTimeout(onTick, 50)), end: () => window.clearTimeout(id) };
  }
}

export type CallEngine = ReturnType<typeof createCallEngine>;

export function createCallEngine() {
  let state = OFF;
  const listeners = new Set<() => void>();
  let target: CallTarget | null = null;
  let panel: HTMLCanvasElement | null = null;
  let stream: MediaStream | null = null;
  let video: HTMLVideoElement | null = null;
  // Two trackers: a quick one finds the people in the whole tab now and then,
  // and the accurate one reads the patient's part of it on every frame. The
  // accurate one follows a single person, which is also what lets it smooth
  // its points from frame to frame.
  let finder: PoseTracker | null = null;
  let reader: PoseTracker | null = null;
  let readerAt = 0;
  let took: number[] = [];
  let swapping = false;
  let look = 0;
  let looking: CanvasRenderingContext2D | null = null;
  let findAt = 0;
  let personAt: Box | null = null;
  let reading: CanvasRenderingContext2D | null = null;
  let clock: Ticker | null = null;
  let hold: HoldState = NO_HOLD;
  let following: { x: number; y: number } | null = null;
  let region: Box | null = null;
  let people: Seen[] = [];
  let round: Seen[] = [];
  /** The physiotherapist pressed Switch: their choice is kept. */
  let chosen = false;
  let readAt = -Infinity;
  /** When the person now followed was picked, and the last one given up on. */
  let pickedAt = -Infinity;
  let givenUp: { x: number; y: number } | null = null;
  let ownView: Box | null = null;
  let ownViewAt = 0;
  let small: CanvasRenderingContext2D | null = null;
  let masked: CanvasRenderingContext2D | null = null;
  let view: { win: Window; ctx: CanvasRenderingContext2D } | null = null;
  let attempt = 0;

  function set(patch: Partial<CallState>) {
    const next = { ...state, ...patch };
    if ((Object.keys(next) as (keyof CallState)[]).every((k) => next[k] === state[k])) return;
    state = next;
    listeners.forEach((l) => l());
  }

  /** The accurate tracker, from the `from`th way of running it on. */
  async function loadReader(from: number): Promise<PoseTracker> {
    for (let i = from; ; i += 1) {
      try {
        const loaded = await loadPoseTracker(READERS[i]);
        readerAt = i;
        took = [];
        return loaded;
      } catch (err) {
        if (i >= READERS.length - 1) throw err;
      }
    }
  }

  /** Too slow on this computer: the next way takes over once it is ready. */
  async function quickerReader() {
    if (swapping || readerAt >= READERS.length - 1) return;
    swapping = true;
    const mine = attempt;
    try {
      const next = await loadReader(readerAt + 1);
      if (mine !== attempt) return next.close();
      reader?.close();
      reader = next;
    } catch {
      readerAt = READERS.length; // Nothing quicker will start: keep this one.
    } finally {
      swapping = false;
    }
  }

  function release() {
    clock?.end();
    clock = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (video) video.srcObject = null;
    video = null;
    finder?.close();
    reader?.close();
    finder = reader = null;
    findAt = 0;
    look = 0;
    personAt = null;
    hold = NO_HOLD;
    following = null;
    region = null;
    people = [];
    round = [];
    chosen = false;
    readAt = -Infinity;
    pickedAt = -Infinity;
    givenUp = null;
    ownView = null;
  }

  function stop(problem: string | null = null) {
    attempt += 1;
    release();
    view?.win.close();
    view = null;
    set({ ...OFF, problem });
  }

  async function start() {
    if (state.phase !== "off") return;
    const mine = ++attempt;
    set({ ...OFF, phase: "starting" });
    let picked: MediaStream;
    try {
      const options: Record<string, unknown> = {
        video: { displaySurface: "browser", frameRate: { ideal: 20 } },
        audio: false,
        selfBrowserSurface: "exclude",
        monitorTypeSurfaces: "exclude",
        surfaceSwitching: "include",
      };
      // Stay on the cockpit after the tab is picked, where the browser can.
      const Controller = (window as { CaptureController?: new () => { setFocusBehavior: (b: string) => void } }).CaptureController;
      if (Controller) {
        try {
          const controller = new Controller();
          controller.setFocusBehavior("no-focus-change");
          options.controller = controller;
        } catch {
          // The browser then goes to the picked tab; they come back themselves.
        }
      }
      picked = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions);
    } catch (err) {
      const e = err instanceof Error ? err : null;
      if (mine === attempt) set({ ...OFF, problem: captureProblem(e?.name, e?.message) });
      return;
    }
    if (mine !== attempt) {
      picked.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = picked;
    picked.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (stream === picked) stop("The call's picture stopped. Press Measure on the call to start again.");
    });
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = picked;
    void video.play().catch(() => undefined);
    try {
      const both = await Promise.allSettled([loadPoseTracker({ people: PEOPLE, on: "CPU" }), loadReader(0)]);
      const [f, r] = both.map((b) => (b.status === "fulfilled" ? b.value : null));
      if (mine !== attempt || !f || !r) {
        f?.close();
        r?.close();
        if (mine !== attempt) return;
        throw new Error("tracker");
      }
      finder = f;
      reader = r;
    } catch {
      if (mine === attempt) stop("The measuring tool didn't load. Check the internet connection and try again.");
      return;
    }
    set({ phase: "on" });
    clock = ticker(() => {
      if (mine !== attempt) return;
      tick();
      clock?.next();
    });
    clock.next();
  }

  /** Our own patient view, when the call shows it back in the tab we read. */
  function lookForOwnView(v: HTMLVideoElement, now: number) {
    if (!view) {
      ownView = null;
      return;
    }
    if (now - ownViewAt < OWN_VIEW_EVERY_MS) return;
    ownViewAt = now;
    if (!small) {
      const c = document.createElement("canvas");
      c.width = SMALL.width;
      c.height = SMALL.height;
      small = c.getContext("2d", { willReadFrequently: true });
    }
    if (!small) return;
    small.drawImage(v, 0, 0, SMALL.width, SMALL.height);
    const found = findOwnView(small.getImageData(0, 0, SMALL.width, SMALL.height).data, SMALL.width, SMALL.height);
    const sx = v.videoWidth / SMALL.width;
    const sy = v.videoHeight / SMALL.height;
    // Just presented: where the patient was is now our own view, so start afresh.
    if (found && !ownView) region = null;
    ownView = found && { x: found.x * sx, y: found.y * sy, width: found.width * sx, height: found.height * sy };
  }

  /** What the tracker reads: the tab, with our own view blacked out when it is
   *  there. Left in, it is a mirror in a mirror - patient within patient - and
   *  the copies use up the few people the tracker looks for. */
  function pictureToRead(v: HTMLVideoElement): HTMLVideoElement | HTMLCanvasElement {
    if (!ownView) return v;
    masked ??= document.createElement("canvas").getContext("2d");
    if (!masked) return v;
    if (masked.canvas.width !== v.videoWidth) masked.canvas.width = v.videoWidth;
    if (masked.canvas.height !== v.videoHeight) masked.canvas.height = v.videoHeight;
    masked.drawImage(v, 0, 0);
    const spill = v.videoWidth / SMALL.width;
    masked.fillStyle = "#000000";
    masked.fillRect(ownView.x - spill, ownView.y - spill, ownView.width + spill * 2, ownView.height + spill * 2);
    return masked.canvas;
  }

  /** Everyone in one part of the tab, and whether their limb can be read. */
  function lookFor(picture: HTMLVideoElement | HTMLCanvasElement, part: Box, now: number): Seen[] {
    looking ??= document.createElement("canvas").getContext("2d");
    if (!looking || !target) return [];
    const { movement } = target;
    const { canvas } = looking;
    const tall = Math.round((LOOK_WIDTH * part.height) / part.width);
    if (canvas.width !== LOOK_WIDTH) canvas.width = LOOK_WIDTH;
    if (canvas.height !== tall) canvas.height = tall;
    looking.drawImage(picture, part.x, part.y, part.width, part.height, 0, 0, LOOK_WIDTH, tall);
    return finder!.detectAll(canvas, now).flatMap((landmarks) => {
      const box = personBox(landmarks, part);
      if (!box) return [];
      const hint = hinted(landmarks);
      const reads = (["left", "right"] as const).some((side) => measurePose({ movement, side, landmarks: hint, frame: part }).ok);
      return [{ box: { ...box, x: box.x + part.x, y: box.y + part.y }, reads, large: isLarge(landmarks, part) }];
    });
  }

  function follow(box: Box, frame: { width: number; height: number }, now: number) {
    const same = region !== null && following !== null && peopleBut([{ box, reads: true, large: true }], following, frame).length === 0;
    if (!same) pickedAt = now;
    personAt = box;
    following = boxCentre(box);
    region = keepRegion(region, box, frame, PICTURE_ASPECT);
  }

  /**
   * Which part of the tab holds the patient. While their limb is being read
   * this only checks now and then that they are still well inside it. When it
   * is not, it searches: the whole tab, then closer at each corner, one look
   * at a time, settling at once on someone whose limb can be read and only
   * after a full round on anyone else.
   */
  function findPatient(picture: HTMLVideoElement | HTMLCanvasElement, frame: { width: number; height: number }, now: number) {
    const reading = region !== null && now - readAt < LOST_AFTER_MS;
    if (now - findAt < (reading ? FIND_EVERY_MS : region ? SEARCH_EVERY_MS : 0)) return;
    findAt = now;
    let seen: Seen[];
    try {
      seen = lookFor(picture, lookAt(look, frame), now);
    } catch {
      return; // This frame could not be read; the next look is soon.
    }
    if (reading) {
      // Only ever the person already being read: nobody else in this part of
      // the tab takes over from a patient who is reading well.
      const here = region!;
      const inHere = seen.filter(({ box }) => {
        const c = boxCentre(box);
        return c.x > here.x && c.x < here.x + here.width && c.y > here.y && c.y < here.y + here.height;
      });
      const box = pickPatient(inHere, frame, following, ownView, chosen);
      if (box) follow(box, frame, now);
      round = [];
      return;
    }
    if (region && following && !chosen && now - Math.max(pickedAt, readAt) > GIVE_UP_AFTER_MS) {
      givenUp = following;
      following = null;
      pickedAt = now;
    }
    round = onePerPerson([...round, ...seen], frame);
    const over = look % LOOKS === LOOKS - 1;
    const pick = (among: Seen[]) => pickPatient(among, frame, following, ownView, chosen);
    // The one given up on is taken back only when a full round shows nobody else.
    const box = pick(chosen ? round : peopleBut(round, givenUp, frame)) ?? (over ? pick(round) : null);
    if (box && (over || chosen || round.some((s) => s.box === box && s.reads))) {
      follow(box, frame, now);
    } else if (over) {
      personAt = null;
      region = null;
    } else {
      look += 1;
      return;
    }
    people = round;
    round = [];
    // A reader is found where they were seen; anyone else, look on.
    if (!box || over) look = 0;
  }

  function tick() {
    if (view?.win.closed) {
      view = null;
      set({ patientView: "closed" });
    }
    if (!video || !finder || !reader || video.readyState < 2 || video.videoWidth === 0) return;
    if (!target) {
      // Another step is open: nothing is read, and the patient view says so.
      if (view) drawPatientView(view.ctx, { picture: null, instruction: "", value: null, status: "Follow your physio for this one." });
      return;
    }
    const now = performance.now();
    lookForOwnView(video, now);
    const picture = pictureToRead(video);
    const frame = { width: video.videoWidth, height: video.videoHeight };
    findPatient(picture, frame, now);

    let landmarks: PoseLandmark[] | null = null;
    if (region) {
      if (!reading) {
        const c = document.createElement("canvas");
        c.width = READ.width;
        c.height = READ.height;
        reading = c.getContext("2d");
      }
      if (reading) {
        reading.drawImage(picture, region.x, region.y, region.width, region.height, 0, 0, READ.width, READ.height);
        try {
          const from = performance.now();
          landmarks = reader.detect(reading.canvas, now);
          took = [...took.slice(0, 1), ...took.slice(1).slice(-7), performance.now() - from];
          if (readsTooSlowly(took)) void quickerReader();
        } catch {
          // This frame could not be read; the next one is on its way.
        }
      }
    }
    const result = landmarks && measurePose({ ...target, landmarks, frame: READ });
    if (result?.ok) {
      readAt = now;
      givenUp = null;
    }
    hold = addReading(hold, result?.ok ? result.value : null, now);
    const value = steadyValue(hold);
    const points = landmarks && result?.ok ? imageToolPoints({ ...target, landmarks, frame: READ }) : null;
    const shown: CallPicture | null = region && {
      tab: picture,
      region,
      points: points && points.map((p) => ({ x: region!.x + (p.x * region!.width) / READ.width, y: region!.y + (p.y * region!.height) / READ.height })),
      value,
    };

    if (panel) {
      const ctx = panel.getContext("2d");
      if (ctx && shown) drawPicture(ctx, { x: 0, y: 0, width: panel.width, height: panel.height }, shown);
      else ctx?.clearRect(0, 0, panel.width, panel.height);
    }
    if (view) {
      drawPatientView(view.ctx, {
        picture: shown,
        instruction: cameraMovementWords(target.movement, target.side),
        value: value ?? hold.best,
        status: hold.best !== null ? `Got it: ${hold.best}°. You can relax.` : points ? "Hold still at the end." : "Move so your whole leg is in the picture.",
      });
    }
    const other = target.side === "left" ? "right" : "left";
    set({
      value,
      held: hold.best,
      people: people.length,
      advice: !region
        ? "Can't see the patient yet. In Meet, pin their video so it is large in the tab you picked."
        : ((landmarks && personAt && pictureAdvice({ landmarks, frame: READ, box: personAt, view: cameraViewFor(target.movement) })) ??
          (result?.ok ? null : hiddenAdvice(target.side, !!landmarks && measurePose({ movement: target.movement, side: other, landmarks, frame: READ }).ok))),
    });
  }

  function openPatientView() {
    if (view && !view.win.closed) {
      view.win.focus();
      return;
    }
    const win = window.open("", "patient-view", "popup,width=960,height=640");
    const canvas = win?.document.createElement("canvas");
    const ctx = canvas?.getContext("2d");
    if (!win || !canvas || !ctx) {
      set({ patientView: "blocked" });
      return;
    }
    canvas.width = PATIENT_VIEW.width;
    canvas.height = PATIENT_VIEW.height;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The patient's video with the angle drawn on it");
    canvas.style.cssText = "display:block;width:100vw;height:100vh;object-fit:contain";
    win.document.title = PATIENT_VIEW_TITLE;
    win.document.documentElement.lang = "en";
    win.document.body.style.cssText = "margin:0;background:#0f172a;overflow:hidden";
    win.document.body.replaceChildren(canvas);
    view = { win, ctx };
    drawPatientView(ctx, { picture: null, instruction: "", value: null, status: "One moment…" });
    set({ patientView: "open" });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getState: () => state,
    start,
    stop: () => stop(),
    openPatientView,
    /** The movement and side the open step reads, or null on any other step. */
    setTarget(next: CallTarget | null) {
      if (next && target && next.movement === target.movement && next.side === target.side) return;
      target = next;
      hold = NO_HOLD;
      set({ value: null, held: null, advice: null });
    },
    setPanel(canvas: HTMLCanvasElement | null) {
      panel = canvas;
    },
    /** The held reading was used: the next hold is a new try. */
    take() {
      hold = takeHeld(hold);
      set({ held: null });
    },
    switchPerson() {
      following = nextPerson(people.map((p) => p.box), following, ownView);
      chosen = true;
      region = null; // looked for again at once, starting from them
      hold = NO_HOLD;
      set({ value: null, held: null });
    },
  };
}

export const CALL_OFF = OFF;
