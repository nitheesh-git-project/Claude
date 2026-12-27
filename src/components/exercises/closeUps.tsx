import { useId, type ReactNode } from "react";
import { COLOR, go, taper, type Pt } from "@/components/exercises/figure";

// The close-ups beside the person when the movement is in the hand or the
// foot, too small to see at body size: a round window with one large hand or
// foot in it. Coordinates are the window's own, 0 at its middle, 50 to the rim.

const SKIN = "#c98d62";
const SHADE = "#a9714a";
const TOP = "#0f9488";
const TROUSER = "#2f4a73";
const edge = { stroke: COLOR.white, strokeWidth: 2, paintOrder: "stroke" } as const;
const part = (p: Pt, r1: number, q: Pt, r2: number, fill: string, lined = true) => <path d={taper(p, r1, q, r2)} fill={fill} {...(lined ? edge : {})} />;

/** The round window; `x`,`y` is its middle on the tile. */
export function Zoom({ x = 178, y = 76, r = 54, children }: { x?: number; y?: number; r?: number; children: ReactNode }) {
  const id = useId();
  return (
    <g transform={`translate(${x} ${y})`}>
      <clipPath id={id}>
        <circle r={r} />
      </clipPath>
      <circle r={r} fill={COLOR.white} />
      <g clipPath={`url(#${id})`}>
        <g transform={`scale(${r / 50})`}>{children}</g>
      </g>
      <circle r={r} fill="none" stroke="#5b8f98" strokeWidth="2.5" />
    </g>
  );
}

/** A hand from the side at the end of a forearm; `bend` is the way the hand points (90 is straight on). */
export function HandSide({ wrist = [-6, 4], bend = 90, curl = 0, from = [-60, 4], thumb = true, helper = false }: { wrist?: Pt; bend?: number; curl?: number; from?: Pt; thumb?: boolean; helper?: boolean }) {
  const knuckle = go(wrist, bend, 19);
  const middle = go(knuckle, bend - curl, 11);
  const tip = go(middle, bend - curl * 2, 9);
  return (
    <g>
      {part(from, 12, wrist, 7.5, SKIN)}
      {part(from, 13.5, [from[0] + (wrist[0] - from[0]) * 0.42, from[1] + (wrist[1] - from[1]) * 0.42], 12.5, helper ? "#8f7cc9" : TOP)}
      {part(wrist, 7.6, knuckle, 8, SKIN, false)}
      {part(knuckle, 7.4, middle, 6, SKIN, false)}
      {part(middle, 6, tip, 4.6, SKIN, false)}
      {thumb && part(go(wrist, bend, 5), 4.4, go(go(wrist, bend, 17), bend - 90, 11), 3.6, SHADE)}
    </g>
  );
}

/** An open hand, palm towards us, fingers up. `curl` 0 is open, 1 a fist; `touch` is the finger the thumb meets (0 to 3). */
export function HandOpen({ curl = 0, touch = null, back = false, x = 0 }: { curl?: number; touch?: number | null; back?: boolean; x?: number }) {
  const roots: Pt[] = [[-12, -8], [-4, -11], [4.5, -10], [12, -6]];
  const lean = [-10, -3, 4, 12];
  const long = [23, 27, 25, 19];
  const tips = roots.map((root, i) => {
    const bent = touch === i ? 0.52 : curl;
    return go(root, 180 - lean[i], long[i] * (1 - bent * 0.78));
  });
  const meet = touch === null ? null : tips[touch];
  const thumbTip: Pt = meet ? [meet[0] - 1, meet[1] + 5] : [-26 + curl * 26, -4 + curl * 4];
  return (
    <g transform={`translate(${x} 6)`}>
      {part([2, 60], 12, [0, 24], 9, SKIN)}
      {part([2, 62], 14, [1, 44], 13, TOP)}
      {roots.map((root, i) => (
        <g key={i}>{part(root, 5, tips[i], 4.2, SKIN)}</g>
      ))}
      <path d="M-15 -8L-12 20Q0 27 11 20L16 -6Q0 -16 -15 -8Z" fill={SKIN} stroke={SKIN} strokeWidth="5" strokeLinejoin="round" />
      {back ? null : <path d="M-10 2Q-2 8 9 0M-9 -4Q0 1 11 -3" fill="none" stroke={SHADE} strokeWidth="1.6" strokeLinecap="round" />}
      {part([-11, 14], 6.4, [(-11 + thumbTip[0]) / 2 - (meet || curl ? 5 : 4), (14 + thumbTip[1]) / 2], 5, SKIN, false)}
      {part([(-11 + thumbTip[0]) / 2 - (meet || curl ? 5 : 4), (14 + thumbTip[1]) / 2], 5, thumbTip, 4.2, SKIN)}
    </g>
  );
}

/** A hand seen from its end on the arm resting on a table: palm up or palm down. */
export function HandTurn({ t }: { t: number }) {
  // The palm turns over: the hand narrows to its edge and widens again.
  const wide = Math.cos(t * Math.PI);
  const up = wide < 0;
  const k = Math.max(0.28, Math.abs(wide));
  return (
    <g transform={`scale(1 ${k})`}>
      <g transform="rotate(90) translate(0 2)">
        <HandOpen back={!up} />
      </g>
    </g>
  );
}

/** A bare foot from the side. `point` is the way the toes point (90 is flat); `toes` curls them. */
export function FootSide({ point = 90, toes = 0, ankle = [-14, 8], shin = 0 }: { point?: number; toes?: number; ankle?: Pt; shin?: number }) {
  const knee = go(ankle, 180 + shin, 62);
  const heel = go(go(ankle, point - 90, 9), point + 180, 6);
  const ball = go(go(ankle, point - 90, 11.5), point, 25);
  const tip = go(ball, point + toes, 11);
  return (
    <g>
      {part(knee, 14, ankle, 8.4, SKIN)}
      {part(knee, 16, go(ankle, 180 + shin, 28), 13, TROUSER)}
      {part(heel, 8, ball, 5, SKIN)}
      {part(ankle, 8.6, ball, 5, SKIN, false)}
      {part(ball, 5, tip, 4, SKIN, false)}
      <circle cx={ankle[0] + 1} cy={ankle[1] + 1} r="2.6" fill={SHADE} />
    </g>
  );
}

/** The sole of a foot, toes up. */
export function Sole({ mark }: { mark?: Pt }) {
  return (
    <g>
      <path d="M-13 30Q-15 14 -13 0Q-19 -14 -13 -21Q0 -29 13 -18Q19 -8 12 4Q8 16 11 30Q8 44 -1 44Q-12 43 -13 30Z" fill={SKIN} {...edge} />
      {([[-12, -27, 5.4], [-2, -31, 4], [6, -29, 3.6], [12, -25, 3.2], [17, -19, 2.8]] as const).map(([x, y, r]) => (
        <circle key={x} cx={x} cy={y} r={r} fill={SKIN} {...edge} />
      ))}
      <ellipse cx="-1" cy="32" rx="7.5" ry="7" fill={SHADE} opacity=".35" />
      <ellipse cx="-1" cy="-9" rx="11" ry="7" fill={SHADE} opacity=".35" />
      {mark && <circle cx={mark[0]} cy={mark[1]} r="7" fill="none" stroke={COLOR.arrow} strokeWidth="3" />}
    </g>
  );
}
