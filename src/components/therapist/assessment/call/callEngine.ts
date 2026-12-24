"use client";

import { loadPoseTracker, type PoseTracker } from "@/components/camera/poseTracker";
import { drawPicture, type CallPicture } from "@/components/therapist/assessment/call/drawCall";
import {
  LOOKS,
  NO_HOLD,
  READERS,
  PATIENT_VIEW_TITLE,
  PICTURE_ASPECT,
  addReading,
  boxCentre,
  captureProblem,
  findOwnView,
  imitatesChip,
  isStuck,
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
  bodyOf,
  nextTry,
  readsTooSlowly,
  steadyValue,
  type Box,
  type HoldState,
  type Seen,
} from "@/lib/callMeasure";
import type { Pt } from "@/lib/angleMeasure";
import { cameraViewFor, imageToolPoints, measurePose, type PoseLandmark, type Side } from "@/lib/poseMeasure";

// Reads the video call's tab on the physiotherapist's own computer and works
// out the angle (docs/rules/clinical.md "Measuring on the call"). The picture
// is drawn on this computer and nowhere else: this file makes no request, and
// nothing of the picture is kept. One engine per open cockpit, so the tab is
// picked once for the whole check and carries on from step to step.

export type CallTarget = { movement: string; side: Side };
/** The very picture a held reading was read from, with its points in the
 *  picture's own pixels, for the physiotherapist to check. It stays in this
 *  computer's memory until the next reading, step or Stop. */
export type CallShot = { value: number; picture: HTMLCanvasElement; points: readonly Pt[] };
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
  /** A limb is being read and drawn just now: the patient view shows their
   *  own picture instead of the step's drawing. */
  measuring: boolean;
  /** The limb's lines are on it (false: it can't be seen well enough). */
  reading: boolean;
  /** The reading the physiotherapist just took, until the limb moves on: only
   *  then is the patient told to relax. A leg lying still before the bend
   *  holds as well as one at the end of it. */
  taken: number | null;
  /** The picture of the reading just used, up to be checked. */
  checking: CallShot | null;
  /** This computer is too slow for the accurate tracker. */
  rough: boolean;
};

const OFF: CallState = { phase: "off", problem: null, value: null, held: null, advice: null, people: 0, patientView: "closed", measuring: false, reading: false, taken: null, checking: null, rough: false };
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
/** Losing the patient for less than this keeps their picture up in the patient
 *  view, so it does not flip between two layouts while they are found again. */
