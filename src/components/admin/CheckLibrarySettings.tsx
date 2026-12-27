import { createAdminClient } from "@/lib/supabase/admin";
import { CHECK_MENU_LABELS, CHECK_TESTS } from "@/lib/checkLibrary";
import { BODY_AREAS, EXERCISE_LIBRARY } from "@/lib/exerciseLibrary";
import { loadCheckSettings } from "@/lib/checkSettingsServer";
import Fold from "@/components/admin/Fold";
import CheckLibraryToggles, { type SwitchGroup } from "@/components/admin/CheckLibraryToggles";

// Settings -> Clinical Questions: which library tests the guided check
// offers, which home exercises the plan builder offers, and the sternal
// rule after open-heart surgery ("Check, find, treat"). Self-fetching like
// LicensedMeasureSettings beside it, through loadCheckSettings (its own
// call; unreadable is said, never drawn as "all on"), and rendered only on
// the Settings screen, which no scope but a Master Admin's is sent.
export default async function CheckLibrarySettings() {
  const read = await loadCheckSettings(createAdminClient());

  const testGroups = new Map<string, SwitchGroup>();
  for (const t of CHECK_TESTS) {
    const menu = t.menus[0];
    const group = testGroups.get(menu) ?? { id: menu, label: CHECK_MENU_LABELS[menu], items: [] };
    group.items.push({ key: t.key, label: t.step.title, detail: `Finds ${t.finds}` });
    testGroups.set(menu, group);
  }
  const exerciseGroups = new Map<string, SwitchGroup>();
  for (const e of EXERCISE_LIBRARY) {
    const group = exerciseGroups.get(e.bodyArea) ?? { id: e.bodyArea, label: BODY_AREAS[e.bodyArea], items: [] };
    group.items.push({ key: e.key, label: e.name, detail: null });
    exerciseGroups.set(e.bodyArea, group);
  }

  const offCount = read.status === "ok" ? read.settings.testsOff.size + read.settings.exercisesOff.size : 0;
  return (
    <Fold
      id="clinical-library"
      icon="fa-dumbbell"
      title="Tests and exercises you use"
      now={read.status !== "ok" ? "Couldn't be checked just now" : offCount === 0 ? "All on" : `${offCount} switched off`}
    >
      <CheckLibraryToggles
        readable={read.status === "ok"}
        testGroups={[...testGroups.values()]}
        exerciseGroups={[...exerciseGroups.values()]}
        testsOff={read.status === "ok" ? [...read.settings.testsOff].sort() : []}
        exercisesOff={read.status === "ok" ? [...read.settings.exercisesOff].sort() : []}
        sternalRule={read.status === "ok" ? read.settings.sternalRule : "strict"}
      />
    </Fold>
  );
}
