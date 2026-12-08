import type { ReactNode } from "react";
import type { ExercisePicture as PictureKey } from "@/lib/exerciseLibrary";
import { exercisePictureAlt } from "@/lib/exercisePictureLabels";

// The home-exercise pictures (Health Profile redesign, phase 7d-2, and
// "Check, find, treat", December 2026): plain
// line-and-blob figures in the same style as the position pictures
// (src/components/patient/session/PositionPicture.tsx): a round head, a
// rounded body, thick round-ended limbs. A faint "start" figure and a
// solid "finish" figure with an arrow show the movement; a few flat props
// (chair, mat, wall, step) set the scene. One shared figure, so all of them read
// as one set. Colours come from three CSS variables the `tone` prop sets, so
// the same drawing reads on the dark companion screen, the light dashboard
// and the therapist's cockpit. Display only: no text, nothing to press.

type Pt = readonly [number, number];
type Limb = readonly Pt[];
type Pose = {
  head: Pt;
  neck: Pt;
  hip: Pt;
  /** Two points (elbow, hand) start at the shoulder; three start where given. */
  arms: readonly [Limb, Limb];
  /** Two points (knee, foot) start at the hip; three start where given. */
  legs: readonly [Limb, Limb];
  /** A toe point per leg, when the foot shows. */
  toes?: readonly [Pt | null, Pt | null];
};

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const path = (pts: readonly Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");

function Limbs({ pose, which }: { pose: Pose; which: 0 | 1 }) {
  const shoulder = lerp(pose.neck, pose.hip, 0.1);
  const arm = pose.arms[which];
  const leg = pose.legs[which];
  const armPts = arm.length === 2 ? [shoulder, ...arm] : arm;
  const legPts = leg.length === 2 ? [pose.hip, ...leg] : leg;
  const toe = pose.toes?.[which] ?? null;
  const foot = legPts[legPts.length - 1];
  return (
    <>
      <path d={path(legPts)} strokeWidth="9" />
      {toe && <path d={path([foot, toe])} strokeWidth="7" />}
      <path d={path(armPts)} strokeWidth="7" />
    </>
  );
}

function Figure({ pose, ghost = false, size = 1 }: { pose: Pose; ghost?: boolean; size?: number }) {
  const body = (
    <g fill="none" stroke="var(--ex-body)" strokeLinecap="round" strokeLinejoin="round">
      <g opacity="0.62">
        <Limbs pose={pose} which={1} />
      </g>
      <path d={path([pose.neck, pose.hip])} strokeWidth="17" />
      <Limbs pose={pose} which={0} />
      <circle cx={pose.head[0]} cy={pose.head[1]} r="11" fill="var(--ex-body)" stroke="none" />
    </g>
  );
  const wrapped =
    size === 1 ? (
      body
    ) : (
      <g transform={`translate(${pose.hip[0]} 152) scale(${size}) translate(${-pose.hip[0]} -152)`}>{body}</g>
    );
  return ghost ? <g opacity="0.3">{wrapped}</g> : wrapped;
}

/** A curved or straight arrow, the head turned to the way the line ends. */
function Arrow({ from, to, bend }: { from: Pt; to: Pt; bend?: Pt }) {
  const c = bend ?? lerp(from, to, 0.5);
  const dx = to[0] - c[0];
  const dy = to[1] - c[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const size = 8;
  const left: Pt = [to[0] - ux * size - uy * size * 0.6, to[1] - uy * size + ux * size * 0.6];
  const right: Pt = [to[0] - ux * size + uy * size * 0.6, to[1] - uy * size - ux * size * 0.6];
  return (
    <g fill="none" stroke="var(--ex-accent)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={bend ? `M${from[0]} ${from[1]} Q${bend[0]} ${bend[1]} ${to[0]} ${to[1]}` : `M${from[0]} ${from[1]} L${to[0]} ${to[1]}`} />
      <path d={`M${left[0]} ${left[1]} L${to[0]} ${to[1]} L${right[0]} ${right[1]}`} />
    </g>
  );
}

const prop = { fill: "var(--ex-prop)" } as const;
const propLine = { stroke: "var(--ex-prop)", strokeLinecap: "round", fill: "none" } as const;

function Floor() {
  return <rect x="12" y="152" width="176" height="5" rx="2.5" {...prop} />;
}
function Mat() {
  return <rect x="8" y="141" width="184" height="9" rx="4.5" {...prop} />;
}
/** A chair facing right, seat top at y 110, back on the left. */
function Chair({ x = 56 }: { x?: number }) {
  return (
    <g {...prop}>
      <rect x={x} y="110" width="64" height="7" rx="3" />
      <rect x={x} y="62" width="7" height="55" rx="3" />
      <rect x={x + 2} y="116" width="6" height="36" rx="3" />
      <rect x={x + 54} y="116" width="6" height="36" rx="3" />
    </g>
  );
}
/** A chair back or counter to hold, on the right of a standing figure. */
/** A table on the right of a seated figure, top at y 96. */
function Table() {
  return (
    <g {...prop}>
      <rect x="118" y="96" width="74" height="7" rx="3" />
      <rect x="180" y="102" width="6" height="50" rx="3" />
    </g>
  );
}
/** A seat seen from the front, behind a seated-front figure. */
function SeatFront() {
  return (
    <g {...prop}>
      <rect x="70" y="108" width="60" height="7" rx="3" />
      <rect x="74" y="114" width="6" height="38" rx="3" />
      <rect x="120" y="114" width="6" height="38" rx="3" />
    </g>
  );
}
function Support({ x = 140 }: { x?: number }) {
  return (
    <g {...prop}>
      <rect x={x} y="88" width="40" height="7" rx="3.5" />
      <rect x={x + 4} y="94" width="6" height="58" rx="3" />
      <rect x={x + 30} y="94" width="6" height="58" rx="3" />
    </g>
  );
}

// --- Shared poses ----------------------------------------------------------------------------

const standFront: Pose = {
  head: [100, 26],
  neck: [100, 42],
  hip: [100, 96],
  arms: [
    [[90, 48], [80, 70], [78, 92]],
    [[110, 48], [120, 70], [122, 92]],
  ],
  legs: [
    [[94, 96], [93, 124], [92, 150]],
    [[106, 96], [107, 124], [108, 150]],
  ],
};

const standSide: Pose = {
  head: [100, 26],
  neck: [100, 42],
  hip: [98, 96],
  arms: [
    [[100, 68], [102, 90]],
    [[102, 68], [104, 90]],
  ],
  legs: [
    [[99, 124], [98, 150]],
    [[101, 124], [102, 150]],
  ],
  toes: [[110, 150], [114, 150]],
};

const seated: Pose = {
  head: [84, 36],
  neck: [84, 52],
  hip: [84, 102],
  arms: [
    [[96, 78], [112, 98]],
    [[98, 78], [114, 98]],
  ],
  legs: [
    [[118, 104], [120, 146]],
    [[122, 104], [124, 146]],
  ],
  toes: [[132, 148], [136, 148]],
};

const lying: Pose = {
  head: [26, 128],
  neck: [40, 129],
  hip: [88, 129],
  arms: [
    [[62, 134], [84, 134]],
    [[64, 133], [86, 133]],
  ],
  legs: [
    [[122, 129], [156, 129]],
    [[122, 129], [156, 129]],
  ],
  toes: [[162, 121], null],
};

/** On hands and knees, facing right. */
const quad: Pose = {
  head: [150, 82],
  neck: [136, 88],
  hip: [72, 92],
  arms: [
    [[138, 116], [138, 140]],
    [[134, 116], [134, 140]],
  ],
  legs: [
    [[72, 140], [42, 141]],
    [[76, 140], [46, 141]],
  ],
};

/** Lying on the tummy, head on the left. */
const prone: Pose = {
  head: [28, 128],
  neck: [42, 132],
  hip: [92, 134],
  arms: [
    [[50, 136], [56, 139]],
    [[52, 137], [58, 139]],
  ],
  legs: [
    [[126, 135], [158, 136]],
    [[126, 136], [158, 137]],
  ],
};

/** Sitting, seen from the front. */
const seatedFront: Pose = {
  head: [100, 42],
  neck: [100, 58],
  hip: [100, 108],
  arms: [
    [[86, 84], [88, 104]],
    [[114, 84], [112, 104]],
  ],
  legs: [
    [[90, 112], [88, 150]],
    [[110, 112], [112, 150]],
  ],
};

/** Standing with the back to a wall on the left, arms bent up on it. */
const wallStand: Pose = {
  head: [82, 26],
  neck: [82, 42],
  hip: [82, 96],
  arms: [
    [[80, 34], [80, 14]],
    [[82, 34], [82, 14]],
  ],
  legs: [
    [[84, 124], [86, 150]],
    [[86, 124], [88, 150]],
  ],
  toes: [[98, 150], [100, 150]],
};

/** Leaning on a wall on the right; `bend` brings the chest in. */
const pushUp = (bend: number): Pose => ({
  head: [140 + bend, 34],
  neck: [130 + bend * 0.8, 46],
  hip: [104 + bend * 0.3, 98],
  arms: [
    [[150 - bend * 0.4, 70 - bend], [162, 52]],
    [[148 - bend * 0.4, 72 - bend], [162, 54]],
  ],
  legs: [
    [[90, 124], [78, 150]],
    [[92, 124], [80, 150]],
  ],
  toes: [[90, 150], [92, 150]],
});

const withPose = (base: Pose, over: Partial<Pose>): Pose => ({ ...base, ...over });

// --- The scenes ---------------------------------------------------------------------------------

function Scene({ picture }: { picture: string }): ReactNode {
  switch (picture) {
    case "thigh_tighten":
      return (
        <>
          <Mat />
          <Figure pose={withPose(lying, { legs: [[[122, 129], [156, 129]], [[116, 106], [128, 130]]], toes: [[162, 121], null] })} />
          <Arrow from={[122, 92]} to={[122, 114]} />
        </>
      );
    case "leg_lift_lying":
      return (
        <>
          <Mat />
          <Figure ghost pose={lying} />
          <Figure pose={withPose(lying, { legs: [[[122, 106], [152, 84]], [[114, 100], [124, 128]]], toes: [[160, 78], null] })} />
          <Arrow from={[170, 118]} to={[170, 82]} bend={[180, 100]} />
        </>
      );
    case "heel_slide":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[122, 129], [156, 129]], [[122, 129], [156, 129]]] })} />
          <Figure pose={withPose(lying, { legs: [[[118, 102], [130, 130]], [[122, 129], [156, 129]]], toes: [[136, 124], null] })} />
          <Arrow from={[176, 134]} to={[146, 134]} />
        </>
      );
    case "bridge":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[118, 106], [134, 130]], [[118, 106], [134, 130]]] })} />
          <Figure
            pose={withPose(lying, {
              neck: [46, 128],
              hip: [88, 100],
              legs: [[[120, 100], [132, 130]], [[120, 100], [132, 130]]],
              toes: [[142, 128], null],
              arms: [[[64, 134], [86, 134]], [[66, 133], [88, 133]]],
            })}
          />
          <Arrow from={[88, 82]} to={[88, 62]} />
        </>
      );
    case "knee_to_chest":
      return (
        <>
          <Mat />
          <Figure
            pose={withPose(lying, {
              legs: [[[118, 98], [140, 112]], [[122, 129], [156, 129]]],
              toes: [[148, 110], [162, 121]],
              arms: [[[76, 112], [112, 96]], [[78, 112], [114, 98]]],
            })}
          />
          <Arrow from={[150, 80]} to={[128, 90]} bend={[142, 82]} />
        </>
      );
    case "back_flatten":
      return (
        <>
          <Mat />
          <Figure pose={withPose(lying, { legs: [[[118, 104], [134, 130]], [[118, 104], [134, 130]]], toes: [[144, 128], null] })} />
          <Arrow from={[78, 90]} to={[78, 114]} />
        </>
      );
    case "sit_to_stand":
    case "sit_to_stand_hands": {
      const hands = picture === "sit_to_stand_hands";
      const standing: Pose = {
        head: [92, 22],
        neck: [92, 38],
        hip: [94, 90],
        arms: hands
          ? [[[104, 62], [112, 90]], [[106, 62], [114, 92]]]
          : [[[102, 60], [92, 50]], [[104, 62], [90, 54]]],
        legs: [[[98, 120], [98, 150]], [[102, 120], [102, 150]]],
        toes: [[110, 150], [114, 150]],
      };
      return (
        <>
          <Floor />
          <Chair x={56} />
          {hands && (
            <rect x="100" y="86" width="26" height="6" rx="3" {...prop} />
          )}
          <Figure ghost pose={hands ? withPose(seated, { arms: [[[104, 90], [112, 90]], [[106, 90], [114, 92]]] }) : withPose(seated, { arms: [[[98, 76], [86, 66]], [[100, 76], [82, 70]]] })} />
          <g transform="translate(40 0)">
            <Figure pose={standing} />
          </g>
          <Arrow from={[180, 110]} to={[180, 50]} />
        </>
      );
    }
    case "arm_pendulum":
      return (
        <>
          <Floor />
          <g {...prop}>
            <rect x="128" y="96" width="52" height="7" rx="3.5" />
            <rect x="134" y="102" width="6" height="50" rx="3" />
            <rect x="168" y="102" width="6" height="50" rx="3" />
          </g>
          <Figure ghost pose={{ ...standSide, head: [112, 54], neck: [104, 64], hip: [80, 100], arms: [[[130, 92], [152, 82]], [[118, 84], [134, 96]]], legs: [[[82, 126], [84, 150]], [[84, 126], [86, 150]]] }} />
          <Figure
            pose={{
              head: [112, 54],
              neck: [104, 64],
              hip: [80, 100],
              arms: [[[118, 86], [134, 98]], [[108, 92], [100, 118]]],
              legs: [[[82, 126], [84, 150]], [[84, 126], [86, 150]]],
              toes: [[96, 150], [98, 150]],
            }}
          />
          <Arrow from={[84, 124]} to={[124, 126]} bend={[104, 142]} />
        </>
      );
    case "shoulder_squeeze":
      return (
        <>
          <Floor />
          <Figure
            pose={withPose(standFront, {
              arms: [
                [[90, 48], [72, 60], [84, 74]],
                [[110, 48], [128, 60], [116, 74]],
              ],
            })}
          />
          <Arrow from={[52, 50]} to={[70, 50]} />
          <Arrow from={[148, 50]} to={[130, 50]} />
        </>
      );
    case "wall_slide":
      return (
        <>
          <Floor />
          <rect x="150" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure
            ghost
            pose={withPose(standSide, { arms: [[[134, 62], [147, 74]], [[132, 64], [147, 76]]] })}
          />
          <Figure pose={withPose(standSide, { arms: [[[134, 36], [147, 18]], [[132, 38], [147, 20]]] })} />
          <Arrow from={[170, 84]} to={[170, 22]} />
        </>
      );
    case "heel_raise":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure
            ghost
            pose={withPose(standSide, { arms: [[[116, 66], [138, 90]], [[118, 66], [140, 91]]] })}
          />
          <Figure
            pose={{
              head: [100, 20],
              neck: [100, 36],
              hip: [98, 90],
              arms: [[[116, 62], [138, 88]], [[118, 62], [140, 89]]],
              legs: [[[99, 118], [98, 144]], [[101, 118], [102, 144]]],
              toes: [[110, 151], [114, 151]],
            }}
          />
          <Arrow from={[76, 144]} to={[76, 120]} />
        </>
      );
    case "toe_raise":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure
            pose={{
              ...standSide,
              arms: [[[116, 66], [138, 90]], [[118, 66], [140, 91]]],
              toes: [[110, 138], [114, 138]],
            }}
          />
          <Arrow from={[126, 150]} to={[126, 128]} />
        </>
      );
    case "knee_straighten_seated":
      return (
        <>
          <Floor />
          <Chair />
          <Figure ghost pose={seated} />
          <Figure
            pose={withPose(seated, {
              legs: [[[118, 106], [154, 108]], [[122, 104], [124, 146]]],
              toes: [[160, 98], [136, 148]],
            })}
          />
          <Arrow from={[164, 138]} to={[168, 112]} bend={[176, 128]} />
        </>
      );
    case "walking":
      return (
        <>
          <Floor />
          <Figure
            pose={{
              head: [100, 26],
              neck: [102, 42],
              hip: [100, 96],
              arms: [[[94, 70], [84, 90]], [[108, 70], [120, 88]]],
              legs: [[[90, 122], [76, 148]], [[112, 122], [124, 148]]],
              toes: [[88, 150], [136, 150]],
            }}
          />
          <Arrow from={[146, 64]} to={[186, 64]} />
        </>
      );
    case "seated_reach":
      return (
        <>
          <Floor />
          <Chair />
          <Figure ghost pose={seated} />
          <Figure pose={withPose(seated, { neck: [92, 52], head: [96, 36], arms: [[[112, 56], [140, 60]], [[114, 58], [142, 62]]] })} />
          <Arrow from={[146, 36]} to={[172, 36]} />
        </>
      );
    case "weight_shift": {
      const shifted = (dx: number): Pose => ({
        head: [100 + dx, 26],
        neck: [100 + dx, 42],
        hip: [100 + dx * 0.6, 96],
        arms: [
          [[90 + dx, 48], [78 + dx, 68], [90 + dx * 0.7, 90]],
          [[110 + dx, 48], [122 + dx, 68], [110 + dx * 0.7, 90]],
        ],
        legs: [
          [[84 + dx * 0.6, 96], [86, 124], [82, 150]],
          [[116 + dx * 0.6, 96], [114, 124], [118, 150]],
        ],
      });
      return (
        <>
          <Floor />
          <Figure ghost pose={shifted(-14)} />
          <Figure pose={shifted(12)} />
          <Arrow from={[132, 12]} to={[172, 12]} />
          <Arrow from={[68, 12]} to={[28, 12]} />
        </>
      );
    }
    case "arm_raise":
      return (
        <>
          <Floor />
          <Figure ghost pose={standFront} />
          <Figure
            pose={withPose(standFront, {
              arms: [
                [[90, 48], [82, 26], [84, 4]],
                [[110, 48], [118, 26], [116, 4]],
              ],
              head: [100, 28],
            })}
          />
          <Arrow from={[40, 82]} to={[40, 30]} />
        </>
      );
    case "ankle_pumps":
      return (
        <>
          <Mat />
          <Figure
            ghost
            pose={withPose(lying, { toes: [[162, 138], [162, 138]] })}
          />
          <Figure pose={withPose(lying, { legs: [[[122, 129], [156, 129]], [[122, 130], [156, 130]]], toes: [[164, 112], [164, 114]] })} />
          <Arrow from={[178, 150]} to={[180, 112]} bend={[192, 132]} />
        </>
      );
    case "seated_march":
      return (
        <>
          <Floor />
          <Chair />
          <Figure
            pose={withPose(seated, {
              legs: [[[118, 90], [122, 118]], [[122, 104], [124, 146]]],
              toes: [[134, 120], [136, 148]],
            })}
          />
          <Arrow from={[150, 112]} to={[150, 76]} />
        </>
      );
    case "side_steps":
      return (
        <>
          <Floor />
          <Figure ghost pose={standFront} />
          <Figure
            pose={withPose(standFront, {
              legs: [[[94, 96], [93, 124], [92, 150]], [[106, 96], [122, 122], [140, 150]]],
            })}
          />
          <Arrow from={[120, 168]} to={[164, 168]} />
        </>
      );
    case "big_steps":
      return (
        <>
          <Floor />
          <rect x="30" y="147" width="18" height="5" rx="2" fill="var(--ex-accent)" />
          <rect x="150" y="147" width="18" height="5" rx="2" fill="var(--ex-accent)" />
          <Figure
            pose={{
              head: [104, 24],
              neck: [106, 40],
              hip: [102, 94],
              arms: [[[96, 66], [78, 82]], [[116, 66], [136, 54]]],
              legs: [[[86, 122], [60, 148]], [[122, 120], [152, 144]]],
              toes: [[72, 150], [160, 148]],
            }}
          />
          <Arrow from={[120, 18]} to={[176, 18]} />
        </>
      );
    case "wide_turn":
      return (
        <>
          <Floor />
          <ellipse cx="100" cy="146" rx="78" ry="14" fill="none" stroke="var(--ex-prop)" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" />
          <Figure pose={standFront} size={0.82} />
          <Arrow from={[34, 134]} to={[60, 158]} bend={[30, 152]} />
          <Arrow from={[166, 134]} to={[140, 158]} bend={[170, 152]} />
        </>
      );
    case "seated_turn":
      return (
        <>
          <Floor />
          <g {...prop}>
            <rect x="66" y="108" width="68" height="7" rx="3" />
            <rect x="72" y="114" width="6" height="38" rx="3" />
            <rect x="122" y="114" width="6" height="38" rx="3" />
          </g>
          <Figure
            pose={{
              head: [112, 34],
              neck: [104, 52],
              hip: [100, 102],
              arms: [[[92, 54], [100, 74], [118, 66]], [[112, 54], [108, 72], [92, 68]]],
              legs: [[[90, 104], [88, 128], [88, 150]], [[110, 104], [112, 128], [112, 150]]],
            }}
          />
          <Arrow from={[62, 26]} to={[140, 26]} bend={[101, -6]} />
        </>
      );
    case "heel_to_toe_stand":
      return (
        <>
          <Floor />
          <Support x={144} />
          <Figure
            pose={{
              head: [100, 24],
              neck: [100, 40],
              hip: [98, 94],
              arms: [[[116, 66], [146, 90]], [[84, 70], [72, 90]]],
              legs: [[[96, 122], [90, 148]], [[102, 122], [114, 148]]],
              toes: [[106, 150], [128, 150]],
            }}
          />
          <circle cx="107" cy="150" r="4" fill="var(--ex-accent)" />
        </>
      );
    case "heel_to_toe_walk":
      return (
        <>
          <Floor />
          <g fill="var(--ex-prop)">
            <rect x="24" y="148" width="14" height="4" rx="2" />
            <rect x="46" y="148" width="14" height="4" rx="2" />
            <rect x="140" y="148" width="14" height="4" rx="2" />
            <rect x="162" y="148" width="14" height="4" rx="2" />
          </g>
          <Figure
            pose={{
              head: [100, 24],
              neck: [100, 40],
              hip: [98, 94],
              arms: [[[80, 66], [64, 62]], [[118, 66], [134, 62]]],
              legs: [[[92, 122], [82, 148]], [[108, 122], [120, 148]]],
              toes: [[94, 150], [132, 150]],
            }}
          />
          <Arrow from={[120, 12]} to={[172, 12]} />
        </>
      );
    case "one_leg_stand":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure
            pose={{
              head: [100, 24],
              neck: [100, 40],
              hip: [98, 94],
              arms: [[[116, 66], [138, 90]], [[84, 68], [70, 62]]],
              legs: [[[99, 122], [98, 150]], [[118, 106], [108, 134]]],
              toes: [[110, 150], [122, 138]],
            }}
          />
        </>
      );
    case "breathing":
      return (
        <>
          <Floor />
          <Chair />
          <Figure
            pose={withPose(seated, { arms: [[[100, 76], [106, 92]], [[96, 80], [96, 96]]] })}
          />
          <g fill="none" stroke="var(--ex-accent)" strokeWidth="3.5" strokeLinecap="round" opacity="0.9">
            <path d="M104 40 Q124 36 146 40" />
            <path d="M104 46 Q130 46 154 52" />
            <path d="M104 34 Q126 26 148 28" />
          </g>
        </>
      );
    case "shoulder_rolls":
      return (
        <>
          <Floor />
          <Figure pose={standFront} />
          <Arrow from={[70, 50]} to={[80, 34]} bend={[56, 34]} />
          <Arrow from={[130, 50]} to={[120, 34]} bend={[144, 34]} />
        </>
      );
    case "crawl":
      return (
        <>
          <Floor />
          <path d="M120 152 L120 110 Q150 70 180 110 L180 152" {...propLine} strokeWidth="9" />
          <Figure
            pose={{
              head: [58, 90],
              neck: [72, 96],
              hip: [112, 102],
              arms: [[[72, 122], [70, 148]], [[78, 122], [78, 148]]],
              legs: [[[114, 140], [92, 150]], [[122, 140], [100, 150]]],
            }}
          />
          <Arrow from={[40, 66]} to={[84, 66]} />
        </>
      );
    case "kick_ball":
      return (
        <>
          <Floor />
          <circle cx="164" cy="142" r="9" fill="var(--ex-accent)" />
          <Figure
            pose={{
              head: [90, 26],
              neck: [90, 42],
              hip: [90, 96],
              arms: [[[80, 66], [66, 56]], [[100, 66], [112, 84]]],
              legs: [[[90, 124], [88, 150]], [[116, 112], [142, 132]]],
              toes: [[100, 150], [150, 136]],
            }}
          />
          <path d="M150 122 L170 118 M154 112 L176 108" {...propLine} strokeWidth="3" />
        </>
      );
    case "tummy_time":
      return (
        <>
          <Mat />
          <circle cx="170" cy="126" r="9" fill="var(--ex-accent)" />
          <Figure
            pose={{
              head: [128, 92],
              neck: [112, 110],
              hip: [58, 130],
              arms: [[[116, 132], [124, 138]], [[110, 134], [118, 139]]],
              legs: [[[34, 131], [12, 132]], [[34, 133], [12, 134]]],
            }}
          />
          <Arrow from={[142, 66]} to={[166, 82]} bend={[162, 62]} />
        </>
      );
    case "cushion_stand":
      return (
        <>
          <Floor />
          <rect x="60" y="143" width="80" height="12" rx="6" {...prop} />
          <Figure
            pose={withPose(standFront, {
              arms: [
                [[90, 48], [64, 52], [44, 44]],
                [[110, 48], [136, 52], [156, 44]],
              ],
              legs: [
                [[94, 96], [93, 122], [92, 146]],
                [[106, 96], [107, 122], [108, 146]],
              ],
            })}
            size={0.9}
          />
        </>
      );
    case "frog_jump":
      return (
        <>
          <Floor />
          <Figure
            pose={{
              head: [112, 72],
              neck: [100, 86],
              hip: [74, 124],
              arms: [[[116, 112], [126, 146]], [[110, 114], [120, 148]]],
              legs: [[[106, 116], [96, 148]], [[110, 120], [102, 148]]],
              toes: [[108, 150], [112, 150]],
            }}
          />
          <Arrow from={[84, 52]} to={[170, 96]} bend={[148, 10]} />
        </>
      );
    case "squat_pick_up":
      return (
        <>
          <Floor />
          <rect x="140" y="138" width="16" height="14" rx="3" fill="var(--ex-accent)" />
          <Figure
            pose={{
              head: [106, 66],
              neck: [96, 82],
              hip: [78, 122],
              arms: [[[114, 104], [136, 138]], [[110, 106], [132, 140]]],
              legs: [[[106, 116], [100, 148]], [[110, 120], [104, 148]]],
              toes: [[112, 150], [116, 150]],
            }}
          />
          <Arrow from={[150, 100]} to={[150, 124]} />
        </>
      );
    case "step_over":
      return (
        <>
          <Floor />
          <rect x="112" y="130" width="24" height="22" rx="4" fill="var(--ex-accent)" />
          <Figure
            pose={{
              head: [92, 24],
              neck: [92, 40],
              hip: [92, 94],
              arms: [[[80, 66], [64, 80]], [[104, 66], [118, 76]]],
              legs: [[[92, 124], [90, 150]], [[116, 104], [134, 112]]],
              toes: [[102, 150], [142, 124]],
            }}
          />
          <Arrow from={[96, 108]} to={[150, 140]} bend={[140, 90]} />
        </>
      );
    // --- "Check, find, treat" (December 2026): the second part of the set ---------------
    case "cat_camel":
      return (
        <>
          <Mat />
          <Figure ghost pose={quad} />
          <Figure pose={withPose(quad, { head: [146, 98], neck: [134, 92] })} />
          <Arrow from={[70, 70]} to={[130, 68]} bend={[100, 40]} />
        </>
      );
    case "press_up_tummy":
      return (
        <>
          <Mat />
          <Figure ghost pose={prone} />
          <Figure pose={withPose(prone, { head: [34, 90], neck: [46, 102], arms: [[[50, 120], [52, 139]], [[52, 120], [54, 139]]] })} />
          <Arrow from={[70, 116]} to={[70, 88]} />
        </>
      );
    case "knees_side":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[118, 102], [134, 130]], [[118, 102], [134, 130]]] })} />
          <Figure pose={withPose(lying, { legs: [[[126, 116], [138, 132]], [[126, 116], [138, 132]]] })} />
          <Arrow from={[118, 86]} to={[146, 108]} bend={[142, 86]} />
        </>
      );
    case "childs_pose":
      return (
        <>
          <Mat />
          <Figure
            pose={{
              head: [128, 128],
              neck: [114, 124],
              hip: [70, 122],
              arms: [[[140, 134], [168, 138]], [[142, 135], [170, 139]]],
              legs: [[[102, 140], [62, 141]], [[104, 140], [64, 141]]],
            }}
          />
          <Arrow from={[150, 112]} to={[182, 118]} />
        </>
      );
    case "hip_front_stretch":
      return (
        <>
          <Floor />
          <Figure
            pose={{
              head: [98, 26],
              neck: [98, 42],
              hip: [96, 96],
              arms: [[[90, 70], [96, 90]], [[94, 70], [100, 92]]],
              legs: [[[128, 108], [130, 150]], [[72, 146], [44, 148]]],
              toes: [[142, 150], null],
            }}
          />
          <Arrow from={[106, 112]} to={[130, 112]} />
        </>
      );
    case "bird_dog":
      return (
        <>
          <Mat />
          <Figure pose={withPose(quad, { arms: [[[160, 84], [186, 80]], [[138, 116], [138, 140]]], legs: [[[44, 90], [14, 88]], [[72, 140], [42, 141]]] })} />
        </>
      );
    case "dead_bug":
      return (
        <>
          <Mat />
          <Figure
            pose={withPose(lying, {
              arms: [[[36, 110], [18, 112]], [[48, 108], [50, 86]]],
              legs: [[[120, 122], [156, 128]], [[102, 100], [128, 100]]],
              toes: [null, null],
            })}
          />
          <Arrow from={[150, 104]} to={[164, 122]} bend={[164, 106]} />
        </>
      );
    case "side_plank_knees":
      return (
        <>
          <Mat />
          <Figure ghost pose={{ head: [34, 112], neck: [46, 122], hip: [104, 136], arms: [[[46, 140], [72, 141]], [[50, 128], [72, 134]]], legs: [[[138, 140], [112, 141]], [[138, 140], [112, 141]]] }} />
          <Figure pose={{ head: [36, 96], neck: [48, 108], hip: [104, 122], arms: [[[46, 140], [72, 141]], [[66, 112], [86, 118]]], legs: [[[138, 140], [112, 141]], [[138, 140], [112, 141]]] }} />
          <Arrow from={[104, 140]} to={[104, 104]} />
        </>
      );
    case "slump_glide":
      return (
        <>
          <Floor />
          <Chair />
          <Figure ghost pose={withPose(seated, { head: [92, 42], neck: [88, 56] })} />
          <Figure pose={withPose(seated, { head: [88, 30], legs: [[[118, 106], [154, 108]], [[122, 104], [124, 146]]], toes: [[160, 98], [136, 148]] })} />
          <Arrow from={[164, 138]} to={[168, 112]} bend={[176, 128]} />
        </>
      );
    case "chin_tuck":
      return (
        <>
          <Mat />
          <rect x="10" y="128" width="34" height="12" rx="6" {...prop} />
          <Figure pose={withPose(lying, { head: [28, 118], neck: [42, 126], legs: [[[118, 104], [134, 130]], [[118, 104], [134, 130]]], toes: [[144, 128], null] })} />
          <Arrow from={[22, 92]} to={[40, 104]} bend={[40, 90]} />
        </>
      );
    case "neck_turn":
      return (
        <>
          <Floor />
          <SeatFront />
          <Figure pose={seatedFront} />
          <Arrow from={[74, 24]} to={[126, 24]} bend={[100, 4]} />
        </>
      );
    case "ear_to_shoulder":
      return (
        <>
          <Floor />
          <SeatFront />
          <Figure ghost pose={seatedFront} />
          <Figure pose={withPose(seatedFront, { head: [116, 44] })} />
          <Arrow from={[96, 20]} to={[124, 30]} bend={[116, 14]} />
        </>
      );
    case "neck_press":
      return (
        <>
          <Floor />
          <Chair />
          <Figure pose={withPose(seated, { arms: [[[104, 64], [96, 34]], [[98, 78], [114, 98]]] })} />
          <Arrow from={[118, 34]} to={[102, 34]} />
        </>
      );
    case "doorway_stretch":
      return (
        <>
          <Floor />
          <rect x="132" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure
            pose={{
              head: [108, 26],
              neck: [106, 42],
              hip: [98, 96],
              arms: [[[124, 46], [134, 30]], [[122, 48], [132, 32]]],
              legs: [[[110, 122], [116, 150]], [[92, 124], [84, 150]]],
              toes: [[128, 150], [96, 150]],
            }}
          />
          <Arrow from={[70, 50]} to={[96, 50]} />
        </>
      );
    case "arm_nerve_glide":
      return (
        <>
          <Floor />
          <Figure pose={withPose(standFront, { head: [110, 28], arms: [[[90, 48], [66, 48], [44, 40]], [[110, 48], [120, 70], [122, 92]]] })} />
          <Arrow from={[96, 10]} to={[122, 14]} bend={[110, 2]} />
        </>
      );
    case "open_book":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[118, 112], [140, 132]], [[118, 112], [140, 132]]], arms: [[[62, 120], [84, 116]], [[64, 124], [86, 120]]] })} />
          <Figure pose={withPose(lying, { legs: [[[118, 112], [140, 132]], [[118, 112], [140, 132]]], arms: [[[40, 106], [22, 92]], [[64, 124], [86, 120]]] })} />
          <Arrow from={[92, 98]} to={[34, 80]} bend={[64, 64]} />
        </>
      );
    case "thread_needle":
      return (
        <>
          <Mat />
          <Figure pose={withPose(quad, { head: [140, 112], neck: [130, 100], arms: [[[116, 126], [92, 136]], [[134, 120], [136, 140]]] })} />
          <Arrow from={[124, 132]} to={[90, 128]} />
        </>
      );
    case "back_arch_chair":
      return (
        <>
          <Floor />
          <Chair />
          <Figure ghost pose={withPose(seated, { arms: [[[100, 44], [88, 30]], [[102, 46], [90, 32]]] })} />
          <Figure pose={withPose(seated, { head: [62, 40], neck: [72, 56], arms: [[[86, 38], [62, 30]], [[88, 40], [64, 32]]] })} />
          <Arrow from={[96, 22]} to={[64, 14]} bend={[82, 6]} />
        </>
      );
    case "wall_angel":
      return (
        <>
          <Floor />
          <rect x="64" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure ghost pose={{ ...wallStand, arms: [[[80, 46], [80, 28]], [[82, 46], [82, 28]]] }} />
          <Figure pose={wallStand} />
          <Arrow from={[100, 40]} to={[100, 10]} />
        </>
      );
    case "stick_raise":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { arms: [[[46, 112], [48, 94]], [[48, 112], [50, 94]]] })} />
          <Figure pose={withPose(lying, { arms: [[[30, 114], [14, 100]], [[32, 114], [16, 100]]] })} />
          <path d="M6 96 L26 106" stroke="var(--ex-accent)" strokeWidth="5" strokeLinecap="round" />
          <Arrow from={[58, 84]} to={[20, 82]} bend={[40, 64]} />
        </>
      );
    case "across_body":
      return (
        <>
          <Floor />
          <Figure pose={withPose(standFront, { arms: [[[90, 48], [104, 60], [128, 52]], [[110, 48], [118, 72], [106, 60]]] })} />
          <Arrow from={[60, 56]} to={[84, 56]} />
        </>
      );
    case "towel_back":
      return (
        <>
          <Floor />
          <path d="M112 16 L94 86" stroke="var(--ex-accent)" strokeWidth="5" strokeLinecap="round" />
          <Figure pose={withPose(standFront, { arms: [[[90, 48], [84, 70], [94, 86]], [[110, 48], [126, 30], [112, 16]]] })} />
          <Arrow from={[140, 50]} to={[140, 20]} />
        </>
      );
    case "side_lying_rotation":
      return (
        <>
          <Mat />
          <rect x="56" y="114" width="16" height="8" rx="4" {...prop} />
          <Figure ghost pose={withPose(lying, { arms: [[[64, 116], [86, 124]], [[64, 133], [86, 133]]] })} />
          <Figure pose={withPose(lying, { arms: [[[64, 116], [66, 94]], [[64, 133], [86, 133]]] })} />
          <Arrow from={[92, 112]} to={[74, 90]} bend={[92, 92]} />
        </>
      );
    case "wall_press":
      return (
        <>
          <Floor />
          <rect x="140" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure pose={withPose(standSide, { arms: [[[102, 70], [136, 72]], [[100, 68], [102, 90]]] })} />
          <Arrow from={[116, 56]} to={[134, 56]} />
        </>
      );
    case "wall_push_up":
      return (
        <>
          <Floor />
          <rect x="164" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure ghost pose={pushUp(0)} />
          <Figure pose={pushUp(12)} />
          <Arrow from={[110, 30]} to={[134, 22]} />
        </>
      );
    case "band_row":
      return (
        <>
          <Floor />
          <rect x="178" y="10" width="10" height="142" rx="3" {...prop} />
          <path d="M108 72 L178 72" stroke="var(--ex-accent)" strokeWidth="3.5" strokeLinecap="round" />
          <Figure pose={withPose(standSide, { arms: [[[84, 70], [108, 72]], [[86, 72], [108, 74]]] })} />
          <Arrow from={[150, 56]} to={[124, 56]} />
        </>
      );
    case "wrist_stretch":
      return (
        <>
          <Floor />
          <Figure pose={withPose(standSide, { arms: [[[124, 50], [152, 52], [160, 66]], [[116, 70], [150, 64]]] })} />
          <Arrow from={[172, 50]} to={[170, 74]} bend={[180, 62]} />
        </>
      );
    case "wrist_lift":
      return (
        <>
          <Floor />
          <Chair />
          <Table />
          <Figure pose={withPose(seated, { arms: [[[106, 96], [142, 96], [156, 86]], [[104, 98], [140, 98]]] })} />
          <Arrow from={[170, 96]} to={[168, 72]} bend={[178, 82]} />
        </>
      );
    case "hand_work":
      return (
        <>
          <Floor />
          <Chair />
          <Table />
          <circle cx="152" cy="90" r="6" fill="var(--ex-accent)" />
          <Figure pose={withPose(seated, { arms: [[[106, 96], [142, 96], [150, 92]], [[104, 98], [140, 98]]] })} />
        </>
      );
    case "clamshell":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[118, 110], [146, 130]], [[118, 112], [146, 130]]] })} />
          <Figure pose={withPose(lying, { legs: [[[116, 90], [146, 130]], [[118, 112], [146, 132]]] })} />
          <Arrow from={[136, 104]} to={[126, 80]} bend={[140, 84]} />
        </>
      );
    case "side_lying_leg_lift":
      return (
        <>
          <Mat />
          <Figure ghost pose={withPose(lying, { legs: [[[122, 129], [156, 129]], [[116, 118], [142, 132]]] })} />
          <Figure pose={withPose(lying, { legs: [[[122, 116], [158, 100]], [[116, 118], [142, 132]]], toes: [[164, 94], null] })} />
          <Arrow from={[176, 124]} to={[176, 96]} />
        </>
      );
    case "standing_leg_side":
      return (
        <>
          <Floor />
          <Support x={146} />
          <Figure pose={withPose(standFront, { arms: [[[90, 48], [80, 70], [78, 92]], [[110, 48], [130, 70], [148, 88]]], legs: [[[94, 96], [80, 122], [64, 146]], [[106, 96], [107, 124], [108, 150]]] })} />
          <Arrow from={[60, 120]} to={[36, 132]} />
        </>
      );
    case "standing_leg_back":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure pose={withPose(standSide, { arms: [[[116, 66], [138, 90]], [[118, 66], [140, 91]]], legs: [[[88, 122], [72, 146]], [[101, 124], [102, 150]]], toes: [[80, 150], [114, 150]] })} />
          <Arrow from={[64, 120]} to={[44, 132]} />
        </>
      );
    case "figure_four":
      return (
        <>
          <Mat />
          <Figure pose={withPose(lying, { legs: [[[106, 90], [120, 104]], [[118, 104], [134, 130]]], toes: [null, [144, 128]] })} />
          <Arrow from={[150, 92]} to={[130, 86]} />
        </>
      );
    case "mini_squat":
      return (
        <>
          <Floor />
          <Support x={140} />
          <Figure ghost pose={withPose(standSide, { arms: [[[116, 66], [142, 90]], [[118, 66], [144, 91]]] })} />
          <Figure pose={{ head: [104, 42], neck: [102, 58], hip: [90, 108], arms: [[[118, 80], [142, 90]], [[120, 80], [144, 91]]], legs: [[[110, 126], [102, 150]], [[112, 126], [106, 150]]], toes: [[114, 150], [118, 150]] }} />
          <Arrow from={[66, 50]} to={[66, 80]} />
        </>
      );
    case "step_up":
      return (
        <>
          <Floor />
          <rect x="108" y="124" width="70" height="28" rx="3" {...prop} />
          <Figure
            pose={{
              head: [98, 22],
              neck: [98, 38],
              hip: [96, 92],
              arms: [[[110, 62], [126, 78]], [[86, 64], [80, 86]]],
              legs: [[[120, 100], [124, 124]], [[94, 122], [88, 150]]],
              toes: [[136, 124], [100, 150]],
            }}
          />
          <Arrow from={[150, 100]} to={[150, 60]} />
        </>
      );
    case "wall_sit":
      return (
        <>
          <Floor />
          <rect x="54" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure pose={{ head: [74, 40], neck: [74, 56], hip: [76, 108], arms: [[[82, 84], [90, 104]], [[84, 86], [92, 106]]], legs: [[[110, 108], [110, 150]], [[112, 110], [112, 150]]], toes: [[122, 150], [124, 150]] }} />
          <Arrow from={[130, 70]} to={[130, 100]} />
        </>
      );
    case "hamstring_curl":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure pose={withPose(standSide, { arms: [[[116, 66], [138, 90]], [[118, 66], [140, 91]]], legs: [[[98, 124], [74, 110]], [[101, 124], [102, 150]]], toes: [[70, 102], [114, 150]] })} />
          <Arrow from={[82, 140]} to={[60, 108]} bend={[56, 136]} />
        </>
      );
    case "hamstring_stretch":
      return (
        <>
          <Floor />
          <Chair />
          <Figure pose={withPose(seated, { head: [112, 42], neck: [102, 56], arms: [[[118, 84], [136, 108]], [[120, 86], [138, 110]]], legs: [[[132, 116], [164, 144]], [[122, 104], [124, 146]]], toes: [[166, 134], [136, 148]] })} />
          <Arrow from={[86, 34]} to={[110, 26]} bend={[96, 22]} />
        </>
      );
    case "thigh_stretch":
      return (
        <>
          <Floor />
          <Support x={134} />
          <Figure pose={withPose(standSide, { arms: [[[116, 66], [138, 90]], [[90, 70], [84, 104]]], legs: [[[98, 124], [82, 104]], [[101, 124], [102, 150]]], toes: [null, [114, 150]] })} />
        </>
      );
    case "split_squat":
      return (
        <>
          <Floor />
          <Support x={150} />
          <Figure pose={{ head: [102, 36], neck: [102, 52], hip: [100, 106], arms: [[[118, 80], [152, 90]], [[96, 80], [94, 102]]], legs: [[[124, 118], [126, 150]], [[86, 136], [62, 148]]], toes: [[138, 150], [52, 150]] }} />
          <Arrow from={[76, 60]} to={[76, 90]} />
        </>
      );
    case "towel_scrunch":
      return (
        <>
          <Floor />
          <Chair />
          <rect x="114" y="146" width="62" height="6" rx="3" fill="var(--ex-accent)" />
          <Figure pose={seated} />
          <Arrow from={[170, 136]} to={[146, 136]} />
        </>
      );
    case "calf_stretch_wall":
      return (
        <>
          <Floor />
          <rect x="172" y="6" width="9" height="148" rx="3" {...prop} />
          <Figure pose={{ head: [148, 34], neck: [138, 48], hip: [108, 96], arms: [[[154, 60], [168, 50]], [[156, 62], [170, 52]]], legs: [[[132, 120], [136, 150]], [[88, 124], [68, 150]]], toes: [[148, 150], [80, 150]] }} />
          <Arrow from={[60, 130]} to={[60, 108]} />
        </>
      );
    case "heel_drop_step":
      return (
        <>
          <Floor />
          <rect x="86" y="126" width="70" height="26" rx="3" {...prop} />
          <Support x={150} />
          <Figure pose={{ head: [104, 18], neck: [104, 30], hip: [102, 80], arms: [[[120, 56], [150, 86]], [[122, 56], [152, 88]]], legs: [[[103, 104], [96, 132]], [[105, 104], [100, 132]]], toes: [[110, 124], [114, 124]] }} />
          <Arrow from={[80, 112]} to={[80, 140]} />
        </>
      );
    case "band_ankle":
      return (
        <>
          <Floor />
          <Chair />
          <path d="M162 102 L112 96" stroke="var(--ex-accent)" strokeWidth="3.5" strokeLinecap="round" />
          <Figure pose={withPose(seated, { arms: [[[100, 80], [112, 96]], [[102, 80], [114, 98]]], legs: [[[124, 110], [156, 112]], [[122, 104], [124, 146]]], toes: [[164, 102], [136, 148]] })} />
          <Arrow from={[172, 120]} to={[176, 94]} bend={[184, 110]} />
        </>
      );
    case "table_lean":
      return (
        <>
          <Floor />
          <Chair />
          <Table />
          <Figure pose={withPose(seated, { head: [122, 56], neck: [108, 64], arms: [[[116, 94], [152, 94]], [[118, 96], [154, 96]]] })} />
        </>
      );
    case "mirror":
      return (
        <>
          <Floor />
          <Chair />
          <Table />
          <rect x="146" y="54" width="8" height="42" rx="2" fill="var(--ex-accent)" />
          <Figure pose={withPose(seated, { arms: [[[106, 96], [140, 96]], [[104, 98], [138, 98]]] })} />
        </>
      );
    case "pressure_lift":
      return (
        <>
          <Floor />
          <Chair />
          <rect x="60" y="86" width="54" height="6" rx="3" {...prop} />
          <Figure ghost pose={withPose(seated, { arms: [[[96, 78], [100, 88]], [[98, 78], [102, 88]]] })} />
          <Figure pose={withPose(seated, { head: [84, 22], neck: [84, 38], hip: [84, 88], arms: [[[96, 70], [100, 88]], [[98, 70], [102, 88]]], legs: [[[118, 92], [120, 146]], [[122, 92], [124, 146]]] })} />
          <Arrow from={[150, 90]} to={[150, 60]} />
        </>
      );
    case "band_pull_down":
      return (
        <>
          <Floor />
          <Chair />
          <rect x="60" y="0" width="80" height="6" rx="3" {...prop} />
          <path d="M106 54 L104 6" stroke="var(--ex-accent)" strokeWidth="3.5" strokeLinecap="round" />
          <Figure ghost pose={withPose(seated, { arms: [[[94, 30], [104, 10]], [[96, 30], [106, 10]]] })} />
          <Figure pose={withPose(seated, { arms: [[[94, 78], [106, 54]], [[96, 78], [108, 56]]] })} />
          <Arrow from={[134, 20]} to={[134, 56]} />
        </>
      );
    case "board_transfer":
      return (
        <>
          <Floor />
          <Chair x={30} />
          <g {...prop}>
            <rect x="126" y="108" width="68" height="9" rx="3" />
            <rect x="130" y="116" width="6" height="36" rx="3" />
            <rect x="184" y="116" width="6" height="36" rx="3" />
          </g>
          <rect x="70" y="104" width="76" height="5" rx="2.5" fill="var(--ex-accent)" />
          <Figure pose={withPose(seated, { head: [108, 40], neck: [102, 54], hip: [98, 100], arms: [[[112, 80], [126, 100]], [[90, 80], [84, 100]]], legs: [[[126, 104], [130, 146]], [[130, 104], [134, 146]]], toes: [[140, 148], [144, 148]] })} />
          <Arrow from={[96, 22]} to={[140, 22]} />
        </>
      );
    case "wheelchair":
      return (
        <>
          <Floor />
          <circle cx="90" cy="124" r="27" {...propLine} strokeWidth="6" />
          <rect x="66" y="98" width="52" height="7" rx="3" {...prop} />
          <rect x="64" y="56" width="7" height="48" rx="3" {...prop} />
          <Figure pose={withPose(seated, { hip: [82, 96], neck: [84, 48], head: [86, 32], arms: [[[96, 74], [110, 100]], [[98, 74], [112, 102]]], legs: [[[118, 100], [124, 140]], [[122, 100], [128, 140]]], toes: [[134, 142], [138, 142]] })} />
          <Arrow from={[146, 60]} to={[186, 60]} />
        </>
      );
    case "foot_check":
      return (
        <>
          <Floor />
          <Chair />
          <Figure pose={withPose(seated, { head: [98, 44], neck: [90, 58], arms: [[[104, 84], [116, 96]], [[106, 86], [118, 98]]], legs: [[[124, 92], [108, 102]], [[122, 104], [124, 146]]], toes: [[100, 92], [136, 148]] })} />
        </>
      );
    case "floor_rise":
      return (
        <>
          <Mat />
          <Chair x={118} />
          <Figure pose={{ head: [112, 54], neck: [102, 68], hip: [74, 108], arms: [[[116, 92], [124, 110]], [[118, 94], [126, 111]]], legs: [[[102, 118], [100, 148]], [[72, 140], [44, 142]]], toes: [[112, 148], null] }} />
          <Arrow from={[60, 92]} to={[60, 56]} />
        </>
      );
    case "walk_back":
      return (
        <>
          <Floor />
          <Support x={140} />
          <Figure
            pose={{
              head: [100, 26],
              neck: [100, 42],
              hip: [100, 96],
              arms: [[[116, 66], [140, 88]], [[96, 70], [88, 90]]],
              legs: [[[90, 122], [76, 148]], [[110, 122], [120, 148]]],
              toes: [[88, 150], [132, 150]],
            }}
          />
          <Arrow from={[70, 50]} to={[30, 50]} />
        </>
      );
    case "baby_head_turn":
      return (
        <>
          <Mat />
          <circle cx="40" cy="96" r="9" fill="var(--ex-accent)" />
          <Figure size={0.7} pose={withPose(lying, { head: [60, 124], neck: [72, 128], hip: [104, 129], arms: [[[86, 120], [96, 112]], [[88, 122], [98, 114]]], legs: [[[124, 114], [140, 120]], [[126, 116], [142, 122]]], toes: [null, null] })} />
          <Arrow from={[60, 86]} to={[50, 104]} bend={[44, 82]} />
        </>
      );
    case "baby_side_lying":
      return (
        <>
          <Mat />
          <rect x="40" y="108" width="100" height="10" rx="5" {...prop} />
          <circle cx="150" cy="128" r="9" fill="var(--ex-accent)" />
          <Figure size={0.7} pose={withPose(lying, { head: [60, 128], neck: [72, 129], hip: [104, 130], arms: [[[100, 134], [120, 132]], [[102, 134], [122, 134]]], legs: [[[124, 124], [140, 132]], [[126, 126], [142, 134]]], toes: [null, null] })} />
        </>
      );
    case "bear_walk":
      return (
        <>
          <Floor />
          <Figure pose={{ head: [146, 104], neck: [132, 96], hip: [94, 70], arms: [[[138, 124], [140, 150]], [[134, 124], [134, 150]]], legs: [[[86, 110], [80, 150]], [[92, 110], [88, 150]]], toes: [[92, 150], [100, 150]] }} />
          <Arrow from={[150, 40]} to={[188, 40]} />
        </>
      );
    default:
      return (
        <>
          <Floor />
          <Figure pose={standSide} />
        </>
      );
  }
}

