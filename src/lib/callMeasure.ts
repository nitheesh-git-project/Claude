// Measuring on the call: the maths between the video call's tab, as the
// physiotherapist's laptop sees it, and the number in the step's reading box
// (docs/rules/clinical.md "Measuring on the call"). Dependency-free, so all of
// it is tested without a call (callMeasure.test.ts); the capture, the tracker
// and the drawing are src/components/therapist/assessment/call/.
//
// The angle itself is poseMeasure.ts, unchanged. What is new here is that the
// picture is a whole browser tab rather than one person's own camera: other
// people can be in it (the physiotherapist's own small tile), and once the
// patient view is presented the call shows that view back in the same tab.

import {
  HOLD_MS,
  MIN_VISIBILITY,
  POSE_POINTS,
  betterHeld,
  imageToolPoints,
  type FrameSize,
  type PoseLandmark,
  type Sample,
} from "@/lib/poseMeasure";

/** The movements offered on the call: the knee, bent and straightened, which
 *  are the same three points read from the side (owner, 24 Dec 2026). The
 *  engine reads every movement poseMeasure.ts does, so another joins by being
 *  listed here, after it has been tried on real pictures of it. */
export const CALL_MEASURE_MOVEMENTS: readonly string[] = ["knee_flexion", "knee_extension"];

/** Straightening: short of straight is a minus number, so the end of the range
 *  is the reading nearest to straight, not the one furthest from it. */
const straightens = (movement: string) => movement === "knee_extension";

export function callMeasures(movement: string | null | undefined): boolean {
  return !!movement && CALL_MEASURE_MOVEMENTS.includes(movement);
}

export type Box = { x: number; y: number; width: number; height: number };
type Spot = { x: number; y: number };

export const boxCentre = (b: Box): Spot => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const inside = (p: Spot, b: Box) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

/** The box round a person, in the picture's pixels; null when the tracker sees
 *  too little of them to say where they are. It goes round every point, sure
 *  or not: in a small tile the feet are the points it is least sure of, and a
 *  box that left them out would crop away the limb being measured. */