const KEEP_PICTURE_MS = 2500;
/** "Got it" stays up at least this long, though they relax at once. */
const SAY_GOT_IT_MS = 4000;
const SMALL = { width: 320, height: 180 };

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
  let rough = false;
  let took: number[] = [];
  let swapping = false;
  /** When a reading was last taken. */
  let tookAt = -Infinity;
  let look = 0;
  let looking: CanvasRenderingContext2D | null = null;
  let findAt = 0;
  let personAt: Box | null = null;
  let reading: CanvasRenderingContext2D | null = null;
  let clock: Ticker | null = null;
  let hold: HoldState = NO_HOLD;
  /** The picture of the best hold so far: only a hold with one is offered. */
  let shot: (CallShot & { of: number }) | null = null;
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
  let view: Window | null = null;
  let viewPicture: HTMLCanvasElement | null = null;
  let lastShown: CallPicture | null = null;
  let shownAt = -Infinity;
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
        rough = READERS[i].model !== "heavy";
        took = [];
        return loaded;
      } catch (err) {
        if (i >= READERS.length - 1) throw err;
      }
    }
  }

  /** Where to begin in READERS: past the graphics chip when the browser only
   *  imitates one, which takes seconds a picture. */
  function firstReader(): number {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const chip = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return imitatesChip(chip) ? READERS.findIndex((r) => r.on === "CPU") : 0;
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
    lastShown = null;
    shownAt = -Infinity;
    findAt = 0;
    look = 0;
    personAt = null;
    hold = NO_HOLD;
    shot = null;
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
    // The patient view stays: it follows the whole check, measured or not.
    set({ ...OFF, problem, patientView: state.patientView });
  }

  function closePatientView() {
    view?.close();
    view = null;
    viewPicture = null;
    set({ patientView: "closed" });
  }

  async function start() {
    if (state.phase !== "off") return;
    const mine = ++attempt;
    set({ ...OFF, phase: "starting", patientView: state.patientView });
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
      if (mine === attempt) set({ ...OFF, problem: captureProblem(e?.name, e?.message), patientView: state.patientView });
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
      const both = await Promise.allSettled([loadPoseTracker({ people: PEOPLE, on: "CPU" }), loadReader(firstReader())]);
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

  function drawForPatient() {
    const ctx = viewPicture?.getContext("2d");
    if (ctx && viewPicture && lastShown) drawPicture(ctx, { x: 0, y: 0, width: viewPicture.width, height: viewPicture.height }, lastShown);
  }

  function tick() {
    if (!video || !finder || !reader || video.readyState < 2 || video.videoWidth === 0) return;
    if (!target) return; // Another step is open: nothing is read.
    // Seconds a picture would hold up the quicker way it is waiting for.
    if (swapping && isStuck(took)) return;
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
          if (readsTooSlowly(took, READERS[readerAt]?.slowMs ?? Infinity)) void quickerReader();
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
    const points = landmarks && result?.ok ? imageToolPoints({ ...target, landmarks, frame: READ }) : null;
    const read = result?.ok ? result.value : null;
    hold = addReading(hold, read, now, target.movement, landmarks && region && result?.ok ? bodyOf({ ...target, landmarks, region }) : null);
    const value = steadyValue(hold);
    // Offered as one: a picture from the hold, and the number its own dots give.
    if (hold.best !== null && hold.best !== shot?.of && read !== null && Math.abs(read - hold.best) <= 1 && points && reading) {
      const picture = document.createElement("canvas");
      picture.width = READ.width;
      picture.height = READ.height;
      picture.getContext("2d")?.drawImage(reading.canvas, 0, 0);
      shot = { of: hold.best, value: read, picture, points };
    }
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
    if (shown) {
      lastShown = shown;
      shownAt = now;
      drawForPatient();
    }
    const other = target.side === "left" ? "right" : "left";
    set({
      value,
      held: state.checking ? null : (shot?.value ?? null),
      rough,
      people: people.length,
      measuring: now - shownAt < KEEP_PICTURE_MS,
      reading: points !== null,
      taken: state.checking?.value ?? hold.leaving ?? (now - tookAt < SAY_GOT_IT_MS ? state.taken : null),
      advice: !region
        ? "Can't see the patient yet. In Meet, pin their video so it is large in the tab you picked."
        : ((landmarks && personAt && pictureAdvice({ landmarks, frame: READ, box: personAt, view: cameraViewFor(target.movement) })) ??
          (result?.ok ? null : hiddenAdvice(target.side, !!landmarks && measurePose({ movement: target.movement, side: other, landmarks, frame: READ }).ok))),
    });
  }

  /** The window the patient is shown. What is in it is PatientView.tsx's. */
  function openPatientView() {
    if (view && !view.closed) {
      view.focus();
      return;
    }
    const win = window.open("", "patient-view", "popup,width=960,height=720");
    if (!win) {
      set({ patientView: "blocked" });
      return;
    }
    win.document.title = PATIENT_VIEW_TITLE;
    win.document.documentElement.lang = "en";
    // Its own words only, so it needs the page's styles and nothing else.
    win.document.documentElement.className = document.documentElement.className;
    win.document.head.replaceChildren(
      win.document.head.querySelector("title")!,
      ...[...document.head.querySelectorAll('link[rel="stylesheet"], style')].map((el) => win.document.importNode(el, true))
    );
    win.document.body.className = document.body.className;
    win.document.body.style.cssText = "margin:0;background:#0f172a;overflow:hidden";
    win.document.body.replaceChildren();
    // Closed by hand: say so at once, measured or not.
    win.addEventListener("pagehide", () => {
      if (view !== win) return;
      view = null;
      viewPicture = null;
      set({ patientView: "closed" });
    });
    view = win;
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
    /** The cockpit is closing: let go of everything. */
    close() {
      stop();
      closePatientView();
    },
    openPatientView,
    closePatientView,
    patientWindow: () => view,
    setPatientPicture(canvas: HTMLCanvasElement | null) {
      viewPicture = canvas;
      drawForPatient(); // at once: never an empty box until the next reading
    },
    /** The movement and side the open step reads, or null on any other step. */
    setTarget(next: CallTarget | null) {
      if (next && target && next.movement === target.movement && next.side === target.side) return;
      target = next;
      hold = NO_HOLD;
      shot = null;
      set({ value: null, held: null, taken: null, checking: null, advice: null, ...(next ? {} : { measuring: false, reading: false }) });
    },
    setPanel(canvas: HTMLCanvasElement | null) {
      panel = canvas;
    },
    /** The held reading was used: its picture stays up to be checked. */
    take() {
      if (!shot) return;
      tookAt = performance.now();
      set({ held: null, taken: shot.value, checking: shot });
      shot = null;
      hold = NO_HOLD;
    },
    /** The next hold is a new try. */
    again() {
      if (!state.checking || !target) return;
      hold = nextTry(state.checking.value, target.movement);
      shot = null;
      set({ checking: null, taken: hold.leaving });
    },
    switchPerson() {
      following = nextPerson(people.map((p) => p.box), following, ownView);
      chosen = true;
      region = null; // looked for again at once, starting from them
      hold = NO_HOLD;
      shot = null;
      set({ value: null, held: null, taken: null });
    },
  };
}

export const CALL_OFF = OFF;
