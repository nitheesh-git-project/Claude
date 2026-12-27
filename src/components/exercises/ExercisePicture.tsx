import PersonPicture from "@/components/exercises/PersonPicture";
import { EXERCISE_PICTURES, type ExercisePicture as PictureKey } from "@/lib/exerciseLibrary";
import { exercisePictureAlt } from "@/lib/exercisePictureLabels";

/**
 * One home-exercise picture. `picture` is a key from EXERCISE_PICTURES; an
 * unknown key draws a plain standing figure rather than nothing. `name` (the
 * exercise's own name) leads the accessible label. `className` sizes it.
 */
export default function ExercisePicture({
  picture,
  name,
  playing = false,
  className,
}: {
  picture: PictureKey | string;
  name?: string | null;
  playing?: boolean;
  className?: string;
}) {
  const known = (EXERCISE_PICTURES as readonly string[]).includes(picture);
  return <PersonPicture picture={known ? (picture as PictureKey) : "standing"} label={exercisePictureAlt(picture, name)} playing={playing} className={className} />;
}
