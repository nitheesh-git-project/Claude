import type { ReactNode } from "react";

// The person in every exercise and position picture: one body with fixed
// proportions, placed by its joints' angles, so a leg is the same length in
// every picture and a new picture is a few numbers. Flat colours on a light
// tile (PersonPicture), the same on the patient's dark screen, a phone and the
// dashboards. The start of a movement is a grey shadow, the end is in colour,
// and an orange arrow says which way.
//
// Coordinates: the floor is y 0 and up is negative; `Set` places and sizes a
// scene. Angles are absolute, in degrees: 0 points down, 90 right, 180 up,
// -90 left. A side view faces right unless `flip`.

export type Pt = readonly [number, number];
/** Two absolute angles (upper part, lower part); or a place for the hand or
 *  ankle to reach, where `out` picks the side the knee or elbow bends to; or
 *  both places given, for a limb that points towards or away from us. */
export type Limb = readonly [number, number, number?] | { to: Pt; out?: 1 | -1 } | { via: Pt; to: Pt };
export type PersonProps = {
  view?: "side" | "front" | "back";
  hip: Pt;
  /** From the hip to the shoulders. */
  trunk?: number;
  /** From the shoulders to the head; follows the trunk unless given. */
  head?: number;
  /** The near arm and leg first in a side view, the picture's left in a front view. */
  arms?: readonly [Limb, Limb];
  legs?: readonly [Limb, Limb];
  feet?: readonly [number | null, number | null];
  hands?: readonly [number | null, number | null];
  /** The other way round: facing left when upright, face down when lying. */
  flip?: boolean;
  /** Bare feet, as on a mat. */
  bare?: boolean;
  /** How far the back is rounded (or, negative, arched). */
  curve?: number;
  /** A front view's face turned to one side, -1 to 1. */
  look?: number;
  /** Turns the face without moving the head (a nod), in degrees. */
  nod?: number;
  eyesShut?: boolean;
  /** Shoulders lifted this far towards the ears. */
  shrug?: number;
  /** Arms drawn behind the head, so a raised arm does not hide the face. */
  armsBehind?: boolean;
  /** The start of the movement: a plain shadow. */
  ghost?: boolean;
  who?: "patient" | "helper" | "child" | "baby";
};

export const COLOR = {
  tile: "#edf6f7",
  floor: "#cfdfe3",
  ghost: "#b4c4cb",
  arrow: "#e2500b",
  wood: "#cda57c",
  woodDark: "#a67c52",
  wall: "#bccbd2",
  mat: "#7fa9d6",
  cloth: "#8b5cf6",
  toy: "#f5b301",
  metal: "#64748b",
  white: "#ffffff",
} as const;

const SKIN = { near: "#c98d62", far: "#a9714a" };
const HAIR = "#33241c";
const CLOTHES = {
  patient: { top: "#0f9488", topFar: "#0b6e66", legs: "#2f4a73", legsFar: "#223757", shoe: "#1c2739" },
  helper: { top: "#8f7cc9", topFar: "#6f5dab", legs: "#5b6675", legsFar: "#454f5c", shoe: "#1c2739" },
  child: { top: "#e0567a", topFar: "#b63e5f", legs: "#2f4a73", legsFar: "#223757", shoe: "#1c2739" },
  baby: { top: "#e0567a", topFar: "#b63e5f", legs: "#e0567a", legsFar: "#b63e5f", shoe: "#c98d62" },
} as const;
/** A child's head is large for the body, a baby's larger still. */
const BUILD = { patient: [1, 1, 1], helper: [1, 1, 1], child: [1.16, 0.84, 0.82], baby: [1.18, 0.74, 0.56] } as const;

/** Lengths of the body's parts; an adult stands 139 tall. */
export const BODY = { trunk: 44, thigh: 32, shin: 31, ankle: 5, arm: 23, forearm: 21 } as const;
/** The hip's height when standing, sitting on a chair, and lying down. */
export const STAND = -(BODY.thigh + BODY.shin + BODY.ankle);
export const SIT = -(BODY.shin + BODY.ankle);
export const LIE = -9.5;
export const CHILD_STAND = -((BODY.thigh + BODY.shin) * 0.82 + BODY.ankle);

