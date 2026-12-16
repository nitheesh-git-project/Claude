// The filter chips over the long condition grids on /conditions and
// /home-visit. A visitor narrows the list by what hurts, in the patient's
// words, using the same four groups the catalogue's titles are already
// mapped to at display time (patientConditionLabels.ts), so a chip and the
// card it shows always agree. Anything none of the four claims (a general
// consultation, pregnancy care) is "Something else", never hidden.
//
// Dependency-free so the grouping is unit-tested rather than clicked.

import {
  PATIENT_CONDITION_GROUPS,
  patientConditionGroup,
  type PatientConditionKey,
} from "@/lib/patientConditionLabels";

export type ConditionFilterKey = "all" | PatientConditionKey | "other";

export type ConditionFilterOption = {
  key: ConditionFilterKey;
  label: string;
  count: number;
};

/** The chip order: most-searched first, then the catch-all. */
const ORDER: PatientConditionKey[] = ["back-joint", "surgery", "neuro", "children"];

/** Which chip a catalogue title falls under. */
export function conditionFilterKey(title: string | null | undefined): Exclude<ConditionFilterKey, "all"> {
  return patientConditionGroup(title)?.key ?? "other";
}

/**
 * The chips for a list of titles: "All", then each group that has at least
 * one condition, then "Something else" when anything is left over. Fewer than
 * two real groups is no choice at all, so the row is not drawn (empty list).
 */
export function conditionFilterOptions(titles: (string | null | undefined)[]): ConditionFilterOption[] {
  const counts = new Map<Exclude<ConditionFilterKey, "all">, number>();
  for (const title of titles) {
    const key = conditionFilterKey(title);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const groups: ConditionFilterOption[] = [];
  for (const key of ORDER) {
    const count = counts.get(key) ?? 0;
    if (count === 0) continue;
    const group = PATIENT_CONDITION_GROUPS.find((g) => g.key === key)!;
    groups.push({ key, label: group.label, count });
  }
  const other = counts.get("other") ?? 0;
  if (other > 0) groups.push({ key: "other", label: "Something else", count: other });
  if (groups.length < 2) return [];
  return [{ key: "all", label: "All", count: titles.length }, ...groups];
}

/** Whether a title shows under the chosen chip. */
export function matchesConditionFilter(title: string | null | undefined, filter: ConditionFilterKey): boolean {
  return filter === "all" || conditionFilterKey(title) === filter;
}
