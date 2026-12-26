import type { ReactNode } from "react";
import {
  Arrow, box, Chair, ChairFront, CHILD_STAND, COLOR, Counter, go, handOf, FoldedHand, HelpingHand, jointsOf, LIE, Mat, SEATED_FRONT, SIT, STAND, Table, Wall,
  type PersonProps, type Pt,
} from "@/components/exercises/figure";
import { FootSide, HandOpen, HandSide, HandTurn, Sole, Zoom } from "@/components/exercises/closeUps";
import type { PersonPictureKey } from "@/lib/stepPictures";

// Every picture, as numbers: the pose at the end of the movement, the pose at
// its start, the furniture and the arrow. PersonPicture draws one, still or
// moving. Angles and places are explained in figure.tsx: the floor is y 0, a
// limb is [upper part, lower part] in degrees (0 down, 90 right, 180 up).

export type SceneDef = {
  /** Where the scene's 0 stands on the 240 by 180 tile, and its size. */
  at?: { x?: number; y?: number; z?: number };
  pose: PersonProps;
  /** What is different at the start. Drawn as a shadow when still. */
  start?: Partial<PersonProps>;
  /** No shadow when still: it would only clutter. */
  noShadow?: boolean;
  /** A repeating movement (walking), as the poses it runs through. */
  cycle?: readonly Partial<PersonProps>[];
  others?: readonly PersonProps[];
  behind?: ReactNode;
  front?: ReactNode;
  /** Something in the hand, drawn with the pose as it moves. */
  held?: (pose: PersonProps, t: number) => ReactNode;
  heldBehind?: (pose: PersonProps, t: number) => ReactNode;
  arrows?: ReactNode;
  /** On the tile rather than in the scene; `t` runs 0 to 1 with the movement. */
  zoom?: (t: number) => ReactNode;
};

// --- Shared places and poses ---------------------------------------------------------------------------

const ON_MAT = { y: 142, z: 1.42 } as const;
const SEATED = { x: 108, z: 1.26 } as const;
const UPRIGHT = { z: 1.09 } as const;
/** The person small on the left, a close-up on the right. */
const WITH_ZOOM = { x: 56, z: 1.02 } as const;

const stand: PersonProps = { hip: [0, STAND] };
const standFront: PersonProps = { view: "front", hip: [0, STAND] };
const sit: PersonProps = { hip: [0, SIT], legs: [[90, 0], [88, 1]], arms: [[18, 68], [16, 66]] };
const sitFront: PersonProps = { ...SEATED_FRONT, arms: [[-14, 10], [14, -10]] };
const lie: PersonProps = { hip: [0, LIE], trunk: -90, legs: [[90, 90], [90, 90]], arms: [[84, 90], [84, 90]], bare: true };
const KNEES_UP = { legs: [{ to: [36, -5] as Pt }, { to: [39, -5] as Pt }], feet: [90, 90] } as const satisfies Partial<PersonProps>;
const prone: PersonProps = { hip: [0, LIE], trunk: 90, legs: [[-90, -90], [-90, -90]], feet: [-70, -70], bare: true };
const quad: PersonProps = { hip: [-16, -36], trunk: 95, head: 104, legs: [[2, -88], [4, -88]], feet: [-84, -84], arms: [{ to: [27, -5] }, { to: [29, -5] }], hands: [90, 90], bare: true };
const sideLying: PersonProps = { view: "front", hip: [0, -17], trunk: -90, legs: [[90, 90], [90, 90]], arms: [{ via: [-58, -5], to: [-72, -5] }, [100, 80]], feet: [80, 80], bare: true };
const kid: PersonProps = { who: "child", hip: [0, CHILD_STAND] };
const HOLD: Pt = [31, -71];
const CROSSED = [[18, 100, 0.32], [20, 98, 0.32]] as const;

const WALK: readonly Partial<PersonProps>[] = [
  { legs: [[27, 8], [-14, -36]], arms: [[-26, -8], [26, 46]] },
  { legs: [[2, -3], [20, -44]], arms: [[-2, 12], [4, 18]] },
  { legs: [[-14, -36], [27, 8]], arms: [[26, 46], [-26, -8]] },
  { legs: [[20, -44], [2, -3]], arms: [[4, 18], [-2, 12]] },
];
const walkPose = { ...stand, ...WALK[0] };

/** The floor and a mat seen from above, for a movement that is clearest from there. */
const FromAbove = () => <>{box(-200, -200, 400, 400, COLOR.floor)}{box(-84, -56, 164, 82, "#a9c8e8", 5)}</>;
const pillow = (x = -77, w = 22) => box(x, -5, w, 6, "#ffffff", 3);
const Cone = ({ x }: { x: number }) => <path d={`M${x - 7} 0L${x - 1.6} -20L${x + 1.6} -20L${x + 7} 0Z`} fill={COLOR.arrow} />;
const Ball = ({ at, r = 8 }: { at: Pt; r?: number }) => (
  <g>
    <circle cx={at[0]} cy={at[1]} r={r} fill={COLOR.toy} />
    <path d={`M${at[0] - r} ${at[1]}a${r} ${r * 0.5} 0 0 0 ${2 * r} 0`} fill="none" stroke={COLOR.white} strokeWidth="1.6" />
  </g>
);
const Teddy = ({ at }: { at: Pt }) => (
  <g fill={COLOR.wood} transform={`translate(${at[0]} ${at[1]})`}>
    <circle cx="-4.5" cy="-13" r="2.6" />
    <circle cx="4.5" cy="-13" r="2.6" />
    <ellipse cx="0" cy="1" rx="6" ry="6.5" />
    <circle cy="-8" r="6" />
    <circle cx="-2" cy="-9" r="0.9" fill="#33241c" />
    <circle cx="2" cy="-9" r="0.9" fill="#33241c" />
  </g>
);
const line = (a: Pt, b: Pt, color: string, w: number) => <path d={`M${a.join(" ")}L${b.join(" ")}`} stroke={color} strokeWidth={w} strokeLinecap="round" />;
const Steps = ({ x, n = 3, w = 24, h = 15, end = 0 }: { x: number; n?: number; w?: number; h?: number; end?: number }) => (
  <g>{Array.from({ length: n }, (_, i) => <g key={i}>{box(x + i * w, -(i + 1) * h, w * (n - i) + end, (i + 1) * h, i % 2 ? "#c2ccd1" : "#aebbc2", 1)}</g>)}</g>
);
const Rail = ({ from, to }: { from: Pt; to: Pt }) => (
  <g>
    {line(from, [from[0], -1.5], COLOR.metal, 3)}
    {line(from, to, COLOR.metal, 4)}
  </g>
);
const helperBeside = (x: number, reach: Pt, s: 1 | -1): PersonProps => ({
  who: "helper", view: "front", hip: [x, STAND], look: 0.8 * s,
  arms: s > 0 ? [[-12, -4], { to: reach, out: -1 }] : [{ to: reach, out: 1 }, [12, 4]],
});
const Bed = ({ x, w }: { x: number; w: number }) => (
  <g>
    {box(x + 4, -22, 5, 22, COLOR.woodDark)}
    {box(x + w - 9, -22, 5, 22, COLOR.woodDark)}
    {box(x, -28, w, 8, COLOR.wood, 2)}
    {box(x + 1, -36, w - 2, 9, "#ffffff", 4)}
  </g>
);
const Wheel = () => (
  <g fill="none" strokeLinecap="round">
    <circle cx="-2" cy="-23" r="23" stroke={COLOR.metal} strokeWidth="4.5" />
    <circle cx="-2" cy="-23" r="3" fill={COLOR.metal} />
    <circle cx="35" cy="-6" r="6" stroke={COLOR.metal} strokeWidth="4" />
  </g>
);
const WheelFrame = () => (
  <g>
    {box(-16, -74, 5, 50, COLOR.metal, 2.5)}
    {box(-16, -28, 42, 5, COLOR.metal, 2.5)}
    {line([26, -26], [37, -10], COLOR.metal, 4)}
    {line([-24, -70], [-14, -72], COLOR.metal, 4)}
  </g>
);

// Lying, with the start a shadow and the end in colour.
const lying = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: { x: 122, ...ON_MAT }, behind: <Mat />, pose: { ...lie, ...pose }, ...rest });
const onFours = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: { x: 116, ...ON_MAT }, behind: <Mat />, pose: { ...quad, ...pose }, ...rest });
const onSide = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: { x: 122, ...ON_MAT }, behind: <><Mat />{pillow(-78, 24)}</>, pose: { ...sideLying, ...pose }, ...rest });
const seated = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: SEATED, behind: <Chair />, pose: { ...sit, ...pose }, ...rest });
const seatedFront = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: { z: 1.24 }, behind: <ChairFront />, pose: { ...sitFront, ...pose }, ...rest });
const upright = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: UPRIGHT, pose: { ...stand, ...pose }, ...rest });
const facing = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: UPRIGHT, pose: { ...standFront, ...pose }, ...rest });
const atCounter = (pose: Partial<PersonProps>, rest: Omit<SceneDef, "pose">): SceneDef => ({ at: { ...UPRIGHT, x: 104 }, behind: <Counter x={26} />, pose: { ...stand, arms: [{ to: HOLD }, { to: [33, -71] }], ...pose }, ...rest });
const atTable = (rest: Omit<SceneDef, "pose" | "at"> & { pose?: Partial<PersonProps> }): SceneDef => ({
  at: { x: 42, z: 1 }, behind: <Chair />, ...rest,
  held: rest.held, front: <>{<Table x={18} w={44} h={53} />}{rest.front}</>, pose: { ...sit, arms: [{ to: [35, -58], out: 1 }, { to: [36, -58], out: 1 }], hands: [90, 90], ...rest.pose },
});

const zoomed = (draw: (t: number) => ReactNode) =>
  function CloseUp(t: number) {
    return <Zoom>{draw(t)}</Zoom>;
  };

// --- The pictures --------------------------------------------------------------------------------------

