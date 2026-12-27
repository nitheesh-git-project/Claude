import { specialtyLabel } from "@/lib/therapistSpecialties";

type Option = { id: string; full_name: string; specialization?: string | null };

/** Who to start on: the programme's own or the requested therapist when they
 *  can take it, else the only one free. Otherwise nobody: the first name in
 *  the alphabet is not a choice anybody made. */
export function startingTherapist(
  therapists: Option[],
  wanted: (string | null | undefined)[],
  freeIds: string[] | null
): string {
  const canTake = (id: string) => therapists.some((t) => t.id === id) && (!freeIds || freeIds.includes(id));
  const asked = wanted.find((id): id is string => !!id && canTake(id));
  if (asked) return asked;
  const free = therapists.filter((t) => freeIds?.includes(t.id));
  return free.length === 1 ? free[0].id : therapists.length === 1 ? therapists[0].id : "";
}

/**
 * The choices in an "assign a therapist" list: free at the session's time
 * first, the rest after, so the answer is on the list instead of in a refusal.
 * `freeIds` null means the roster was not worked out, and nothing is claimed.
 */
export default function TherapistOptions({
  therapists,
  freeIds,
  tagOf,
}: {
  therapists: Option[];
  freeIds: string[] | null;
  /** " (requested)" and the like. */
  tagOf?: (id: string) => string;
}) {
  const option = (t: Option) => (
    // An <option> cannot carry the specialty chip, so it is part of the name.
    <option key={t.id} value={t.id}>
      {specialtyLabel(t.specialization) ? `${t.full_name} - ${specialtyLabel(t.specialization)}` : t.full_name}
      {tagOf?.(t.id) ?? ""}
    </option>
  );
  const free = freeIds ? therapists.filter((t) => freeIds.includes(t.id)) : [];
  const busy = freeIds ? therapists.filter((t) => !freeIds.includes(t.id)) : [];
  return (
    <>
      <option value="">{freeIds && free.length === 0 ? "Nobody is free then" : "Choose a therapist"}</option>
      {!freeIds && therapists.map(option)}
      {free.length > 0 && <optgroup label="Free at this time">{free.map(option)}</optgroup>}
      {busy.length > 0 && <optgroup label="Not free at this time">{busy.map(option)}</optgroup>}
    </>
  );
}