export type PictureTone = "light" | "dark";

const TONES: Record<PictureTone, { body: string; accent: string; prop: string }> = {
  // The patient's companion screen: teal figure, amber movement arrows.
  dark: { body: "#5eead4", accent: "#fbbf24", prop: "#64748b" },
  // The dashboards: deep teal figure, dark amber arrows on white.
  light: { body: "#0f766e", accent: "#b45309", prop: "#94a3b8" },
};

/**
 * One home-exercise picture. `picture` is a key from EXERCISE_PICTURES; an
 * unknown key draws a plain standing figure rather than nothing. `name`
 * (the exercise's own name) leads the accessible label. `className` sizes it.
 */
export default function ExercisePicture({
  picture,
  name,
  tone = "light",
  className = "h-auto w-full",
}: {
  picture: PictureKey | string;
  name?: string | null;
  tone?: PictureTone;
  className?: string;
}) {
  const c = TONES[tone];
  return (
    <svg
      viewBox="0 0 200 170"
      role="img"
      aria-label={exercisePictureAlt(picture, name)}
      data-picture={picture}
      className={className}
      style={{ ["--ex-body" as string]: c.body, ["--ex-accent" as string]: c.accent, ["--ex-prop" as string]: c.prop }}
    >
      <Scene picture={picture} />
    </svg>
  );
}