export const SCENES = {
  // Lying on the back
  thigh_tighten: lying({ legs: [[90, 90], { to: [36, -5] }], feet: [178, 90] }, {
    start: { legs: [[99, 78], { to: [36, -5] }], feet: [168, 90] }, noShadow: true,
    behind: <><Mat />{box(24, -5, 16, 6, COLOR.white, 3)}</>,
    arrows: <Arrow from={[31, -46]} to={[31, -22]} />,
  }),
  leg_lift_lying: lying({ legs: [[128, 128], { to: [36, -5] }], feet: [212, 90] }, {
    start: { legs: [[90, 90], { to: [36, -5] }], feet: [180, 90] },
    arrows: <Arrow from={[74, -18]} to={[64, -58]} by={[77, -40]} />,
  }),
  heel_slide: lying({ legs: [{ to: [24, -5] }, [90, 90]], feet: [90, null] }, {
    start: { legs: [{ to: [62, -6] }, [90, 90]], feet: [150, null] },
    arrows: <Arrow from={[72, -22]} to={[40, -15]} />,
  }),
  bridge: lying({ hip: [-2, -30], trunk: -66, head: -94, ...KNEES_UP, arms: [[78, 88], [78, 88]] }, {
    start: { hip: [0, LIE], trunk: -90, head: -90, ...KNEES_UP },
    arrows: <Arrow from={[-2, -46]} to={[-2, -72]} />,
  }),
  knee_to_chest: lying({ legs: [[152, 62], [90, 90]], feet: [140, null], arms: [{ to: [9, -36], out: 1 }, { to: [12, -36], out: 1 }] }, {
    start: { legs: [{ to: [36, -5] }, [90, 90]], feet: [90, null], arms: [[96, 104], [96, 104]] },
    arrows: <Arrow from={[52, -50]} to={[26, -56]} by={[42, -62]} />,
  }),
  back_flatten: lying({ ...KNEES_UP }, {
    start: { curve: -4 }, noShadow: true,
    arrows: <Arrow from={[-14, -50]} to={[-14, -25]} />,
  }),
  ankle_pumps: {
    at: { x: 66, y: 146, z: 0.86 }, behind: <Mat />, pose: { ...lie },
    zoom: zoomed((t) => (
      <g transform="translate(-4 6)">
        <FootSide ankle={[-8, 12]} shin={90} point={200 - 58 * t} />
        <Arrow from={[20, -26]} to={[34, -2]} by={[33, -18]} w={5} />
        <Arrow from={[-14, -8]} to={[-24, -30]} by={[-24, -18]} w={5} />
      </g>
    )),
  },
  figure_four: lying({ legs: [{ via: [16, -28], to: [32, -31] }, { to: [30, -5] }], feet: [80, 90] }, {
    arrows: <Arrow from={[2, -54]} to={[14, -36]} by={[4, -42]} />,
    start: { legs: [{ via: [22, -42], to: [32, -31] }, { to: [30, -5] }] }, noShadow: true,
  }),
  knees_side: {
    at: { x: 122, y: 106, z: 1.24 }, behind: <FromAbove />,
    pose: { ...lie, view: "front", hip: [0, -15], legs: [{ via: [24, -2], to: [32, 14] }, { via: [27, -8], to: [40, 10] }], feet: [40, 40], arms: [[8, 60], [172, 120]] },
    start: { legs: [{ via: [22, -20], to: [28, -18] }, { via: [22, -11], to: [28, -12] }] }, noShadow: true,
    arrows: <Arrow from={[42, -34]} to={[58, 4]} by={[62, -22]} />,
  },
  dead_bug: lying({ legs: [[104, 82], [172, 90]], feet: [168, 180], arms: [[232, 242], [176, 178]] }, {
    start: { legs: [[172, 90], [172, 90]], feet: [180, 180], arms: [[176, 178], [176, 178]] },
    arrows: <><Arrow from={[52, -46]} to={[70, -24]} by={[68, -42]} /><Arrow from={[-52, -58]} to={[-74, -44]} by={[-68, -60]} /></>,
  }),
  chin_tuck: lying({ ...KNEES_UP, nod: -16 }, {
    behind: <><Mat />{pillow()}</>, start: { nod: 14 }, noShadow: true,
    arrows: <Arrow from={[-70, -32]} to={[-42, -28]} by={[-54, -44]} />,
  }),
  chin_tuck_lift: lying({ ...KNEES_UP, head: -118, nod: -14 }, {
    behind: <><Mat />{pillow()}</>, start: { head: -90, nod: -10 },
    arrows: <Arrow from={[-48, -34]} to={[-54, -62]} by={[-46, -50]} />,
  }),
  stick_raise: lying({ ...KNEES_UP, arms: [[228, 234], [228, 234]] }, {
    start: { arms: [[150, 150], [150, 150]] },
    held: (p) => <circle cx={handOf(p)[0]} cy={handOf(p)[1]} r="4" fill={COLOR.cloth} stroke={COLOR.white} strokeWidth="1.5" />,
    arrows: <Arrow from={[-24, -62]} to={[-62, -56]} by={[-44, -74]} />,
  }),

  // Lying on the side
  clamshell: onSide({ legs: [{ via: [25, -8], to: [46, -8] }, { via: [22, -46], to: [46, -15] }] }, {
    start: { legs: [{ via: [25, -8], to: [46, -8] }, { via: [27, -20], to: [46, -15] }] },
    arrows: <Arrow from={[46, -30]} to={[36, -58]} by={[50, -48]} />,
  }),
  side_lying_leg_lift: onSide({ legs: [{ via: [26, -8], to: [44, -7] }, [124, 124]], feet: [90, 110] }, {
    start: { legs: [{ via: [26, -8], to: [44, -7] }, [91, 90]], feet: [90, 80] },
    arrows: <Arrow from={[74, -30]} to={[64, -64]} by={[78, -48]} />,
  }),
  side_plank_knees: onSide({ hip: [4, -27], trunk: -106, head: -100, legs: [{ via: [36, -8], to: [56, -6] }, { via: [35, -17], to: [57, -13] }], arms: [{ via: [-39, -6], to: [-20, -5] }, [100, 84]] }, {
    start: { hip: [4, -13], trunk: -114, head: -104, legs: [{ via: [36, -6], to: [56, -5] }, { via: [36, -14], to: [57, -12] }], arms: [{ via: [-39, -6], to: [-20, -5] }, [92, 84]] }, behind: <Mat />,
    arrows: <Arrow from={[30, -52]} to={[30, -78]} />,
  }),
  open_book: onSide({ legs: [{ via: [22, -8], to: [40, -6] }, { via: [22, -20], to: [40, -12] }], arms: [[88, 90], [210, 220]], look: -0.4 }, {
    start: { arms: [[88, 90], [92, 88]], look: 0.5 },
    arrows: <Arrow from={[-4, -56]} to={[-58, -66]} by={[-28, -84]} />,
  }),
  side_lying_rotation: onSide({ legs: [{ via: [22, -8], to: [40, -6] }, { via: [22, -20], to: [40, -12] }], arms: [{ via: [-58, -5], to: [-72, -5] }, [92, 172]] }, {
    start: { arms: [{ via: [-58, -5], to: [-72, -5] }, [92, 60]] },
    arrows: <Arrow from={[14, -34]} to={[-10, -62]} by={[12, -58]} />,
  }),

  // On the tummy, on hands and knees
  press_up_tummy: {
    at: { x: 118, y: 142, z: 1.36 }, behind: <Mat />,
    pose: { ...prone, trunk: 124, head: 150, curve: -5, arms: [{ to: [36, -4], out: -1 }, { to: [38, -4], out: -1 }], hands: [90, 90] },
    start: { trunk: 92, head: 100, curve: 0, arms: [{ to: [48, -4], out: 1 }, { to: [50, -4], out: 1 }] },
    arrows: <Arrow from={[70, -26]} to={[62, -56]} by={[74, -44]} />,
  },
  cat_camel: onFours({ curve: 11, head: 74, trunk: 93 }, {
    start: { curve: -7, head: 122 },
    arrows: <Arrow from={[2, -62]} to={[2, -84]} />,
  }),
  childs_pose: {
    at: { x: 106, ...ON_MAT }, behind: <Mat />,
    pose: { ...quad, hip: [-26, -20], trunk: 80, head: 78, curve: 5, legs: [[68, -90], [70, -90]], arms: [[80, 86], [80, 86]] },
    start: { hip: [-6, -36], trunk: 94, head: 100, curve: 0, legs: [[2, -88], [2, -88]], arms: [{ to: [46, -5] }, { to: [48, -5] }] },
    arrows: <Arrow from={[4, -58]} to={[-32, -52]} by={[-14, -68]} />,
  },
  bird_dog: { ...onFours({ arms: [{ to: [27, -5] }, [98, 100]], legs: [[-94, -92], [4, -86]], feet: [-90, -84], hands: [90, 100] }, {
    start: {},
    arrows: <><Arrow from={[52, -76]} to={[78, -76]} /><Arrow from={[-52, -58]} to={[-78, -58]} /></>,
  }), at: { x: 126, y: 142, z: 1.24 } },
  thread_needle: onFours({ trunk: 78, head: 60, arms: [{ to: [-8, -4], out: 1 }, { to: [32, -5] }], hands: [-90, 90] }, {
    start: { trunk: 95, head: 104, arms: [{ to: [27, -5] }, { to: [29, -5] }] },
    arrows: <Arrow from={[26, -14]} to={[-6, -14]} by={[8, -20]} />,
  }),
  hip_front_stretch: {
    at: { ...UPRIGHT, z: 1.3 },
    pose: { hip: [2, -34], trunk: 178, legs: [{ to: [34, -5] }, [-28, -90]], feet: [90, -84], arms: [{ to: [26, -42], out: -1 }, { to: [28, -42], out: -1 }] },
    start: { hip: [-8, -36], legs: [{ to: [34, -5] }, [-2, -90]] },
    front: <>{box(-44, -1, 46, 4, COLOR.mat, 2)}</>,
    arrows: <Arrow from={[-34, -46]} to={[-14, -46]} />,
  },

  // Sitting
  sit_to_stand: {
    at: { x: 104, z: 1.12 }, behind: <Chair />,
    pose: { ...stand, hip: [20, STAND], arms: CROSSED },
    start: { hip: [0, SIT], trunk: 172, legs: [[90, -4], [88, -4]], arms: CROSSED },
    held: (p) => <FoldedHand on={p} />,
    arrows: <Arrow from={[62, -52]} to={[62, -100]} />,
  },
  sit_to_stand_hands: {
    at: { x: 104, z: 1.12 }, behind: <Chair arms />,
    pose: { hip: [14, -58], trunk: 158, legs: [{ to: [26, -5], out: 1 }, { to: [28, -5], out: 1 }], arms: [{ to: [16, -52], out: -1 }, { to: [18, -54], out: -1 }] },
    start: { hip: [0, SIT], trunk: 174, arms: [{ to: [14, -54], out: -1 }, { to: [16, -54], out: -1 }] },
    arrows: <Arrow from={[60, -52]} to={[60, -100]} />,
  },
  knee_straighten_seated: seated({ legs: [[90, 88], [88, 1]] }, {
    start: { legs: [[90, 2], [88, 1]] },
    arrows: <Arrow from={[62, -8]} to={[74, -32]} by={[74, -18]} />,
  }),
  seated_reach: seated({ trunk: 160, arms: [[84, 88], [30, 60]] }, {
    start: { trunk: 180, arms: [[60, 88], [18, 66]] },
    arrows: <Arrow from={[50, -92]} to={[74, -92]} />,
  }),
  seated_reach_side: seatedFront({ trunk: 162, arms: [[-14, 6], [98, 94]] }, {
    start: { trunk: 180, arms: [[-14, 10], [80, 90]] },
    arrows: <Arrow from={[52, -96]} to={[76, -88]} by={[66, -96]} />,
  }),
  seated_march: seated({ legs: [[122, 8], [88, 1]] }, {
    start: { legs: [[90, 0], [88, 1]] },
    arrows: <Arrow from={[52, -44]} to={[52, -72]} />,
  }),
  seated_turn: seatedFront({ arms: [{ via: [-15, -58], to: [4, -66] }, { via: [18, -58], to: [-2, -62] }], look: 1, trunk: 180 }, {
    start: { look: 0 }, noShadow: true,
    arrows: <Arrow from={[-26, -106]} to={[28, -104]} by={[2, -140]} />,
  }),
  breathing: seated({ nod: 0 }, {
    start: {}, noShadow: true,
    front: <g fill="none" stroke={COLOR.arrow} strokeWidth="3.2" strokeLinecap="round"><path d="M18 -102Q34 -106 46 -101" /><path d="M18 -96Q38 -96 54 -90" /><path d="M18 -90Q32 -86 42 -80" /></g>,
  }),
  breathe_rest: seated({ arms: [{ via: [-4, -57], to: [13, -56] }, [18, 68]], curve: 3 }, {
    start: { curve: 0 }, noShadow: true,
    arrows: <Arrow from={[20, -64]} to={[42, -64]} />,
  }),
  resting: seated({ arms: [[14, 66], [18, 68]] }, {}),
  slump_glide: seated({ head: 188, legs: [[90, 84], [88, 1]] }, {
    start: { head: 150, curve: 6, legs: [[90, 2], [88, 1]] },
    arrows: <Arrow from={[62, -8]} to={[74, -32]} by={[74, -18]} />,
  }),
  slump_sit: seated({ trunk: 172, head: 122, nod: -14, curve: 11, legs: [[90, 84], [88, 1]], arms: [[-20, -30], [-18, -28]] }, {
    start: { trunk: 180, head: 180, nod: 0, curve: 0, legs: [[90, 2], [88, 1]] },
    arrows: <><Arrow from={[34, -112]} to={[42, -86]} by={[46, -102]} /><Arrow from={[62, -8]} to={[74, -32]} by={[74, -18]} /></>,
  }),
  neck_turn: seatedFront({ look: 1 }, {
    start: { look: -0.2 }, noShadow: true,
    arrows: <Arrow from={[-24, -106]} to={[26, -104]} by={[2, -140]} />,
  }),
  neck_nod: seated({ head: 146, nod: -14 }, {
    start: { head: 188, nod: 12 },
    arrows: <Arrow from={[30, -112]} to={[38, -84]} by={[42, -100]} />,
  }),
  ear_to_shoulder: seatedFront({ head: 144 }, {
    start: { head: 180 },
    arrows: <Arrow from={[4, -120]} to={[32, -102]} by={[26, -120]} />,
  }),
  neck_press: seated({ arms: [{ via: [22, -76], to: [16, -92] }, [18, 68]], hands: [188, null], head: 180 }, {
    start: { arms: [{ via: [24, -74], to: [21, -90] }, [18, 68]] }, noShadow: true,
    arrows: <Arrow from={[52, -100]} to={[28, -100]} />,
  }),
  back_arch_chair: seated({ trunk: 200, head: 214, curve: -7, arms: [{ via: [2, -88], to: [-18, -82] }, { via: [4, -90], to: [-18, -83] }] }, {
    start: { trunk: 178, head: 180, curve: 2, arms: [{ via: [20, -84], to: [0, -84] }, { via: [22, -85], to: [0, -85] }] },
    arrows: <Arrow from={[-2, -118]} to={[-38, -112]} by={[-22, -126]} />,
  }),
  hamstring_stretch: seated({ hip: [6, SIT], trunk: 150, legs: [{ to: [66, -6] }, [86, -4]], feet: [165, 90], arms: [{ to: [50, -36], out: 1 }, [20, 50]] }, {
    start: { trunk: 178, arms: [{ to: [38, -40], out: 1 }, [18, 66]] },
    arrows: <Arrow from={[22, -112]} to={[48, -96]} by={[42, -110]} />,
  }),
  table_lean: { at: { x: 92, z: 1.3 }, behind: <Chair />, front: <Table x={20} w={56} h={53} />, pose: { ...sit, trunk: 154, head: 160, arms: [{ to: [48, -57], out: 1 }, { to: [50, -57], out: 1 }], hands: [90, 90] }, start: { trunk: 176, head: 178, arms: [{ to: [36, -57], out: 1 }, { to: [38, -57], out: 1 }] }, arrows: <Arrow from={[22, -112]} to={[50, -100]} by={[42, -112]} /> },
  pressure_lift: seated({ hip: [0, -52], arms: [{ to: [6, -56], out: -1 }, { to: [8, -56], out: -1 }], legs: [{ to: [32, -5], out: 1 }, { to: [34, -5], out: 1 }] }, {
    at: { x: 108, z: 1.2 }, behind: <Chair arms />, start: { hip: [0, SIT], arms: [{ to: [6, -56], out: -1 }, { to: [8, -56], out: -1 }] },
    arrows: <Arrow from={[52, -56]} to={[52, -86]} />,
  }),
  band_pull_down: seated({ arms: [[20, 128], [20, 128]] }, {
    start: { arms: [[158, 176], [158, 176]] },
    behind: <><Chair />{box(4, -124, 34, 5, COLOR.metal, 2)}</>,
    held: (p) => line(handOf(p), [22, -120], COLOR.cloth, 3),
    arrows: <Arrow from={[50, -104]} to={[50, -72]} />,
  }),
  foot_check: { ...seated({ trunk: 168, head: 150, legs: [{ via: [24, -40], to: [6, -44] }, [88, 1]], feet: [100, null], arms: [{ to: [16, -50], out: 1 }, { to: [18, -48], out: 1 }] }, {}), at: WITH_ZOOM, zoom: zoomed(() => <Sole />) },
  board_transfer: {
    at: { x: 88, z: 1.16 }, behind: <><Chair x={-14} /><Bed x={42} w={62} />{box(4, -37, 54, 4, COLOR.toy, 2)}</>,
    pose: { ...SEATED_FRONT, hip: [32, -45], legs: [{ via: [24, -34], to: [20, -5] }, { via: [42, -34], to: [38, -5] }], arms: [{ to: [8, -44], out: -1 }, { to: [60, -44], out: 1 }] },
    start: { hip: [2, -45], legs: [{ via: [-6, -34], to: [2, -5] }, { via: [12, -34], to: [18, -5] }], arms: [{ to: [-16, -44], out: -1 }, { to: [28, -44], out: 1 }] },
    noShadow: true, arrows: <Arrow from={[60, -96]} to={[92, -96]} />,
  },
  bed_to_chair: {
    at: { x: 96, z: 1.16 }, behind: <><Bed x={-76} w={62} /><g transform="translate(46 0)"><Chair arms /></g></>,
    pose: { hip: [22, -56], trunk: 156, legs: [{ to: [20, -5], out: 1 }, { to: [28, -5], out: 1 }], arms: [{ to: [44, -54], out: 1 }, { to: [46, -54], out: 1 }] },
    start: { hip: [-26, -44], trunk: 170, legs: [{ to: [4, -5], out: 1 }, { to: [6, -5], out: 1 }], arms: [{ to: [-14, -42], out: -1 }, { to: [-10, -42], out: -1 }] },
    arrows: <Arrow from={[-18, -124]} to={[36, -116]} by={[12, -138]} />,
  },
  wheelchair: {
    at: { x: 96, z: 1.3 }, behind: <WheelFrame />, front: <Wheel />,
    pose: { ...sit, hip: [0, -34], trunk: 170, legs: [[88, 30], [88, 30]], feet: [96, 96], arms: [{ to: [16, -42], out: -1 }, { to: [18, -42], out: -1 }] },
    start: { trunk: 180, arms: [{ to: [-10, -46], out: -1 }, { to: [-8, -46], out: -1 }] }, noShadow: true,
    arrows: <Arrow from={[48, -62]} to={[78, -62]} />,
  },
  push_hand: seated({ arms: [[76, 92], [18, 68]], hands: [170, null] }, {
    start: { arms: [[30, 104], [18, 68]] }, noShadow: true,
    front: <HelpingHand at={[53, -72]} from={[88, -60]} />,
    arrows: <Arrow from={[22, -104]} to={[50, -100]} />,
  }),
  cough: seated({ trunk: 170, head: 158, curve: 3, arms: [{ via: [22, -58], to: [23, -78] }, { to: [6, -52], out: -1 }], hands: [186, null] }, {
    start: { trunk: 184, head: 184, curve: -3 }, noShadow: true,
    arrows: <Arrow from={[40, -96]} to={[66, -90]} />,
  }),
  monitor: seatedFront({ arms: [[-14, 10], { via: [27, -54], to: [30, -76] }], hands: [null, 180] }, {
    held: () => <g>{box(23, -92, 15, 12, COLOR.white, 3)}<text x="30.5" y="-83" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#0f766e">98</text>{box(23, -92, 15, 12, "none", 3)}</g>,
    front: null, at: WITH_ZOOM,
    zoom: zoomed(() => (
      <g>
        <HandSide wrist={[-8, 10]} from={[-60, 26]} bend={84} />
        <g transform="rotate(-6 24 6)">{box(6, -8, 34, 24, "#1c2739", 6)}{box(11, -4, 24, 15, "#a7f3d0", 2)}<text x="23" y="8" textAnchor="middle" fontSize="13" fontWeight="800" fill="#0f172a">98</text></g>
      </g>
    )),
  }),
  toe_touch: { ...seated({ eyesShut: true }, {}), at: WITH_ZOOM, zoom: zoomed((t) => <g><g transform="translate(-4 10) rotate(-8)"><Sole /></g><g transform={`translate(${6 - 6 * t} ${-6 + 5 * t})`}><path d={`M44 -40L-6 -26`} stroke={COLOR.metal} strokeWidth="4" strokeLinecap="round" /><circle cx="-8" cy="-25.5" r="4" fill={COLOR.arrow} /></g></g>) },
  ankle_seated: { ...seated({ legs: [[90, 40], [88, 1]] }, {}), at: WITH_ZOOM, zoom: zoomed((t) => <g><FootSide ankle={[-12, 0]} shin={14} point={62 + 48 * t} /><Arrow from={[34, 12]} to={[28, -18]} by={[40, -4]} w={5} /></g>) },
  ankles_camera: { ...seated({ legs: [[90, 70], [90, 66]] }, {}), at: WITH_ZOOM, zoom: zoomed(() => <g><g transform="translate(-2 2)"><FootSide ankle={[-12, 4]} /><circle cx="-11" cy="5" r="15" fill="none" stroke={COLOR.arrow} strokeWidth="3.4" strokeDasharray="6 5" /></g></g>) },
  towel_scrunch: { ...seated({ bare: true }, {}), at: WITH_ZOOM, zoom: zoomed((t) => <g><path d={`M-50 27H${14 - 10 * t}q3 -${7 * t} 6 0t6 0t6 0H50V34H-50Z`} fill={COLOR.cloth} /><FootSide ankle={[-16, 6]} toes={-50 * t} /><Arrow from={[44, 14]} to={[20, 14]} w={5} /></g>) },
  band_ankle: { ...seated({ legs: [[90, 74], [88, 1]], arms: [{ to: [26, -48], out: 1 }, { to: [28, -48], out: 1 }] }, { held: (p) => line(handOf(p), go(jointsOf(p).legs[0].end, 150, 9), COLOR.cloth, 3) }), at: WITH_ZOOM, zoom: zoomed((t) => { const a = 176 - 34 * t; const ball = go(go([-8, 14], a - 90, 9), a, 22); return <g><path d={`M-50 -34L${ball.join(" ")}`} stroke={COLOR.cloth} strokeWidth="5" strokeLinecap="round" /><FootSide ankle={[-8, 14]} shin={90} point={a} /><circle cx={ball[0]} cy={ball[1]} r="6.5" fill={COLOR.cloth} /><Arrow from={[14, -34]} to={[38, -12]} by={[34, -32]} w={5} /></g>; }) },
  finger_nose: seatedFront({ arms: [[-14, 10], { via: [32, -68], to: [11, -88] }], hands: [null, -126] }, {
    start: { arms: [[-14, 10], { via: [30, -62], to: [48, -78] }], hands: [null, 140] },
    arrows: <Arrow from={[52, -92]} to={[24, -104]} by={[42, -108]} />,
  }),
  heel_shin: seated({ legs: [{ via: [32, -42], to: [40, -18] }, [80, 12]], feet: [60, 96] }, {
    start: { legs: [{ via: [30, -52], to: [39, -34] }, [80, 12]] }, noShadow: true,
    arrows: <Arrow from={[64, -40]} to={[64, -12]} />,
  }),
  arm_drift: seated({ arms: [[82, 90], [86, 94]], hands: [92, 96], eyesShut: true }, { at: { ...SEATED, x: 104 } }),
  arm_nerve_check: seatedFront({ head: 158, arms: [[-88, -92], [14, -10]], hands: [178, null] }, {
    start: { head: 180 },
    arrows: <Arrow from={[4, -118]} to={[34, -104]} by={[26, -120]} />,
  }),
  shrug: seatedFront({ shrug: 7 }, {
    start: { shrug: 0 }, noShadow: true,
    arrows: <><Arrow from={[-32, -74]} to={[-32, -98]} /><Arrow from={[32, -74]} to={[32, -98]} /></>,
  }),
  arm_raise_push: seatedFront({ arms: [[-14, 10], [92, 92]] }, {
    start: { arms: [[-14, 10], [40, 40]] },
    front: null, arrows: <><Arrow from={[34, -44]} to={[56, -62]} by={[52, -48]} /></>, behind: <><ChairFront /><HelpingHand at={[50, -82]} from={[70, -110]} /></>,
  }),

  // Hands, at a table
  wrist_lift: atTable({ zoom: zoomed((t) => <g>{box(-50, 17, 44, 40, COLOR.wood, 2)}<HandSide bend={64 + 62 * t} /><Arrow from={[36, 22]} to={[36, -20]} by={[46, 0]} w={5} /></g>) }),
  wrist_up_down: atTable({ zoom: zoomed((t) => <g>{box(-50, 17, 44, 40, COLOR.wood, 2)}<HandSide bend={38 + 96 * t} /><Arrow from={[34, -6]} to={[26, -34]} by={[38, -24]} w={4.6} /><Arrow from={[34, 14]} to={[20, 40]} by={[36, 32]} w={4.6} /></g>) }),
  hand_work: atTable({ zoom: zoomed((t) => <HandOpen curl={0.9 * t} />) }),
  fist_and_thumb: { ...atTable({}), zoom: (t) => <><Zoom x={138} y={58} r={42}><g transform="translate(0 6)"><HandOpen curl={0.95 * t} /></g></Zoom><Zoom x={194} y={116} r={42}><g transform="translate(0 6)"><HandOpen touch={0} /></g></Zoom></> },
  thumb_taps: atTable({ zoom: zoomed((t) => <HandOpen touch={Math.min(3, Math.floor(t * 4))} />) }),
  finger_taps: atTable({ zoom: zoomed((t) => <HandOpen touch={t > 0.5 ? 0 : null} />) }),
  palm_up_down: atTable({ zoom: zoomed((t) => <g><HandTurn t={t} /><Arrow from={[34, 26]} to={[34, -26]} by={[52, 0]} w={5} /></g>) }),
  wrist_bend_hold: { ...seatedFront({ arms: [{ via: [-27, -64], to: [-4, -64] }, { via: [27, -64], to: [4, -64] }], hands: [0, 0] }, {}), at: WITH_ZOOM, zoom: zoomed(() => <g><g><HandSide wrist={[-8, -16]} from={[-60, -14]} bend={4} thumb={false} /></g><g transform="scale(-1 1)"><HandSide wrist={[-8, -16]} from={[-60, -14]} bend={4} thumb={false} /></g></g>) },
  towel_squeeze: atTable({ zoom: zoomed((t) => <g><g transform={`scale(1 ${1 - 0.14 * t})`}>{box(-34, -9, 68, 20, COLOR.cloth, 9)}<circle cx="32" cy="1" r="8" fill="#a78bfa" /></g>{line([-6, 60], [-3, 22], COLOR.white, 24)}{line([-6, 60], [-3, 20], "#c98d62", 19)}{line([-6, 62], [-5, 42], "#0f9488", 24)}{[-14, -5, 4, 13].map((x) => <g key={x}>{line([x, 16], [x, -9 + 2 * t], COLOR.white, 11)}{line([x, 16], [x, -9 + 2 * t], "#c98d62", 8.4)}</g>)}<Arrow from={[-3, -42]} to={[-3, -18]} w={4.6} /></g>) }),
  wrist_lift_push: atTable({ zoom: zoomed((t) => <g>{box(-50, 17, 44, 40, COLOR.wood, 2)}<HandSide bend={96 + 20 * t} /><g transform="rotate(-38 20 -10)"><HandSide wrist={[34, -16]} from={[70, -22]} bend={-92} helper thumb={false} /></g><Arrow from={[34, 34]} to={[34, 6]} w={5} /></g>) }),
  wrist_stretch: { ...upright({ arms: [[88, 90], { to: [43, -98], out: 1 }], hands: [10, 90] }, { start: {} }), noShadow: true, at: WITH_ZOOM, zoom: zoomed((t) => <g><HandSide wrist={[-2, -8]} from={[-60, -8]} bend={84 - 74 * t} /><Arrow from={[32, -14]} to={[20, 26]} by={[38, 10]} w={5} /></g>) },
  objects_bowl: atTable({ front: <>{box(24, -57, 4, 4, COLOR.arrow, 1)}{box(31, -57, 4, 4, COLOR.toy, 1)}</>, pose: { arms: [{ to: [40, -64], out: 1 }, { to: [30, -58], out: 1 }] }, zoom: zoomed((t) => <g>{box(-50, 28, 100, 30, COLOR.wood, 0)}{[-42, -31].map((x) => <g key={x}>{box(x, 20, 8, 8, x < -40 ? COLOR.cloth : COLOR.toy, 1.5)}</g>)}<path d="M6 6H46Q44 28 26 28Q8 28 6 6Z" fill="#5b8f98" /><g transform={`translate(${-22 + 40 * t} ${-4 - 8 * Math.sin(Math.PI * t)})`}>{box(2, 2, 13, 13, COLOR.arrow, 2)}<path d="M-14 -34Q-6 -14 4 6" stroke="#c98d62" strokeWidth="8" fill="none" strokeLinecap="round" /><path d="M8 -44Q18 -16 13 6" stroke="#c98d62" strokeWidth="9" fill="none" strokeLinecap="round" /></g></g>) }),
  mirror: atTable({ zoom: zoomed((t) => <g>{box(-2.5, -34, 5, 72, "#5b8f98", 2)}<g transform="translate(-26 4) scale(.62)"><HandOpen curl={0.8 * t} /></g><g transform="translate(26 4) scale(-.62 .62)" opacity=".55"><HandOpen curl={0.8 * t} /></g></g>) }),
  elbow_bend: seated({ arms: [[14, 158], [18, 68]] }, {
    start: { arms: [[14, 22], [18, 68]] },
    arrows: <Arrow from={[36, -52]} to={[32, -88]} by={[48, -72]} />,
  }),

  // Standing and moving
  standing: facing({}, {}),
  weight_shift: facing({ hip: [9, STAND], legs: [{ to: [-12, -5] }, { to: [12, -5], out: -1 }], arms: [[-14, -6], [14, 6]] }, {
    start: { hip: [-9, STAND] },
    arrows: <><Arrow from={[34, -70]} to={[58, -70]} /><Arrow from={[-34, -70]} to={[-58, -70]} /></>,
  }),
  shoulder_squeeze: facing({ view: "back", arms: [{ via: [-30, -92], to: [-34, -72] }, { via: [30, -92], to: [34, -72] }] }, {
    start: { arms: [{ via: [-26, -90], to: [-22, -70] }, { via: [26, -90], to: [22, -70] }] }, noShadow: true,
    front: <path d="M-9 -104L-7 -92M9 -104L7 -92" stroke="#0b6e66" strokeWidth="3" strokeLinecap="round" />,
    arrows: <><Arrow from={[-54, -100]} to={[-34, -100]} /><Arrow from={[54, -100]} to={[34, -100]} /></>,
  }),
  shoulder_rolls: facing({ shrug: 7 }, { start: { shrug: -1 }, noShadow: true, arrows: <><Arrow from={[-32, -92]} to={[-22, -120]} by={[-46, -114]} /><Arrow from={[32, -92]} to={[22, -120]} by={[46, -114]} /></> }),
  arm_raise: { ...facing({ arms: [[-172, -178], [172, 178]] }, { start: { arms: [[-14, -4], [14, 4]] }, arrows: <><Arrow from={[-44, -76]} to={[-36, -116]} by={[-50, -98]} /><Arrow from={[44, -76]} to={[36, -116]} by={[50, -98]} /></> }), at: { z: 0.98 } },
  arms_up_back: { ...facing({ view: "back", arms: [[-164, -174], [164, 174]] }, { start: { arms: [[-20, -10], [20, 10]] }, arrows: <><Arrow from={[-48, -70]} to={[-42, -112]} by={[-56, -92]} /><Arrow from={[48, -70]} to={[42, -112]} by={[56, -92]} /></> }), at: { z: 0.98 } },
  arm_lift: { ...upright({ arms: [[164, 172], [-2, 6]], armsBehind: true }, { start: { arms: [[8, 14], [-2, 6]] }, arrows: <Arrow from={[42, -76]} to={[34, -124]} by={[54, -104]} /> }), at: { z: 0.98, x: 112 } },
  arm_side_lift: { ...facing({ arms: [[-12, -4], [146, 150]] }, { start: { arms: [[-12, -4], [16, 8]] }, arrows: <Arrow from={[42, -74]} to={[52, -112]} by={[58, -92]} /> }), at: { z: 0.98 } },
  arm_front_hold: upright({ arms: [[90, 90], [-2, 6]], hands: [94, null] }, { held: (p) => line(go(handOf(p), 0, 0), go(handOf(p), 172, 7), "#a9714a", 3.4), at: { ...UPRIGHT, x: 104 } }),
  hand_behind_head: facing({ view: "back", arms: [[-12, -4], { via: [34, -118], to: [8, -124] }], hands: [null, -90] }, {
    start: { arms: [[-12, -4], { via: [24, -86], to: [28, -66] }] },
    arrows: <Arrow from={[46, -80]} to={[48, -112]} by={[56, -96]} />,
  }),
  hand_behind_back: facing({ view: "back", arms: [[-12, -4], { via: [28, -84], to: [6, -88] }], hands: [null, -110] }, {
    start: { arms: [[-12, -4], { via: [26, -86], to: [18, -66] }] },
    arrows: <Arrow from={[42, -62]} to={[42, -92]} />,
  }),
  hand_lift_off: upright({ arms: [[-42, -10], [2, 8]], hands: [20, null] }, {
    start: { arms: [[-24, 12], [2, 8]] },
    arrows: <Arrow from={[-26, -56]} to={[-48, -60]} by={[-38, -54]} />,
  }),
  towel_back: facing({ view: "back", arms: [{ via: [-29, -86], to: [-7, -84] }, { via: [30, -120], to: [9, -114] }], hands: [100, -80] }, {
    start: { arms: [{ via: [-26, -84], to: [-9, -72] }, { via: [28, -112], to: [9, -102] }] }, noShadow: true,
    held: (p) => line(handOf(p, 0), handOf(p, 1), COLOR.cloth, 4.5),
    arrows: <Arrow from={[46, -96]} to={[46, -124]} />,
  }),
  across_body: facing({ arms: [{ via: [8, -100], to: [28, -106] }, { via: [22, -84], to: [8, -98] }], hands: [100, -140] }, {
    start: { arms: [{ via: [-4, -92], to: [16, -96] }, { via: [24, -84], to: [10, -92] }] }, noShadow: true,
    arrows: <Arrow from={[-50, -102]} to={[-26, -102]} />,
  }),
  arm_nerve_glide: facing({ head: 158, arms: [[-88, -92], [12, 4]], hands: [178, null] }, {
    start: { head: 180 },
    arrows: <Arrow from={[4, -140]} to={[34, -128]} by={[24, -142]} />, at: { z: 1.02 },
  }),
  wall_slide: { ...upright({ arms: [{ to: [35, -140], out: 1 }, { to: [35, -138], out: 1 }], hands: [180, 180], armsBehind: true }, { start: { arms: [{ to: [35, -96], out: 1 }, { to: [35, -94], out: 1 }] }, behind: <Wall x={40} h={150} />, arrows: <Arrow from={[64, -94]} to={[64, -134]} /> }), at: { x: 104, z: 1 } },
  wall_angel: { ...facing({ arms: [{ via: [-34, -112], to: [-30, -134] }, { via: [34, -112], to: [30, -134] }] }, { start: { arms: [{ via: [-34, -96], to: [-36, -118] }, { via: [34, -96], to: [36, -118] }] }, behind: box(-62, -150, 124, 150, "#d3dfe3", 2), arrows: <><Arrow from={[-52, -98]} to={[-52, -132]} /><Arrow from={[52, -98]} to={[52, -132]} /></> }), at: { z: 1 } },
  wall_arms: { ...upright({ arms: [[176, 182], [172, 180]], armsBehind: true }, { start: { arms: [[90, 92], [88, 90]] }, behind: <Wall x={-20} h={156} />, arrows: <Arrow from={[48, -112]} to={[16, -148]} by={[46, -144]} /> }), at: { x: 112, z: 0.96 } },
  wall_reach: { ...upright({ trunk: 162, hip: [-6, STAND], legs: [[8, 4], [8, 4]], arms: [[92, 92], [10, 14]] }, { start: { trunk: 180, hip: [0, STAND], legs: [[2, 0], [0, 0]], arms: [[90, 90], [4, 8]] }, behind: <>{box(-70, -132, 150, 132, "#dce7ea", 2)}</>, arrows: <Arrow from={[34, -128]} to={[64, -128]} /> }), at: { x: 100, z: 1.05 } },
  wall_press: { ...upright({ arms: [[14, 90], [-2, 6]] }, { behind: <Wall x={33} />, arrows: <Arrow from={[4, -118]} to={[28, -118]} /> }), at: { x: 104, z: 1.05 } },
  wall_push_up: { ...upright({ hip: [2, -66], trunk: 156, legs: [{ to: [-16, -5] }, { to: [-14, -5] }], arms: [{ to: [36, -100], out: -1 }, { to: [36, -98], out: -1 }], hands: [178, 178] }, { start: { hip: [-6, -68], trunk: 166 }, behind: <Wall x={41} />, arrows: <Arrow from={[-26, -124]} to={[2, -124]} /> }), at: { x: 104, z: 1.05 } },
  doorway_stretch: { ...upright({ hip: [0, STAND + 2], trunk: 172, legs: [[30, 8], [-18, -30]], arms: [{ via: [15, -108], to: [20, -129] }, { via: [17, -108], to: [22, -129] }], hands: [180, 180] }, { start: { hip: [-12, STAND + 1], trunk: 180, legs: [{ to: [4, -5] }, { to: [-22, -5] }], feet: [90, 80], arms: [{ via: [10, -104], to: [18, -127] }, { via: [12, -104], to: [20, -127] }] }, behind: box(22, -150, 11, 150, COLOR.wood, 1), arrows: <Arrow from={[46, -84]} to={[76, -84]} /> }), at: { x: 98, z: 1.04 } },
  band_row: { ...upright({ arms: [[-42, 84], [-38, 84]] }, { start: { arms: [[62, 84], [62, 84]] }, behind: <Wall x={66} h={130} />, held: (p) => line(handOf(p), [66, -86], COLOR.cloth, 3), arrows: <Arrow from={[52, -112]} to={[22, -112]} /> }), at: { x: 92, z: 1.08 } },
  arm_pendulum: {
    at: { x: 84, z: 1.24 }, behind: <Table x={44} w={44} h={52} />,
    pose: { hip: [0, STAND + 3], trunk: 118, head: 116, legs: [{ to: [2, -5] }, { to: [-8, -5] }], arms: [[12, 14], { to: [60, -56], out: 1 }], hands: [null, 90] },
    start: { arms: [[-32, -30], { to: [60, -56], out: 1 }] },
    arrows: <Arrow from={[14, -28]} to={[46, -22]} by={[30, -14]} w={4} />,
  },
  forward_bend: { ...upright({ hip: [-6, STAND], trunk: 74, head: 66, curve: 6, legs: [[-3, 2], [-4, 1]], arms: [[8, 6], [10, 8]] }, { start: { hip: [0, STAND], trunk: 180, head: 180, curve: 0, legs: [[2, 0], [-1, -1]], arms: [[4, 10], [-2, 6]] }, arrows: <Arrow from={[28, -132]} to={[58, -90]} by={[58, -122]} /> }), at: { x: 104, z: 1.1 } },
  back_bend: upright({ hip: [5, STAND], trunk: 202, head: 212, curve: -7, legs: [[-4, -6], [-6, -6]], arms: [{ to: [-5, -72], out: 1 }, { to: [-3, -72], out: 1 }] }, {
    start: { hip: [0, STAND], trunk: 180, head: 180, curve: 0, legs: [[2, 0], [-1, -1]] },
    arrows: <Arrow from={[-2, -146]} to={[-42, -126]} by={[-28, -146]} />, at: { ...UPRIGHT, z: 1.04 },
  }),
  side_bend: facing({ trunk: 156, arms: [[-16, 6], [2, 4]], legs: [[-6, 0], [6, 0]] }, {
    start: { trunk: 180, arms: [[-12, -4], [12, 4]] },
    arrows: <Arrow from={[14, -142]} to={[50, -118]} by={[42, -140]} />, at: { z: 1.04 },
  }),
  heel_raise: atCounter({ hip: [0, STAND - 8], legs: [[2, 0], [-1, -1]], feet: [44, 44], arms: [{ to: HOLD }, { to: [33, -71] }] }, {
    start: { hip: [0, STAND], feet: [90, 90] },
    arrows: <Arrow from={[-26, -8]} to={[-26, -36]} />,
  }),
  heel_raise_one: atCounter({ hip: [0, STAND - 8], legs: [[2, 0], [12, -62]], feet: [44, 30] }, {
    start: { hip: [0, STAND], feet: [90, 30] },
    arrows: <Arrow from={[-38, -8]} to={[-38, -36]} />,
  }),
  toe_raise: atCounter({ feet: [122, 122] }, { start: { feet: [90, 90] }, noShadow: true, arrows: <Arrow from={[24, -6]} to={[24, -34]} /> }),
  heel_walk: { ...upright({ ...WALK[0], legs: [[22, 6], [-12, -14]], feet: [128, 120] }, { cycle: [{ legs: [[22, 6], [-12, -14]], feet: [128, 120] }, { legs: [[2, -2], [18, -26]], feet: [122, 118] }, { legs: [[-12, -14], [22, 6]], feet: [120, 128] }, { legs: [[18, -26], [2, -2]], feet: [118, 122] }], arrows: <Arrow from={[44, -84]} to={[76, -84]} /> }), at: { x: 104, z: 1.08 } },
  toe_walk: { ...upright({ ...WALK[0], hip: [0, STAND - 8], legs: [[20, 4], [-12, -18]], feet: [46, 30] }, { cycle: [{ legs: [[20, 4], [-12, -18]], feet: [46, 30] }, { legs: [[2, -2], [18, -34]], feet: [44, 34] }, { legs: [[-12, -18], [20, 4]], feet: [30, 46] }, { legs: [[18, -34], [2, -2]], feet: [34, 44] }], arrows: <Arrow from={[44, -84]} to={[76, -84]} /> }), at: { x: 104, z: 1.04 } },
  walking: { ...upright(walkPose, { cycle: WALK, arrows: <Arrow from={[46, -84]} to={[80, -84]} /> }), at: { x: 104, z: 1.09 } },
  walk_helper: { ...upright(walkPose, { cycle: WALK, others: [{ who: "helper", hip: [-34, STAND], arms: [[-26, -8], { to: [-4, -84], out: 1 }], legs: [[24, 6], [-14, -30]] }], arrows: <Arrow from={[46, -84]} to={[80, -84]} /> }), at: { x: 112, z: 1.09 } },
  walk_to_mark: { ...upright(walkPose, { cycle: WALK, behind: <>{line([-54, 1], [-54, 5], COLOR.arrow, 3)}<Cone x={88} /></>, arrows: <Arrow from={[42, -88]} to={[88, -88]} /> }), at: { x: 88, z: 1.09 } },
  walk_turn_back: { ...upright(walkPose, { cycle: WALK, behind: <><Chair x={-48} /><Cone x={76} /></>, arrows: <Arrow from={[40, -92]} to={[40, -58]} by={[104, -76]} /> }), at: { x: 98, z: 1.06 } },
  big_steps: { ...upright({ hip: [0, STAND + 8], legs: [[42, 12], [-28, -48]], arms: [[-44, -20], [48, 72]] }, { cycle: [{ hip: [0, STAND + 8], legs: [[42, 12], [-28, -48]], arms: [[-44, -20], [48, 72]] }, { hip: [0, STAND], legs: [[2, -2], [44, -30]], arms: [[-4, 10], [6, 20]] }, { hip: [0, STAND + 8], legs: [[-28, -48], [42, 12]], arms: [[48, 72], [-44, -20]] }, { hip: [0, STAND], legs: [[44, -30], [2, -2]], arms: [[6, 20], [-4, 10]] }], behind: <>{[-74, -28, 38, 84].map((x) => <g key={x}>{box(x, 0, 9, 4, COLOR.arrow, 1.5)}</g>)}</>, arrows: <Arrow from={[34, -128]} to={[72, -128]} /> }), at: { x: 104, z: 1.12 } },
  walk_back: { ...upright({ ...walkPose, arms: [{ to: [24, -72], out: 1 }, [-6, 4]] }, { cycle: WALK.map((k) => ({ legs: k.legs })).reverse(), behind: <Counter x={20} w={74} />, arrows: <Arrow from={[-30, -86]} to={[-68, -86]} /> }), at: { x: 124, z: 1.09 } },
  side_steps: facing({ hip: [8, STAND + 3], legs: [{ to: [-10, -5] }, { to: [34, -5], out: -1 }], arms: [[-14, -6], [16, 8]] }, {
    start: { hip: [0, STAND], legs: [{ to: [-10, -5] }, { to: [8, -5], out: -1 }] },
    arrows: <Arrow from={[34, -30]} to={[66, -30]} />, at: { ...UPRIGHT, x: 106 },
  }),
  wide_turn: { ...facing({ look: 0.8 }, { behind: <path d="M-66 -4A66 11 0 0 0 66 -4A66 11 0 0 0 -66 -4" fill="none" stroke="#7d98a1" strokeWidth="2.6" strokeDasharray="1 7" strokeLinecap="round" />, arrows: <><Arrow from={[-58, -20]} to={[-40, 8]} by={[-68, 4]} /><Arrow from={[40, 8]} to={[62, -20]} by={[68, 4]} /></> }), at: { y: 154, z: 1 } },
  turn_spot: { ...facing({ look: 0.8 }, { start: { look: -0.8 }, noShadow: true, arrows: <><Arrow from={[-34, -30]} to={[40, -30]} by={[2, 0]} w={5} /></> }), at: { z: 1.05 } },
  heel_to_toe_stand: atCounter({ legs: [[13, 9], [-9, -13]], arms: [{ to: HOLD }, [-20, -8]] }, { front: <circle cx="3" cy="-3" r="5.5" fill="none" stroke={COLOR.arrow} strokeWidth="3" /> }),
  heel_to_toe_walk: { ...upright({ legs: [[13, 9], [-9, -13]], arms: [[-52, -46], [56, 62]] }, { cycle: [{ legs: [[13, 9], [-9, -13]], arms: [[-52, -46], [56, 62]] }, { legs: [[2, -2], [20, -30]] , arms: [[-44, -38], [48, 54]] }, { legs: [[-9, -13], [13, 9]], arms: [[56, 62], [-52, -46]] }, { legs: [[20, -30], [2, -2]], arms: [[48, 54], [-44, -38]] }], behind: box(-88, 0, 176, 3.5, COLOR.arrow, 1.5), arrows: <Arrow from={[42, -124]} to={[78, -124]} /> }), at: { x: 104, z: 1.09 } },
  one_leg_stand: atCounter({ legs: [[1, 0], [44, -44]] }, { start: { legs: [[1, 0], [-2, -1]] }, noShadow: true, arrows: <Arrow from={[-28, -12]} to={[-28, -40]} /> }),
  one_leg_front: facing({ hip: [-4, STAND], legs: [{ to: [-6, -5] }, { via: [10, -46], to: [12, -24] }], arms: [[-22, -12], [22, 12]] }, { start: { hip: [0, STAND], legs: [{ to: [-8, -5] }, { via: [7, -37], to: [8, -5] }] }, noShadow: true, arrows: <Arrow from={[34, -10]} to={[34, -40]} /> }),
  balance_helper: { ...facing({ legs: [{ to: [-4.5, -5] }, { to: [4.5, -5], out: -1 }], arms: [[-16, -8], [16, 8]] }, { others: [helperBeside(44, [18, -84], -1)] }), at: { x: 100, z: 1.09 } },
  feet_together: facing({ legs: [{ to: [-4.5, -5] }, { to: [4.5, -5], out: -1 }] }, {}),
  feet_together_shut: facing({ legs: [{ to: [-4.5, -5] }, { to: [4.5, -5], out: -1 }], eyesShut: true }, {}),
  march: { ...upright({ legs: [[84, 0], [0, 0]], arms: [[-30, 30], [34, 80]] }, { cycle: [{ legs: [[84, 0], [0, 0]], arms: [[-30, 30], [34, 80]] }, { legs: [[2, 0], [0, 0]], arms: [[0, 40], [2, 44]] }, { legs: [[0, 0], [84, 0]], arms: [[34, 80], [-30, 30]] }, { legs: [[0, 0], [2, 0]], arms: [[2, 44], [0, 40]] }], arrows: <Arrow from={[54, -44]} to={[54, -76]} /> }) },
  hop: atCounter({ hip: [0, STAND - 14], legs: [[8, -8], [8, -50]], feet: [48, 40] }, { start: { hip: [0, STAND + 4], legs: [[18, -16], [12, -60]], feet: [90, 40] }, at: { x: 104, z: 0.98 }, arrows: <Arrow from={[-38, -14]} to={[-38, -46]} /> }),
  standing_leg_side: { ...facing({ legs: [[-3, 0], [36, 34]], arms: [[-34, -40], [16, 8]] }, { start: { legs: [[-3, 0], [3, 0]] }, behind: <g transform="translate(-38 0) scale(-1 1)"><Counter x={0} w={34} /></g>, arrows: <Arrow from={[28, -8]} to={[60, -28]} by={[50, -10]} /> }), at: { x: 126, z: 1.09 } },
  standing_leg_back: atCounter({ trunk: 176, legs: [[-34, -36], [1, 0]] }, { start: { trunk: 180, legs: [[2, 0], [1, 0]] }, arrows: <Arrow from={[-22, -8]} to={[-56, -26]} by={[-46, -10]} /> }),
  hamstring_curl: atCounter({ legs: [[2, -96], [1, 0]] }, { start: { legs: [[2, 0], [1, 0]] }, arrows: <Arrow from={[-20, -8]} to={[-42, -48]} by={[-46, -18]} /> }),
  thigh_stretch: atCounter({ legs: [[-4, -158], [1, 0]], arms: [{ to: [-10, -60], out: 1 }, { to: HOLD }], hands: [-40, null] }, { noShadow: true, start: { legs: [[2, -110], [1, 0]], arms: [{ to: [-20, -56], out: 1 }, { to: HOLD }] }, arrows: <Arrow from={[-48, -36]} to={[-30, -62]} by={[-48, -56]} /> }),
  mini_squat: atCounter({ hip: [-13, -56], trunk: 162, legs: [{ to: [0, -5] }, { to: [2, -5] }] }, { start: { hip: [0, STAND], trunk: 180 }, arrows: <Arrow from={[-44, -96]} to={[-44, -66]} /> }),
  split_squat: atCounter({ hip: [-14, -50], legs: [{ to: [14, -5] }, { via: [-20, -18], to: [-46, -8] }], feet: [90, 44] }, { start: { hip: [-12, -62], legs: [{ to: [14, -5] }, { via: [-24, -34], to: [-46, -8] }], feet: [90, 44] }, arrows: <Arrow from={[-52, -92]} to={[-52, -62]} />, at: { ...UPRIGHT, x: 114 } }),
  wall_sit: { ...upright({ hip: [0, -46], legs: [{ to: [30, -5] }, { to: [32, -5] }], arms: [[14, 20], [14, 20]] }, { start: { hip: [0, STAND + 2], legs: [{ to: [26, -5] }, { to: [28, -5] }] }, behind: <Wall x={-20} />, arrows: <Arrow from={[56, -100]} to={[56, -68]} /> }), at: { x: 104, z: 1.09 } },
  calf_stretch_wall: { ...upright({ hip: [-4, -66], trunk: 160, legs: [{ to: [16, -5] }, { to: [-36, -5] }], feet: [90, 90], arms: [{ to: [36, -92], out: -1 }, { to: [36, -90], out: -1 }], hands: [178, 178] }, { start: { hip: [-12, -66], trunk: 168 }, behind: <Wall x={41} />, arrows: <><Arrow from={[-54, -42]} to={[-54, -16]} /></> }), at: { x: 112, z: 1.05 } },
  knee_to_wall: { ...upright({ hip: [2, -62], trunk: 176, legs: [{ via: [32, -34], to: [18, -5] }, { to: [-26, -5] }], feet: [90, 90], arms: [{ to: [36, -100], out: -1 }, { to: [36, -98], out: -1 }], hands: [178, 178] }, { start: { hip: [-10, -64], legs: [{ via: [16, -36], to: [18, -5] }, { to: [-26, -5] }] }, behind: <Wall x={41} />, arrows: <Arrow from={[4, -30]} to={[28, -20]} w={4} /> }), at: { x: 108, z: 1.09 } },
  step_up: { ...upright({ hip: [18, STAND - 14], legs: [[1, 0], [-10, -34]], arms: [{ to: [34, -86], out: 1 }, [-10, 6]] }, { start: { hip: [-6, STAND + 1], legs: [{ to: [18, -20] }, { to: [-12, -5] }], feet: [90, 90], arms: [{ to: [12, -78], out: 1 }, [-10, 6]] }, behind: <>{box(4, -15, 62, 15, "#aebbc2", 1)}<Rail from={[-2, -72]} to={[62, -92]} /></>, arrows: <Arrow from={[-34, -30]} to={[-34, -68]} /> }), at: { x: 100, z: 0.98 } },
  step_down: { ...upright({ hip: [-4, STAND - 8], trunk: 174, legs: [{ to: [22, -5] }, { to: [-8, -20] }], feet: [100, 90], arms: [[14, 30], { to: [22, -80], out: 1 }] }, { start: { hip: [-6, STAND - 15], legs: [{ to: [2, -20] }, { to: [-8, -20] }], feet: [90, 90] }, behind: <>{box(-64, -15, 72, 15, "#aebbc2", 1)}<Rail from={[36, -70]} to={[-58, -90]} /></>, arrows: <Arrow from={[44, -48]} to={[44, -16]} /> }), at: { x: 112, z: 0.98 } },
  step_tap: { ...upright({ legs: [{ to: [22, -21] }, [0, 0]], feet: [90, 90] }, { start: { legs: [{ to: [4, -5] }, [0, 0]] }, behind: box(14, -15, 44, 15, "#aebbc2", 1), arrows: <><Arrow from={[34, -58]} to={[34, -32]} w={4} /></> }), at: { x: 104, z: 1.09 } },
  heel_drop_step: { ...upright({ hip: [0, STAND - 13], feet: [112, 112], legs: [[2, 0], [-1, -1]], arms: [{ to: [32, -84], out: 1 }, { to: [33, -84], out: 1 }] }, { start: { hip: [0, STAND - 19], feet: [90, 90] }, noShadow: true, behind: <>{box(6, -15, 58, 15, "#aebbc2", 1)}<Rail from={[36, -84]} to={[62, -84]} /></>, arrows: <Arrow from={[-24, -44]} to={[-24, -14]} /> }), at: { x: 104, z: 1 } },
  stairs: { ...upright({ hip: [2, STAND - 12], trunk: 174, legs: [{ to: [20, -35] }, { to: [-10, -20] }], feet: [90, 90], arms: [{ to: [26, -98], out: 1 }, [-14, 10]] }, { start: { hip: [-14, STAND - 6], legs: [{ to: [-8, -20] }, { to: [-26, -5] }], feet: [90, 80], arms: [{ to: [10, -88], out: 1 }, [-14, 10]] }, noShadow: true, behind: <><Steps x={-20} n={4} w={27} h={15} /><Rail from={[-30, -66]} to={[74, -124]} /></>, arrows: <Arrow from={[-62, -78]} to={[-34, -100]} /> }), at: { x: 106, z: 0.95 } },
  floor_rise: { at: { x: 104, z: 1.24 }, behind: <><Mat from={-52} to={22} /><g transform="translate(54 0) scale(-1 1)"><Chair /></g></>, pose: { hip: [-8, -38], trunk: 146, head: 156, legs: [{ to: [18, -5] }, [-10, -88]], feet: [90, -84], arms: [{ to: [36, -32], out: -1 }, { to: [38, -32], out: -1 }], hands: [90, 90] }, start: { hip: [-20, -26], trunk: 142, legs: [{ to: [8, -5] }, [36, -86]] }, noShadow: true, arrows: <Arrow from={[-38, -52]} to={[-38, -84]} /> },
  talking: {
    at: { x: 78, z: 1.18 }, behind: <><Chair /><g transform="translate(72 0) scale(-1 1)"><Chair /></g></>,
    pose: { ...sit, arms: [[20, 118], [18, 66]] }, start: { arms: [[18, 72], [18, 66]] }, noShadow: true,
    others: [{ ...sit, who: "helper", hip: [72, SIT], flip: true, legs: [[-90, 0], [-88, -1]], arms: [[-20, -70], [-18, -66]] }],
    front: <g><path d="M22 -128H52A6 6 0 0 1 58 -122V-112A6 6 0 0 1 52 -106H34L25 -99V-106H22A6 6 0 0 1 16 -112V-122A6 6 0 0 1 22 -128Z" fill={COLOR.white} stroke="#5b8f98" strokeWidth="1.6" />{[28, 37, 46].map((x) => <circle key={x} cx={x} cy="-117" r="2.4" fill="#0f9488" />)}</g>,
  },

  // Children and babies
  child_stand: { at: { x: 92, z: 1.16 }, pose: { ...kid, view: "front", arms: [[-34, -20], [34, 20]] }, others: [{ who: "helper", hip: [62, -36], flip: true, trunk: 188, legs: [[-88, 0], [4, 90]], feet: [-90, 84], arms: [{ to: [30, -62], out: -1 }, { to: [30, -50], out: -1 }] }] },
  child_steps: { at: { x: 70, z: 1.14 }, pose: { ...kid, arms: [[70, 84], [60, 76]], legs: [[24, 6], [-14, -34]] }, cycle: [{ legs: [[24, 6], [-14, -34]] }, { legs: [[2, -2], [20, -40]] }, { legs: [[-14, -34], [24, 6]] }, { legs: [[20, -40], [2, -2]] }], others: [{ who: "helper", hip: [84, -36], flip: true, trunk: 188, legs: [[-88, 0], [4, 90]], feet: [-90, 84], arms: [[-84, -92], [-70, -84]] }], arrows: <Arrow from={[22, -24]} to={[46, -24]} /> },
  child_walk: { at: { x: 104, z: 1.2 }, pose: { ...kid, ...WALK[0] }, cycle: WALK, arrows: <Arrow from={[40, -70]} to={[72, -70]} /> },
  child_heel_walk: { at: { x: 104, z: 1.2 }, pose: { ...kid, arms: [[-26, -8], [26, 46]], legs: [[20, 6], [-12, -14]], feet: [128, 120] }, cycle: [{ legs: [[20, 6], [-12, -14]], feet: [128, 120] }, { legs: [[2, -2], [18, -26]], feet: [122, 118] }, { legs: [[-12, -14], [20, 6]], feet: [120, 128] }, { legs: [[18, -26], [2, -2]], feet: [118, 122] }], arrows: <Arrow from={[40, -70]} to={[72, -70]} /> },
  child_stairs: { at: { x: 96, z: 1.1 }, pose: { ...kid, hip: [0, CHILD_STAND - 11], legs: [{ to: [16, -31] }, { to: [-8, -18] }], feet: [90, 90], arms: [{ to: [22, -72], out: 1 }, [-14, 10]] }, start: { hip: [-14, CHILD_STAND - 6], legs: [{ to: [-8, -18] }, { to: [-24, -5] }] }, noShadow: true, behind: <><Steps x={-18} n={3} w={24} h={13} end={18} /><Rail from={[-26, -46]} to={[56, -92]} /></>, arrows: <Arrow from={[-52, -70]} to={[-28, -88]} /> },
  hop_child: { at: { z: 1.08 }, pose: { ...kid, hip: [0, CHILD_STAND - 16], legs: [[8, -8], [20, -60]], feet: [46, 30], arms: [[-50, -30], [54, 70]] }, start: { hip: [0, CHILD_STAND + 5], legs: [[24, -20], [24, -60]], feet: [90, 30], arms: [[-24, 0], [28, 50]] }, arrows: <Arrow from={[-44, -16]} to={[-44, -50]} /> },
  catch_ball: { at: { x: 84, z: 1.2 }, pose: { ...kid, arms: [[58, 98], [52, 94]] }, start: { arms: [[40, 80], [36, 78]] }, noShadow: true, front: <Ball at={[62, -72]} r={9} />, arrows: <><Arrow from={[108, -96]} to={[78, -82]} by={[94, -98]} /></> },
  kick_ball: { at: { x: 92, z: 1.2 }, pose: { ...kid, trunk: 188, legs: [[48, 34], [-4, -4]], feet: [110, 90], arms: [[-40, -10], [44, 70]] }, noShadow: true, start: { trunk: 176, legs: [[-28, -60], [-2, -2]], feet: [40, 90], arms: [[30, 60], [-30, 0]] }, front: <Ball at={[52, -9]} r={9} />, arrows: <Arrow from={[66, -20]} to={[96, -30]} /> },
  cushion_stand: { at: { z: 1.2 }, pose: { ...kid, view: "front", hip: [0, CHILD_STAND - 9], arms: [[-80, -96], [80, 96]] }, start: { trunk: 176, arms: [[-66, -84], [94, 106]] }, noShadow: true, behind: box(-28, -11, 56, 12, COLOR.cloth, 6) },
  frog_jump: { at: { x: 84, z: 1.26 }, pose: { ...kid, hip: [46, -52], trunk: 146, legs: [[44, -30], [40, -34]], feet: [50, 46], arms: [[120, 130], [116, 126]] }, start: { hip: [-10, -22], trunk: 150, legs: [{ to: [2, -5] }, { to: [4, -5] }], feet: [90, 90], arms: [{ to: [18, -8], out: -1 }, { to: [20, -8], out: -1 }] }, arrows: <Arrow from={[-12, -84]} to={[30, -104]} by={[2, -108]} /> },
  squat_pick_up: { at: { x: 100, z: 1.4 }, pose: { ...kid, hip: [-12, -22], trunk: 148, head: 140, legs: [{ to: [0, -5] }, { to: [2, -5] }], arms: [{ to: [30, -14], out: 1 }, { to: [32, -14], out: 1 }] }, start: { hip: [0, CHILD_STAND], trunk: 180, head: 180, legs: [[2, 0], [-1, -1]], arms: [[8, 16], [4, 12]] }, noShadow: true, front: <Teddy at={[39, -7]} />, arrows: <Arrow from={[-42, -74]} to={[-42, -44]} /> },
  step_over: { at: { x: 96, z: 1.18 }, pose: { ...kid, legs: [[82, 26], [-4, -6]], feet: [104, 90], arms: [[-36, -10], [40, 64]] }, start: { legs: [[10, -10], [-4, -6]], feet: [90, 90] }, noShadow: true, front: <Teddy at={[31, -7]} />, arrows: <Arrow from={[10, -76]} to={[62, -34]} by={[58, -82]} /> },
  crawl: { at: { x: 92, y: 150, z: 1.4 }, behind: <><Mat from={-70} to={84} /><path d="M48 0V-28A20 20 0 0 1 88 -28V0" fill="#cfe3f5" stroke={COLOR.mat} strokeWidth="6" /></>, pose: { ...quad, who: "child", hip: [-22, -31], trunk: 95, head: 124, legs: [[24, -84], [-14, -92]], arms: [{ to: [4, -5] }, { to: [22, -5] }] }, cycle: [{ legs: [[24, -84], [-14, -92]], arms: [{ to: [4, -5] }, { to: [22, -5] }] }, { legs: [[-14, -92], [24, -84]], arms: [{ to: [22, -5] }, { to: [4, -5] }] }], arrows: <Arrow from={[-20, -70]} to={[14, -70]} /> },
  bear_walk: { at: { x: 100, z: 1.4 }, pose: { ...quad, who: "child", hip: [-20, -52], trunk: 64, head: 70, legs: [[18, 4], [-10, -8]], feet: [90, 80], arms: [{ to: [24, -5] }, { to: [36, -5] }], bare: false }, cycle: [{ legs: [[18, 4], [-10, -8]], arms: [{ to: [24, -5] }, { to: [36, -5] }] }, { legs: [[-10, -8], [18, 4]], arms: [{ to: [36, -5] }, { to: [24, -5] }] }], arrows: <Arrow from={[-10, -84]} to={[26, -84]} /> },
  tummy_time: { at: { x: 108, y: 140, z: 1.7 }, behind: <Mat from={-58} to={62} />, pose: { ...prone, who: "baby", hip: [-14, -9], trunk: 112, head: 158, nod: 8, arms: [{ to: [28, -4], out: -1 }, { to: [30, -4], out: -1 }], legs: [[-90, -98], [-90, -84]], feet: [-90, -80] }, start: { trunk: 96, head: 104, arms: [{ to: [30, -4], out: -1 }, { to: [32, -4], out: -1 }] }, front: <Ball at={[52, -8]} />, arrows: <Arrow from={[44, -26]} to={[38, -58]} by={[52, -46]} /> },
  baby_head_turn: { at: { x: 128, y: 114, z: 1.55 }, behind: <FromAbove />, pose: { view: "front", who: "baby", hip: [6, -13], trunk: -90, look: 0.9, legs: [{ via: [22, -4], to: [30, -12] }, { via: [22, -26], to: [32, -20] }], feet: [90, 90], arms: [[10, 30], [168, 150]] }, start: { look: -0.9 }, noShadow: true, front: <g transform="scale(.8)"><Teddy at={[-58, -46]} /></g>, arrows: <Arrow from={[-22, 12]} to={[-52, 4]} by={[-42, 18]} w={3.6} /> },
  baby_roll: { at: { x: 124, y: 114, z: 1.5 }, behind: <FromAbove />, pose: { view: "front", who: "baby", hip: [6, -14], trunk: -90, look: 0.7, legs: [{ via: [22, -6], to: [34, -5] }, { via: [18, -30], to: [30, -30] }], feet: [90, 90], arms: [[-150, -130], [150, 120]] }, start: { look: 0, legs: [{ via: [22, -6], to: [34, -8] }, { via: [22, -22], to: [34, -20] }] }, noShadow: true, front: <g transform="scale(.8)"><Teddy at={[-80, -40]} /></g>, arrows: <Arrow from={[34, -46]} to={[-10, -50]} by={[12, -70]} w={4} /> },
  baby_side_lying: { at: { x: 124, y: 136, z: 1.8 }, behind: <><Mat from={-54} to={48} />{box(-26, -34, 62, 8, COLOR.cloth, 4)}</>, pose: { view: "front", who: "baby", hip: [6, -13], trunk: -90, look: 0.3, legs: [{ via: [20, -6], to: [32, -4] }, { via: [22, -14], to: [34, -10] }], feet: [70, 70], arms: [{ via: [-16, -6], to: [-4, -4] }, { via: [-10, -10], to: [2, -6] }] }, start: { arms: [{ via: [-16, -6], to: [-8, -4] }, { via: [-10, -12], to: [-2, -10] }] }, noShadow: true, front: <g transform="scale(.8)"><Teddy at={[14, -7]} /></g> },
} satisfies Record<PersonPictureKey, SceneDef>;

export const sceneOf = (key: PersonPictureKey): SceneDef => SCENES[key];