export function personBox(all: readonly PoseLandmark[], frame: FrameSize, sureOnly = false): Box | null {
  const points = all.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && (!sureOnly || (p.visibility ?? 1) >= MIN_VISIBILITY));
  if (points.filter((p) => (p.visibility ?? 1) >= MIN_VISIBILITY).length < 6) return null;
  const within = (v: number) => Math.max(0, Math.min(1, v));
  const xs = points.map((p) => within(p.x) * frame.width);
  const ys = points.map((p) => within(p.y) * frame.height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** How many ways there are to look for the patient: the whole tab, then its
 *  four corners, each a little over half of it. */
export const LOOKS = 5;

/**
 * The part of the tab for one look. The finder shrinks what it is given, so a
 * patient lying down in a small tile (presenting makes the tiles small) is a
 * few dots of the whole tab and a clear person in a corner of it.
 */
export function lookAt(look: number, frame: FrameSize): Box {
  const at = look % LOOKS;
  if (at === 0) return { x: 0, y: 0, width: frame.width, height: frame.height };
  const width = frame.width * 0.56;
  const height = frame.height * 0.56;
  return { x: at % 2 === 0 ? 0 : frame.width - width, y: at < 3 ? 0 : frame.height - height, width, height };
}

/** How far, as a share of the picture's width, a person may move between two
 *  frames and still be taken for the same person. */
const SAME_PERSON_SHARE = 0.12;

/**
 * Which of the people in the picture is the patient. The one being followed
 * stays followed while they are near where they were; otherwise the largest,
 * which on a one-to-one call is the patient (the physiotherapist's own tile
 * is the small one). Anyone inside `ownView` -- our patient view, shown back
 * by the call once it is presented -- is a picture of the patient's picture,
 * and is never picked.
 */
export function pickPerson(boxes: readonly (Box | null)[], frame: FrameSize, following: Spot | null, ownView: Box | null): number | null {
  const people = boxes.flatMap((box, index) => (box && !(ownView && inside(boxCentre(box), ownView)) ? [{ index, box }] : []));
  if (people.length === 0) return null;
  if (following) {
    const away = (b: Box) => Math.hypot(boxCentre(b).x - following.x, boxCentre(b).y - following.y);
    const nearest = people.reduce((a, b) => (away(b.box) < away(a.box) ? b : a));
    if (away(nearest.box) <= SAME_PERSON_SHARE * frame.width) return nearest.index;
  }
  const size = (b: Box) => b.width * b.height;
  return people.reduce((a, b) => (size(b.box) > size(a.box) ? b : a)).index;
}

/** Under this many of the tab's pixels, a body is too small to read well. */
const SMALL_PERSON_PX = 240;
const isSmall = (box: Box) => Math.max(box.width, box.height) < SMALL_PERSON_PX;

/** Someone the finder saw. `reads`: it has at least a hint of their limb.
 *  `large`: what it is sure of is large in the call. */
export type Seen = { box: Box; reads: boolean; large: boolean };

/** The finder's hint of a limb. In a small tile it is unsure of a patient's
 *  knee and ankle (0.15 to 0.7 when tried), but of a physiotherapist's, below
 *  the desk, it says next to nothing (under 0.07). The accurate tracker then
 *  decides, at its own MIN_VISIBILITY. */
const HINT = 0.12;

/** The same body with every hinted point counted as seen. */
export function hinted(landmarks: readonly PoseLandmark[]): PoseLandmark[] {
  return landmarks.map((p) => ({ ...p, visibility: (p.visibility ?? 1) >= HINT ? 1 : 0 }));
}

/** Whether what the finder is sure of is large in the call. */
export function isLarge(landmarks: readonly PoseLandmark[], frame: FrameSize): boolean {
  const box = personBox(landmarks, frame, true);
  return box !== null && !isSmall(box);
}

/** Everyone seen over several looks, each once: the corners overlap the whole
 *  tab and each other, so one person can turn up two or three times. */
export function onePerPerson(seen: readonly Seen[], frame: FrameSize): Seen[] {
  const people: Seen[] = [];
  for (const s of seen) {
    const c = boxCentre(s.box);
    const at = people.findIndex((p) => Math.hypot(boxCentre(p.box).x - c.x, boxCentre(p.box).y - c.y) < 0.06 * frame.width);
    if (at < 0) people.push(s);
    else if (s.reads && !people[at].reads) people[at] = s;
  }
  return people;
}

/**
 * The patient among everyone seen. Someone whose limb can be read comes before
 * anyone it cannot be read on: the physiotherapist at a desk shows no hip,
 * knee and ankle, however their tile compares in size. With no such person,
 * only someone large in the call will do (a patient too near their camera, to
 * be asked to move back): a small one is as likely the physiotherapist, and
 * nobody is better than the wrong person in the patient view. `chosen` is the
 * physiotherapist's own "Switch", which wins over all of that.
 */
export function pickPatient(seen: readonly Seen[], frame: FrameSize, following: Spot | null, ownView: Box | null, chosen = false): Box | null {
  const among = (people: readonly Seen[]) => {
    const boxes = people.map((p) => p.box);
    const at = pickPerson(boxes, frame, following, ownView);
    return at === null ? null : boxes[at];
  };
  if (chosen) return among(seen);
  return among(seen.filter((s) => s.reads)) ?? among(seen.filter((s) => s.large));
}

/** Everyone but the person at `spot`: someone who was followed and could not be
 *  measured, so the others are tried first. */
export function peopleBut(seen: readonly Seen[], spot: Spot | null, frame: FrameSize): Seen[] {
  if (!spot) return [...seen];
  return seen.filter(({ box }) => Math.hypot(boxCentre(box).x - spot.x, boxCentre(box).y - spot.y) > SAME_PERSON_SHARE * frame.width);
}

/** "Wrong person?": the next person, left to right, after the one followed. */
export function nextPerson(boxes: readonly (Box | null)[], following: Spot | null, ownView: Box | null): Spot | null {
  const spots = boxes
    .flatMap((box) => (box && !(ownView && inside(boxCentre(box), ownView)) ? [boxCentre(box)] : []))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (spots.length === 0) return null;
  if (!following) return spots[0];
  const away = (s: Spot) => Math.hypot(s.x - following.x, s.y - following.y);
  const at = spots.reduce((best, s, i) => (away(s) < away(spots[best]) ? i : best), 0);
  return spots[(at + 1) % spots.length];
}

/** The narrowest part of the tab to read: about a whole small tile. In one
 *  that small the finder is unsure where the body ends, and a tighter part cut
 *  the patient's legs off. */
const LEAST_REGION_SHARE = 0.3;

/**
 * The part of the tab to show: the patient with room around them, in the
 * shape of the view it is drawn into, and never past the tab's own edge. It
 * keeps the rest of the call (names, chat, the physiotherapist's own tile)
 * out of the picture the patient is shown.
 */
export function viewRegion(person: Box, frame: FrameSize, aspect: number): Box {
  const wantWidth = Math.max(person.width * 1.5, person.height * 1.4 * aspect, frame.width * LEAST_REGION_SHARE);
  const width = Math.min(wantWidth, frame.width, frame.height * aspect);
  const height = width / aspect;
  const c = boxCentre(person);
  const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));
  return { x: clamp(c.x - width / 2, frame.width - width), y: clamp(c.y - height / 2, frame.height - height), width, height };
}