const rad = (deg: number) => (deg * Math.PI) / 180;
export const dir = (deg: number): Pt => [Math.sin(rad(deg)), Math.cos(rad(deg))];
export const go = (from: Pt, deg: number, by: number): Pt => [from[0] + dir(deg)[0] * by, from[1] + dir(deg)[1] * by];
const angleOf = (from: Pt, to: Pt) => (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI;
const n = (v: number) => Math.round(v * 100) / 100;

/** A rounded shape from one place to another, a different thickness at each end. */
export function taper(p: Pt, r1: number, q: Pt, r2: number): string {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (d <= Math.abs(r1 - r2) + 0.01) {
    const [c, r] = r1 > r2 ? [p, r1] : [q, r2];
    return `M${n(c[0] - r)} ${n(c[1])}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  }
  const along = Math.atan2(q[1] - p[1], q[0] - p[0]);
  const lean = Math.acos((r1 - r2) / d);
  const at = (c: Pt, r: number, a: number) => `${n(c[0] + r * Math.cos(a))} ${n(c[1] + r * Math.sin(a))}`;
  const wide = r1 > r2 ? 1 : 0;
  return `M${at(p, r1, along + lean)}A${r1} ${r1} 0 ${wide} 1 ${at(p, r1, along - lean)}L${at(q, r2, along - lean)}A${r2} ${r2} 0 ${1 - wide} 1 ${at(q, r2, along + lean)}Z`;
}

/** The knee or elbow, the ankle or wrist, and the way the lower part points. */
function reach(start: Pt, limb: Limb, l1: number, l2: number): { mid: Pt; end: Pt; lower: number } {
  if ("via" in limb) return { mid: limb.via, end: limb.to, lower: angleOf(limb.via, limb.to) };
  if (!("to" in limb)) {
    const mid = go(start, limb[0], l1);
    return { mid, end: go(mid, limb[1], l2 * (limb[2] ?? 1)), lower: limb[1] };
  }
  const [dx, dy] = [limb.to[0] - start[0], limb.to[1] - start[1]];
  const far = Math.hypot(dx, dy) || 0.01;
  const d = Math.min(Math.max(far, Math.abs(l1 - l2) + 0.5), l1 + l2 - 0.05);
  const [ux, uy] = [dx / far, dy / far];
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * (limb.out ?? 1);
  const mid: Pt = [start[0] + ux * a + uy * h, start[1] + uy * a - ux * h];
  const end: Pt = [start[0] + ux * d, start[1] + uy * d];
  return { mid, end, lower: angleOf(mid, end) };
}

type Joint = ReturnType<typeof reach> & { top: Pt };

/** Where every joint of a pose is, so a stick, a ball or a band can be drawn in the hand. */
export function jointsOf(p: PersonProps) {
  const { view = "side", hip, trunk = 180, flip = false, who = "patient" } = p;
  const side = view === "side";
  const [, tall, limb] = BUILD[who];
  const up = dir(trunk);
  /** The way the chest faces (side view), or the picture's right (front view). */
  const front: Pt = flip ? [up[1], -up[0]] : [-up[1], up[0]];
  const place = (from: Pt, u: number, f: number): Pt => [from[0] + up[0] * u + front[0] * f, from[1] + up[1] * u + front[1] * f];
  const neck = go(hip, trunk, BODY.trunk * tall);
  const legs = p.legs ?? (side ? ([[2, 0], [-3, -1]] as const) : ([[-3, 0], [3, 0]] as const));
  const arms = p.arms ?? (side ? ([[4, 10], [-2, 6]] as const) : ([[-12, -4], [12, 4]] as const));
  const leg = (i: 0 | 1): Joint => {
    const top = side ? hip : place(hip, 0, i ? 5.8 : -5.8);
    return { top, ...reach(top, legs[i], BODY.thigh * limb, BODY.shin * limb) };
  };
  const arm = (i: 0 | 1): Joint => {
    const lift = (p.shrug ?? 0) - 4;
    const top = side ? place(neck, lift, 0) : place(neck, lift, i ? 12.6 : -12.6);
    return { top, ...reach(top, arms[i], BODY.arm * limb, BODY.forearm * limb) };
  };
  return { up, front, place, neck, tall, legs: [leg(0), leg(1)] as const, arms: [arm(0), arm(1)] as const };
}

/** The hand's own place: a little past the wrist. */
export function handOf(p: PersonProps, i: 0 | 1 = 0): Pt {
  const a = jointsOf(p).arms[i];
  return go(a.end, p.hands?.[i] ?? a.lower, 5);
}

/** A pose part of the way from one to another. */
export function mixPose(a: PersonProps, b: PersonProps, t: number): PersonProps {
  const num = (x: number, y: number) => x + (y - x) * t;
  const pt = (x: Pt, y: Pt): Pt => [num(x[0], y[0]), num(x[1], y[1])];
  const [ja, jb] = [jointsOf(a), jointsOf(b)];
  const limb = (x: Limb | undefined, y: Limb | undefined, i: Joint, j: Joint): Limb => {
    if (x && y && "via" in x && "via" in y) return { via: pt(x.via, y.via), to: pt(x.to, y.to) };
    if (x && y && "to" in x && "to" in y && !("via" in x) && !("via" in y) && (x.out ?? 1) === (y.out ?? 1)) return { to: pt(x.to, y.to), out: x.out };
    // Placed by the hand or foot in both, the elbow or knee on different sides: keep it where it is placed.
    if ((x && "via" in x) || (y && "via" in y) || (x && y && "to" in x && "to" in y)) return { via: pt(i.mid, j.mid), to: pt(i.end, j.end) };
    // The short way round, unless both were written as angles.
    const near = (p1: number, q: number) => p1 + ((((q - p1) % 360) + 540) % 360) - 180;
    const written = Array.isArray(x) && Array.isArray(y);
    const [u1, u2] = [angleOf(i.top, i.mid), angleOf(j.top, j.mid)];
    return written ? [num(x[0], y[0]), num(x[1], y[1]), num(x[2] ?? 1, y[2] ?? 1)] : [num(u1, near(u1, u2)), num(i.lower, near(i.lower, j.lower))];
  };
  const turned = (x: readonly [number | null, number | null] | undefined, y: typeof x, from: readonly [Joint, Joint], to: readonly [Joint, Joint], add: number) =>
    x || y ? ([0, 1].map((i) => num(x?.[i] ?? from[i].lower + add, y?.[i] ?? to[i].lower + add)) as [number, number]) : undefined;
  const turn = (p: PersonProps) => (p.flip ? -90 : 90);
  return {
    ...b,
    hip: pt(a.hip, b.hip),
    trunk: num(a.trunk ?? 180, b.trunk ?? 180),
    head: num(a.head ?? a.trunk ?? 180, b.head ?? b.trunk ?? 180),
    arms: [limb(a.arms?.[0], b.arms?.[0], ja.arms[0], jb.arms[0]), limb(a.arms?.[1], b.arms?.[1], ja.arms[1], jb.arms[1])],
    legs: [limb(a.legs?.[0], b.legs?.[0], ja.legs[0], jb.legs[0]), limb(a.legs?.[1], b.legs?.[1], ja.legs[1], jb.legs[1])],
    feet: (b.view ?? "side") === "side" ? turned(a.feet, b.feet, ja.legs, jb.legs, turn(b)) : b.feet,
    hands: turned(a.hands, b.hands, ja.arms, jb.arms, 0),
    curve: num(a.curve ?? 0, b.curve ?? 0),
    look: num(a.look ?? 0, b.look ?? 0),
    nod: num(a.nod ?? 0, b.nod ?? 0),
    shrug: num(a.shrug ?? 0, b.shrug ?? 0),
  };
}

export default function Person(p: PersonProps) {
  const { view = "side", hip, trunk = 180, flip = false, ghost = false, who = "patient", curve = 0 } = p;
  const side = view === "side";
  const c = CLOTHES[who];
  const big = BUILD[who][0];
  const paint = (color: string) => (ghost ? COLOR.ghost : color);
  // A thin edge in the tile's colour keeps an arm readable over the body.
  const edge = ghost ? {} : ({ stroke: COLOR.tile, strokeWidth: 1.5, paintOrder: "stroke" } as const);
  const { place, neck, tall, legs, arms } = jointsOf(p);
  const turn = flip ? -90 : 90;

  const leg = (i: 0 | 1) => {
    const { top, mid, end, lower } = legs[i];
    const far = side && i === 1;
    const cloth = paint(far ? c.legsFar : c.legs);
    const given = p.feet?.[i];
    const foot = given ?? (side ? lower + turn : i ? 24 : -24);
    const f = dir(foot);
    // The sole is on the side of the foot the shin does not come from.
    const shin = dir(lower);
    const dot = shin[0] * f[0] + shin[1] * f[1];
    const s: Pt = [shin[0] - dot * f[0], shin[1] - dot * f[1]];
    const sl = Math.hypot(s[0], s[1]) || 1;
    const sole = (along: number, down: number): Pt => [end[0] + f[0] * along + (s[0] / sl) * down, end[1] + f[1] * along + (s[1] / sl) * down];
    const shoe = paint(p.bare ? (far ? SKIN.far : SKIN.near) : c.shoe);
    return (
      <g>
        <path d={side || given != null ? taper(sole(-1.5, 1), 3.9, sole(10.5, 2.1), 2.8) : taper(end, 4.2, go(end, foot, 3), 4.6)} fill={shoe} {...edge} />
        <path d={taper(mid, 6, end, 4)} fill={cloth} {...edge} />
        <path d={taper(top, side ? 8.6 : 7.4, mid, 6.1)} fill={cloth} {...edge} />
        <path d={taper(mid, 5.6, end, 3.7)} fill={cloth} />
      </g>
    );
  };

  const arm = (i: 0 | 1) => {
    const { top, mid, end, lower } = arms[i];
    const far = side && i === 1;
    const skin = paint(far ? SKIN.far : SKIN.near);
    const cuff: Pt = [top[0] + (mid[0] - top[0]) * 0.62, top[1] + (mid[1] - top[1]) * 0.62];
    return (
      <g>
        <path d={taper(end, 3, go(end, p.hands?.[i] ?? lower, 6), 2.7)} fill={skin} {...edge} />
        <path d={taper(mid, 3.7, end, 2.9)} fill={skin} {...edge} />
        <path d={taper(top, 4.4, mid, 3.8)} fill={skin} {...edge} />
        <path d={taper(mid, 3.6, end, 2.8)} fill={skin} />
        <path d={taper(top, 5.6, cuff, 5)} fill={paint(far ? c.topFar : c.top)} />
      </g>
    );
  };

  const headShape = () => {
    const towards = p.head ?? trunk;
    const mid = go(neck, towards, 5 + 11 * big);
    const tilt = towards + (flip ? -1 : 1) * (p.nod ?? 0);
    const crown = dir(tilt);
    const face: Pt = flip ? [crown[1], -crown[0]] : [-crown[1], crown[0]];
    const at = (f: number, u: number): Pt => [mid[0] + (face[0] * f + crown[0] * u) * big, mid[1] + (face[1] * f + crown[1] * u) * big];
    const dot = (q: Pt, r: number, fill: string) => <circle cx={n(q[0])} cy={n(q[1])} r={n(r * big)} fill={fill} />;
    const line = (a: Pt, b: Pt, by: Pt) => `M${n(a[0])} ${n(a[1])}Q${n(by[0])} ${n(by[1])} ${n(b[0])} ${n(b[1])}`;
    const skin = paint(SKIN.near);
    const look = (p.look ?? 0) * 4.6;
    return (
      <g>
        <path d={taper(place(neck, -3, 0), 4.4, go(neck, towards, 9), 4)} fill={paint(SKIN.far)} />
        {ghost || view === "back" ? (
          dot(mid, 10.6, paint(HAIR))
        ) : side ? (
          <>
            {dot(mid, 10.9, HAIR)}
            {dot(at(2.4, -2), 9, skin)}
            <path d={taper(at(9.6, -0.4), 1.6, at(11.6, -2.2), 1.5)} fill={skin} />
            {dot(at(-1.6, -2), 2.3, SKIN.far)}
            {p.eyesShut ? <path d={line(at(5.4, 1), at(8.4, 1), at(6.9, -0.6))} stroke={HAIR} strokeWidth="1.3" fill="none" strokeLinecap="round" /> : dot(at(7, 0.9), 1.25, HAIR)}
            <path d={line(at(5.8, -6.4), at(9, -5.8), at(7.6, -7.4))} stroke="#7c3f24" strokeWidth="1.3" fill="none" strokeLinecap="round" />
          </>
        ) : (
          <>
            {dot(mid, 11, HAIR)}
            {dot(at(look * 0.55, -2.1), 9, skin)}
            {([-3.4, 3.4] as const).map((x) =>
              p.eyesShut ? (
                <path key={x} d={line(at(x - 1.6 + look, -0.6), at(x + 1.6 + look, -0.6), at(x + look, -2.2))} stroke={HAIR} strokeWidth="1.3" fill="none" strokeLinecap="round" />
              ) : (
                <g key={x}>{dot(at(x + look, -0.8), 1.25, HAIR)}</g>
              )
            )}
            <path d={line(at(-2.8 + look, -5.8), at(2.8 + look, -5.8), at(look, -8.2))} stroke="#7c3f24" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          </>
        )}
      </g>
    );
  };

  const trunkShape = () => {
    const top = paint(c.top);
    const low = paint(c.legs);
    if (!side) {
      const w = (u: number, f: number) => place(hip, u * tall, f);
      const shape = [w(41, -11), w(43, 0), w(41, 11), w(20, 8.2), w(3, 8.4), w(3, -8.4), w(20, -8.2)];
      return (
        <g>
          <path d={taper(w(1, -4.6), 7.2, w(1, 4.6), 7.2)} fill={low} />
          <path d={`M${shape.map((q) => `${n(q[0])} ${n(q[1])}`).join("L")}Z`} fill={top} stroke={top} strokeWidth="5" strokeLinejoin="round" />
        </g>
      );
    }
    // The back is a smooth bend from the hip to the shoulders.
    const at = (k: number) => place(hip, BODY.trunk * tall * k - 6 * k, -4 * k * (1 - k) * curve);
    const spine = curve ? [0.18, 0.36, 0.52, 0.68, 0.84, 1] : [0.18, 1];
    return (
      <g>
        <path d={taper(hip, 9.2, at(0.16), 8.8)} fill={low} />
        {spine.slice(1).map((k, i) => (
          <path key={k} d={taper(at(spine[i]), 8.9, at(k), k === 1 ? 8.6 : 8.9)} fill={top} />
        ))}
      </g>
    );
  };

  return side ? (
    <g>
      {arm(1)}
      {leg(1)}
      {trunkShape()}
      {leg(0)}
      {p.armsBehind && arm(0)}
      {headShape()}
      {!p.armsBehind && arm(0)}
    </g>
  ) : (
    <g>
      {leg(0)}
      {leg(1)}
      {view === "back" && headShape()}
      {trunkShape()}
      {view === "front" && headShape()}
      {arm(0)}
      {arm(1)}
    </g>
  );
}

// --- Setting the scene ---------------------------------------------------------------------------------

/** The light tile every picture stands on, with its floor. */
export const TILE = { width: 240, height: 180, floor: 160 } as const;

/** Places a scene: its own 0 at `x` along the floor, `z` times its size. */
export function Set({ x = 120, y = TILE.floor, z = 1.08, children }: { x?: number; y?: number; z?: number; children: ReactNode }) {
  return <g transform={`translate(${x} ${y}) scale(${z})`}>{children}</g>;
}

/** Which way it moves: a thick orange arrow, straight or bent through `by`. */
export function Arrow({ from, to, by, w = 4.6 }: { from: Pt; to: Pt; by?: Pt; w?: number }) {
  const back = by ?? from;
  const a = angleOf(back, to);
  const neck = go(to, a + 180, w * 1.9);
  const wing = (s: 1 | -1) => go(go(to, a + 180, w * 2.5), a + 90 * s, w * 1.65);
  const line = by ? `M${from.join(" ")}Q${by.join(" ")} ${neck.map(n).join(" ")}` : `M${from.join(" ")}L${neck.map(n).join(" ")}`;
  const head = `M${to.map(n).join(" ")}L${wing(1).map(n).join(" ")}L${wing(-1).map(n).join(" ")}Z`;
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d={line} fill="none" stroke={COLOR.tile} strokeWidth={w * 2} />
      <path d={head} fill={COLOR.tile} stroke={COLOR.tile} strokeWidth={w * 1.1} />
      <path d={line} fill="none" stroke={COLOR.arrow} strokeWidth={w} />
      <path d={head} fill={COLOR.arrow} stroke={COLOR.arrow} strokeWidth={w * 0.35} />
    </g>
  );
}

export const box = (x: number, y: number, w: number, h: number, fill: string, r = 1.5) => <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} />;

/** A mat to lie on, its top at the floor line of the scene. */
export const Mat = ({ from = -80, to = 78 }: { from?: number; to?: number }) => box(from, 0, to - from, 5, COLOR.mat, 2.5);

/** A side-on chair for a person whose hip is at x 0, facing right. */
export function Chair({ x = 0, arms = false }: { x?: number; arms?: boolean }) {
  return (
    <g transform={`translate(${x} 0)`}>
      {box(-15, -27, 4, 27, COLOR.woodDark)}
      {box(20, -27, 4, 27, COLOR.woodDark)}
      {box(-16, -74, 5, 50, COLOR.wood, 2.5)}
      {box(-16, -28, 41, 5, COLOR.wood, 2.5)}
      {arms && box(-13, -51, 34, 4, COLOR.woodDark, 2)}
      {arms && box(17, -51, 3.5, 25, COLOR.woodDark)}
    </g>
  );
}

/** The far hand of folded arms, seen from the side: resting on the near upper arm. */
export function FoldedHand({ on }: { on: PersonProps }) {
  const { top, mid } = jointsOf(on).arms[0];
  const at: Pt = [top[0] + (mid[0] - top[0]) * 0.66, top[1] + (mid[1] - top[1]) * 0.66];
  return <path d={taper([at[0] + 7, at[1] + 1.5], 3.1, [at[0] - 1.5, at[1] - 0.5], 2.7)} fill={SKIN.far} stroke={COLOR.tile} strokeWidth="1.5" paintOrder="stroke" />;
}

/** A helper's forearm and hand coming in from the side, the hand on the place given. */
export function HelpingHand({ at, from }: { at: Pt; from: Pt }) {
  const a = angleOf(from, at);
  const wrist = go(at, a + 180, 7);
  const edge = { stroke: COLOR.tile, strokeWidth: 1.5, paintOrder: "stroke" } as const;
  return (
    <g>
      <path d={taper(wrist, 3.4, at, 3)} fill={SKIN.near} {...edge} />
      <path d={taper(from, 4.4, wrist, 3.1)} fill={SKIN.near} {...edge} />
      <path d={taper(from, 6, go(from, a, 12), 5.4)} fill={CLOTHES.helper.top} />
    </g>
  );
}

/** A chair seen from the front, behind somebody sitting on it. */
export const ChairFront = () => (
  <g>
    {box(-17, -76, 34, 40, COLOR.wood, 4)}
    {box(-20, -34, 40, 6, COLOR.wood, 2.5)}
    {box(-19, -29, 4, 29, COLOR.woodDark)}
    {box(15, -29, 4, 29, COLOR.woodDark)}
  </g>
);

/** A table whose near edge is at x; `h` is its top. */
export const Table = ({ x, w = 60, h = 48 }: { x: number; w?: number; h?: number }) => (
  <g>
    {box(x + 4, -h + 3, 4, h - 3, COLOR.woodDark)}
    {box(x + w - 8, -h + 3, 4, h - 3, COLOR.woodDark)}
    {box(x, -h, w, 5, COLOR.wood, 2)}
  </g>
);

/** A kitchen counter to hold on to, its edge at x. */
export const Counter = ({ x, w = 40 }: { x: number; w?: number }) => (
  <g>
    {box(x + 4, -62, w - 4, 62, "#dbe5e8")}
    {box(x + 10, -50, 2.5, 14, COLOR.metal, 1)}
    {box(x, -66, w, 6, COLOR.woodDark, 2)}
  </g>
);

export const Wall = ({ x, h = 146 }: { x: number; h?: number }) => box(x, -h, 9, h, COLOR.wall, 1);

/** The front-view legs of somebody sitting: the thighs come towards us. */
export const SEATED_FRONT = {
  view: "front",
  hip: [0, SIT],
  legs: [
    { via: [-10, SIT + 5], to: [-10, -5] },
    { via: [10, SIT + 5], to: [10, -5] },
  ],
} as const satisfies PersonProps;
