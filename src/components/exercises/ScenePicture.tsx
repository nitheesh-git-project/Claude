import Person, { COLOR, mixPose, Set, TILE, type PersonProps } from "@/components/exercises/figure";
import { sceneOf, type SceneDef } from "@/components/exercises/scenes";
import type { PersonPictureKey } from "@/lib/stepPictures";

const easeInOut = (t: number) => t * t * (3 - 2 * t);
/** One repeat of a movement: wait at the start, move, hold it, come back. */
export const BEAT_MS = { wait: 700, move: 1300, hold: 1300, back: 1000 } as const;
export const REPEAT_MS = BEAT_MS.wait + BEAT_MS.move + BEAT_MS.hold + BEAT_MS.back;
const STEP_MS = 420;

/** How far through the movement `ms` is, 0 to 1. */
export function progressAt(ms: number): number {
  let t = ms % REPEAT_MS;
  if (t < BEAT_MS.wait) return 0;
  t -= BEAT_MS.wait;
  if (t < BEAT_MS.move) return easeInOut(t / BEAT_MS.move);
  t -= BEAT_MS.move;
  if (t < BEAT_MS.hold) return 1;
  return 1 - easeInOut((t - BEAT_MS.hold) / BEAT_MS.back);
}

/** The pose at a moment, or the finished one when still (`ms` null). */
export function poseAt(scene: SceneDef, ms: number | null): { pose: PersonProps; t: number } {
  if (ms === null) return { pose: scene.pose, t: 1 };
  if (scene.cycle) {
    const at = (ms / STEP_MS) % scene.cycle.length;
    const i = Math.floor(at);
    const key = (k: number): PersonProps => ({ ...scene.pose, ...scene.cycle![k % scene.cycle!.length] });
    return { pose: mixPose(key(i), key(i + 1), at - i), t: 1 };
  }
  const t = progressAt(ms);
  return { pose: scene.start && t < 1 ? mixPose({ ...scene.pose, ...scene.start }, scene.pose, t) : scene.pose, t };
}

/** Whether a picture has anything to move. */
export const sceneMoves = (key: PersonPictureKey) => {
  const scene = sceneOf(key);
  return !!(scene.start || scene.cycle || scene.zoom);
};

/** The drawing inside a picture's tile: the shadow of the start, the person, the furniture and the arrow. */
export default function ScenePicture({ scene: key, ms }: { scene: PersonPictureKey; ms: number | null }) {
  const scene = sceneOf(key);
  const { pose, t } = poseAt(scene, ms);
  return (
    <>
      <rect width={TILE.width} height={TILE.height} fill={COLOR.tile} />
      <rect y={TILE.floor} width={TILE.width} height={TILE.height - TILE.floor} fill={COLOR.floor} />
      <Set {...scene.at}>
        {scene.behind}
        {ms === null && scene.start && !scene.noShadow && <Person {...scene.pose} {...scene.start} ghost />}
        {scene.others?.map((other, i) => <Person key={i} {...other} />)}
        {scene.heldBehind?.(pose, t)}
        <Person {...pose} />
        {scene.held?.(pose, t)}
        {scene.front}
        {scene.arrows}
      </Set>
      {scene.zoom?.(ms === null ? 0.72 : t)}
    </>
  );
}