/**
 * The part being read and shown, kept as it is while the patient is well
 * inside it: the tracker is steadiest on a picture that does not slide about,
 * and so is the person watching. It moves when they reach its edge, or have
 * become much smaller in it (the call's layout changed).
 */
export function keepRegion(current: Box | null, person: Box, frame: FrameSize, aspect: number): Box {
  const fresh = viewRegion(person, frame, aspect);
  if (!current || current.width > fresh.width * 1.8) return fresh;
  // Already as wide as the tab: there is no more room to give.
  const room = current.width >= frame.width ? 0 : 0.02 * current.width;
  const fits = (from: number, size: number, start: number, length: number, end: number) =>
    // An edge shared with the tab itself is not one to move away from.
    (from >= start + room || start <= 0) && (from + size <= start + length - room || start + length >= end - 1);
  const inX = fits(person.x, person.width, current.x, current.width, frame.width);
  const inY = fits(person.y, person.height, current.y, current.height, frame.height);
  return inX && inY ? current : fresh;
}

/** The shape of the picture that is read, shown and presented: wide, for a
 *  patient lying or sitting side-on. One number, because a picture drawn into
 *  another shape is stretched, and a stretched picture has other angles. */
export const PICTURE_ASPECT = 2;

/** The patient view's window title: the name to look for in Meet's picker. */
export const PATIENT_VIEW_TITLE = "Patient view";

/** The patient view's frame colour, and how thick it is as a share of the
 *  view's width. It is how the view is recognised when the call shows it back. */
export const VIEW_FRAME_RGB = [94, 234, 212] as const;
export const VIEW_FRAME_SHARE = 0.022;

/**
 * Our own patient view inside a (scaled-down) picture of the call's tab: the
 * box between two long level lines of the frame colour that start and end at
 * the same places. Null when it is not there. Returned in the small picture's
 * pixels.
 */
export function findOwnView(rgba: ArrayLike<number>, width: number, height: number): Box | null {
  const isFrame = (i: number) =>
    Math.abs(rgba[i] - VIEW_FRAME_RGB[0]) < 40 && Math.abs(rgba[i + 1] - VIEW_FRAME_RGB[1]) < 40 && Math.abs(rgba[i + 2] - VIEW_FRAME_RGB[2]) < 40;
  const lines: { y: number; x0: number; x1: number }[] = [];
  for (let y = 0; y < height; y += 1) {
    let start = -1;
    let best: { x0: number; x1: number } | null = null;
    for (let x = 0; x <= width; x += 1) {
      const on = x < width && isFrame((y * width + x) * 4);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (!best || x - 1 - start > best.x1 - best.x0) best = { x0: start, x1: x - 1 };
        start = -1;
      }
    }
    if (best && best.x1 - best.x0 >= width * 0.12) lines.push({ y, ...best });
  }
  if (lines.length < 2) return null;
  const top = lines[0];
  const slack = Math.max(2, width * 0.015);
  const match = lines.filter((l) => Math.abs(l.x0 - top.x0) <= slack && Math.abs(l.x1 - top.x1) <= slack);
  const bottom = match[match.length - 1];
  if (!bottom || bottom.y - top.y < (top.x1 - top.x0) * 0.25) return null;
  return { x: top.x0, y: top.y, width: top.x1 - top.x0, height: bottom.y - top.y };
}

/** What the live number is doing: the last few readings, the best one held,
 *  and - after one is used - the reading to move away from before the next
 *  hold counts, so one hold is not offered twice. */
export type HoldState = { samples: readonly CallSample[]; best: number | null; leaving: number | null };
/** A reading, and where the body was: the points that must keep still for it
 *  to be a hold, and the limb's own length to judge that by. */
export type CallSample = Sample & { body?: Body | null };
export type Body = { points: readonly Spot[]; limb: number };
export const NO_HOLD: HoldState = { samples: [], best: null, leaving: null };

/** A hold on the call needs this many readings in it. On a slow computer a
 *  second and a half can hold three, and three that happen to agree are not a
 *  person holding still: there the hold is timed over for longer instead. */
const HOLD_READINGS = 6;
const SLOW_HOLD_MS = 4000;
/** How far apart a hold's readings may lie. Wider than the patient's own
 *  camera (HOLD_TOLERANCE): a call's video is softer, and its numbers wobble. */
const CALL_HOLD_DEGREES = 4;
/** How far a point of the body may move during a hold, as a share of the limb.
 *  A patient who leans or reaches drags the tracker's knee off their own knee
 *  while the leg lies still. On a real clip of a leg bent about 10 degrees,
 *  read four ways, the highest hold was 14 to 18 without these two limits on
 *  three of them, and 8 to 12 with them. */
const BODY_STILL_SHARE = 0.18;
/** Losing sight for less than this is a blink (one missed picture on a slow
 *  computer), not the end of the hold. */
const BLINK_MS = 1000;

/** The shoulder and the limb's own points, in the tab's pixels: `region` is the
 *  part of the tab the landmarks were read in. Null when they are not seen. */
export function bodyOf(input: { movement: string; side: "left" | "right"; landmarks: readonly PoseLandmark[]; region: Box }): Body | null {
  const { movement, side, landmarks, region } = input;
  const limb = imageToolPoints({ movement, side, landmarks, frame: region });
  const shoulder = landmarks[POSE_POINTS[`${side}_shoulder`]];
  if (!limb || limb.length < 2 || !shoulder) return null;
  const points = [...limb, { x: shoulder.x * region.width, y: shoulder.y * region.height }].map((p) => ({ x: p.x + region.x, y: p.y + region.y }));
  return { points, limb: Math.hypot(limb[0].x - limb[1].x, limb[0].y - limb[1].y) };
}

/** Whether the body kept still over these readings. The outermost place on each
 *  side is set aside, like the outermost readings. */
function keptStill(hold: readonly CallSample[]): boolean {
  const bodies = hold.flatMap((s) => (s.body ? [s.body] : []));
  if (bodies.length < HOLD_READINGS) return true; // Nothing to judge it by.
  const limbs = bodies.map((b) => b.limb).sort((a, b) => a - b);
  const allowed = BODY_STILL_SHARE * limbs[Math.floor(limbs.length / 2)];
  const spread = (values: number[]) => {
    const inner = values.sort((a, b) => a - b).slice(1, -1);
    return inner[inner.length - 1] - inner[0];
  };
  return bodies[0].points.every((_, i) => Math.hypot(spread(bodies.map((b) => b.points[i].x)), spread(bodies.map((b) => b.points[i].y))) <= allowed);
}

/** The number held just now, or null. The highest and the lowest reading are
 *  set aside, so one stray picture does not spoil a real hold. */
function heldOnCall(samples: readonly CallSample[], nowMs: number): number | null {
  const lately = samples.filter((s) => s.atMs >= nowMs - HOLD_MS);
  const hold = lately.length >= HOLD_READINGS ? lately : samples.filter((s) => s.atMs >= nowMs - SLOW_HOLD_MS).slice(-HOLD_READINGS);
  if (hold.length < HOLD_READINGS || nowMs - hold[0].atMs < HOLD_MS * 0.8) return null;
  const values = hold.map((s) => s.value).sort((x, y) => x - y).slice(1, -1);
  if (values[values.length - 1] - values[0] > CALL_HOLD_DEGREES || !keptStill(hold)) return null;
  return Math.round(values[Math.floor(values.length / 2)]);
}

/** Moving this far from a used reading starts the next try. */
export const NEXT_TRY_DEGREES = 10;

export function addReading(state: HoldState, value: number | null, nowMs: number, movement = "knee_flexion", body: Body | null = null): HoldState {
  if (value === null) {
    const last = state.samples[state.samples.length - 1];
    return !last || nowMs - last.atMs < BLINK_MS ? state : { ...state, samples: [] };
  }
  const samples = [...state.samples.filter((s) => s.atMs >= nowMs - SLOW_HOLD_MS), { atMs: nowMs, value, body }];
  if (state.leaving !== null) {
    if (Math.abs(value - state.leaving) <= NEXT_TRY_DEGREES) return { ...state, samples };
    return { samples: [{ atMs: nowMs, value, body }], best: null, leaving: null };
  }
  const held = heldOnCall(samples, nowMs);
  if (held === null) return { ...state, samples };
  const best = straightens(movement) ? Math.max(state.best ?? held, held) : betterHeld(state.best, held);
  return { ...state, samples, best };
}

/** The physiotherapist asked for the next reading: it starts clean. After a
 *  bend it waits until they have moved away from the one just used. A knee that
 *  is straightening has only a few degrees to move, so there it does not. */
export function nextTry(used: number, movement: string): HoldState {
  return { samples: [], best: null, leaving: straightens(movement) ? null : used };
}

/** The number to show: the middle of the last third of a second, or of the last
 *  three readings on a slow computer, so it does not flicker and does not lag
 *  behind the lines either. */
export function steadyValue(state: HoldState): number | null {
  const newest = state.samples[state.samples.length - 1]?.atMs ?? 0;
  const near = state.samples.filter((s) => s.atMs >= newest - 300);
  const last = (near.length >= 3 ? near : state.samples.filter((s) => s.atMs >= newest - 1500).slice(-3)).map((s) => s.value).sort((a, b) => a - b);
  return last.length === 0 ? null : last[Math.floor(last.length / 2)];
}

/** The ways to run the accurate tracker, best first, and how long a picture may
 *  take before the next is tried. A laptop with an ordinary graphics chip stays
 *  on the first; one whose browser only imitates a chip is far quicker on the
 *  processor. The middle model is the last resort, for an old computer: on the
 *  clip above it read 16 to 26 degrees where the accurate one kept to 6 to 9, so
 *  the accurate one is kept while it can still take a hold's six readings in
 *  time. The panel says when it could not be (`rough`). */
export const READERS = [
  { model: "heavy", on: "GPU", slowMs: 220 },
  { model: "heavy", on: "CPU", slowMs: 650 },
  { model: "full", on: "CPU", slowMs: Infinity },
] as const;

const STUCK_READ_MS = 900;

/** Whether pictures after the first take so long that nothing else on the page
 *  gets a turn. One is a hiccup (a call starting to share, say) and does not
 *  cost the accurate tracker; two are how this computer is. */
export function isStuck(tookMs: readonly number[]): boolean {
  return tookMs.slice(1).filter((ms) => ms > STUCK_READ_MS).length >= 2;
}

/** Whether the browser's graphics chip is an imitation, by its own name: a
 *  computer with none, or with its graphics turned off. Unknown is not. */
export function imitatesChip(renderer: string | null): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer ?? "");
}

/** Whether the tracker in use is slower than `slowMs`, from how long its last pictures
 *  took. The first is its own warming up, and says nothing by itself. */
export function readsTooSlowly(tookMs: readonly number[], slowMs: number): boolean {
  const warm = tookMs.slice(1);
  if (isStuck(tookMs)) return true;
  if (warm.length < 4) return false;
  const sorted = [...warm].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] > slowMs;
}

/**
 * The one thing that would make the reading better, or null. Too small in the
 * call first (nothing else can be judged), then a body facing the camera when
 * a bend is read from the side: from the front a bent knee looks straighter
 * than it is.
 */
export function pictureAdvice(input: { landmarks: readonly PoseLandmark[]; frame: FrameSize; box: Box; view: "side" | "front" | null }): string | null {
  const { landmarks, frame, box, view } = input;
  if (isSmall(box)) return "The patient is small in the call. In Meet, pin their video to make it bigger.";
  if (view !== "side") return null;
  const at = (i: number) => {
    const p = landmarks[i];
    return p && (p.visibility ?? 1) >= MIN_VISIBILITY ? { x: p.x * frame.width, y: p.y * frame.height } : null;
  };
  const ls = at(POSE_POINTS.left_shoulder);
  const rs = at(POSE_POINTS.right_shoulder);
  const lh = at(POSE_POINTS.left_hip);
  const rh = at(POSE_POINTS.right_hip);
  if (!ls || !rs || !lh || !rh) return null;
  const across = (Math.hypot(ls.x - rs.x, ls.y - rs.y) + Math.hypot(lh.x - rh.x, lh.y - rh.y)) / 2;
  const trunk = Math.hypot((ls.x + rs.x - lh.x - rh.x) / 2, (ls.y + rs.y - lh.y - rh.y) / 2);
  if (trunk <= 0 || across / trunk < 0.5) return null;
  return "Ask them to turn side-on. From the front the bend reads too small.";
}

/**
 * What to say when the limb could not be read. Side-on, one leg hides the
 * other: when the other side reads and this one does not, the patient is
 * lying or sitting the wrong way round, and "move back" would not help.
 */
export function hiddenAdvice(side: "left" | "right", otherSideReads: boolean): string {
  return otherSideReads
    ? `Their ${side} leg is hidden behind the other one. Ask them to turn round, so the ${side} leg is nearer the camera.`
    : "The hip, knee and ankle need to be in the picture. Ask them to move back.";
}

/** Why the call's picture did not arrive, in words the physiotherapist can
 *  act on; null when they closed the picker, which is not a problem. */
export function captureProblem(errorName: string | null | undefined, message = ""): string | null {
  if (errorName === "NotAllowedError") {
    return /system|policy/i.test(message)
      ? "Your computer is blocking screen sharing for this browser. Allow it in the computer's privacy settings, then try again."
      : null;
  }
  return "Couldn't read the call's picture. Press Measure on the call and pick the Google Meet tab again.";
}
