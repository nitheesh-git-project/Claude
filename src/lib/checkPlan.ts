import { CHECK_MENU_LABELS, CHECK_TESTS, checkTest, type CheckMenu, type CheckTest, type TestRisk } from "@/lib/checkLibrary";
import type { ContraFlag } from "@/lib/exerciseLibrary";
import { sessionProtocol, type PatientPicture, type ProtocolStep, type SessionProtocol } from "@/lib/sessionProtocols";

// Today's check, as the physiotherapist chose it ("Check, find, treat",
// docs/rules/clinical.md "Choosing today's tests").
//
// A protocol keeps its spine: the safety check first, the Pain Map or the
// condition's own exam, the resting and after-test vitals, the summary and
// Home exercises last. Everything else - the protocol's own tests and the
// library's - is one ordered list the physiotherapist ticks before Start,
// placed where the protocol's first test stood. With nothing chosen (every
// run started before this, or a start that sends no list) the protocol is
// exactly as it was.
//
// The start route re-derives and checks the list (`chosenTestsProblem`), the
// run stores it, and every reader composes the same steps from it
// (`composeProtocol`), so the cockpit, the patient's screen and the save
// route agree on what each step may record.

/** The most tests one check may hold: a video check is 20-40 minutes. */
export const CHOSEN_TESTS_MAX = 16;
/** Past this many minutes the picker turns amber: a long check tires people. */
export const CHECK_MINUTES_AMBER = 15;

const PROTOCOL_MENUS: Record<string, readonly CheckMenu[]> = {
  ortho_back: ["back", "upper_back"],
  ortho_neck: ["neck", "upper_back"],
  ortho_arm: ["shoulder", "elbow_hand"],
  ortho_hip: ["hip"],
  ortho_knee: ["knee"],
  ortho_ankle: ["ankle"],
  ortho_general: ["back", "upper_back", "neck", "shoulder", "elbow_hand", "hip", "knee", "ankle"],
  neuro: ["stroke", "spinal_cord", "ms", "nerve"],
  neuro_parkinsons: ["parkinsons"],
  geriatric: ["falls"],
  cardiopulmonary: ["heart", "lungs"],
  pediatrics: ["children"],
};

export function menusForProtocol(protocolKey: string): readonly CheckMenu[] {
  return PROTOCOL_MENUS[protocolKey] ?? [];
}

/** The intake answers that pick which menu's tests are ticked (lower case). */
const NEURO_SUBTYPE_MENU: Record<string, CheckMenu> = {
  "stroke or brain injury": "stroke",
  "spinal cord injury": "spinal_cord",
  "multiple sclerosis": "ms",
  "nerve injury or neuropathy": "nerve",
};
const LUNG_CONDITIONS = ["copd (long-term lung disease)", "asthma or another lung condition"];

/** The menu whose tests are ticked for this patient: the protocol's first,
 *  or for neurology and heart and lungs the one the intake names. None for
 *  a neurology patient whose condition group is not recorded: only the
 *  protocol's own tests are ticked then. */
export function primaryMenu(protocolKey: string, intake: Readonly<Record<string, unknown>> | null | undefined): CheckMenu | null {
  const a = intake ?? {};
  const text = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim().toLowerCase() : "");
  if (protocolKey === "neuro") return NEURO_SUBTYPE_MENU[text("neuro_subtype")] ?? null;
  if (protocolKey === "cardiopulmonary") return LUNG_CONDITIONS.includes(text("cardio_condition")) ? "lungs" : "heart";
  if (protocolKey === "ortho_general") return null;
  return menusForProtocol(protocolKey)[0] ?? null;
}

/** A step that is the check's spine, never chosen: it keeps its place. */
export function isFixedStep(step: ProtocolStep): boolean {
  return (
    step.tool === "red_flags" || step.tool === "summary" || step.tool === "teach_exercises" || step.tool === "vitals" || !!step.layer
  );
}

/** The protocol's own tests: what was there before the library. */
export function protocolTests(protocol: SessionProtocol): ProtocolStep[] {
  return protocol.steps.filter((s) => !isFixedStep(s));
}

/** What the protocol's own tests find and take, for the picker. */
type BaseInfo = {
  finds: string;
  minutes: number;
  risks?: readonly TestRisk[];
  /** Offered in an orthopaedic check, never ticked for you: few homes have
   *  the room for it, and the joint's own tests answer the question. */
  needsSpace?: boolean;
  /** Marked from watching them walk, so it follows the walking whatever its
   *  own picture is. */
  afterWalking?: boolean;
};
const BASE_INFO: Record<string, BaseInfo> = {
  // Twenty questions read aloud; one minute when they were answered before the call.
  function: { finds: "how hard everyday tasks are, a score to track", minutes: 5 },
  knee_bend: { finds: "how far the knee bends", minutes: 2 },
  knee_straightening: { finds: "whether the knee straightens fully", minutes: 2 },
  chair_stand: { finds: "leg strength in 30 seconds", minutes: 2, risks: ["standing"] },
  walk: { finds: "walking speed over 10 metres; needs a clear 14-metre path", minutes: 3, risks: ["standing"], needsSpace: true },
  range: { finds: "how far the joint moves", minutes: 3 },
  walking_ability: { finds: "how much help walking needs", minutes: 1, afterWalking: true },
  up_and_go: { finds: "mobility and falls risk", minutes: 2, risks: ["standing"] },
  five_stands: { finds: "leg strength and speed", minutes: 1, risks: ["standing"] },
  standing_time: { finds: "standing on their own", minutes: 1 },
  steps_alone: { finds: "steps on their own", minutes: 1 },
  balance: { finds: "standing balance, feet closer and closer", minutes: 2, risks: ["standing"] },
  walking_speed: { finds: "walking speed over 4 metres", minutes: 2, risks: ["standing"] },
  daily_living: { finds: "independence in daily living", minutes: 2 },
  breathless_now: { finds: "breathlessness at rest", minutes: 1 },
  sit_to_stand: { finds: "exercise capacity in one minute", minutes: 2, risks: ["standing"] },
};

/** Why a test is not ticked for this patient, from the intake's flags. */
export function cautionFor(risks: readonly TestRisk[], flags: ReadonlySet<ContraFlag>): string | null {
  if (flags.has("cannot_stand") && risks.some((r) => r === "standing" || r === "one_leg" || r === "floor")) {
    return "Needs standing: the intake says they cannot stand";
  }
  if (flags.has("high_fall_risk") && risks.some((r) => r === "one_leg" || r === "floor")) {
    return "On one leg or the floor: a high fall risk";
  }
  if (flags.has("sternal_precautions") && risks.includes("arm_lift")) {
    return "Pushes or lifts with the arms: the breastbone is healing";
  }
  return null;
}

export type CheckOption = {
  id: string;
  title: string;
  finds: string;
  minutes: number;
  /** null for the protocol's own tests ("Usual for this check"). */
  menu: CheckMenu | null;
  /** Shown beside it, and it is never ticked for you, when set. */
  caution: string | null;
  needsHelper: boolean;
  /** From beyond this check's own areas: the rest of the library. */
  wider: boolean;
  /** Where the patient is for it, for the order the check runs in. */
  position: number;
};

/** The order positions come in. The call starts with the patient on a chair,
 *  so what is done sitting comes first, then lying down once, then up. */
const POSITION_ORDER: Record<PatientPicture, number> = {
  talking: 0,
  scale_0_10: 0,
  scale_0_4: 0,
  sitting: 1,
  lying: 2,
  chair_stand: 3,
  standing: 4,
  balance: 4,
  walking: 5,
};

/** Chosen tests in the order the check runs them: by position, so nobody in
 *  pain lies down and gets up again for each one; within a position, the
 *  list's own order. */
export function byPosition(options: readonly CheckOption[], chosen: Iterable<string>): string[] {
  const wanted = new Set(chosen);
  return options
    .filter((o) => wanted.has(o.id))
    .sort((a, b) => a.position - b.position)
    .map((o) => o.id);
}

/** The library tests a protocol offers: the whole library for its profile
 *  kind (the measure must be recordable for this kind of patient), less any
 *  switched off in Settings. Its own menus' tests come first, in the
 *  library's order; then the rest of the library, menu by menu, so the
 *  physiotherapist can add any test the patient's kind allows. */
export function offeredLibraryTests(protocol: SessionProtocol, off: ReadonlySet<string> = new Set()): CheckTest[] {
  const menus = menusForProtocol(protocol.key);
  const forKind = CHECK_TESTS.filter((t) => !off.has(t.key) && t.kinds.includes(protocol.profileKind));
  const near = forKind.filter((t) => t.menus.some((m) => menus.includes(m)));
  const rest = forKind
    .filter((t) => !t.menus.some((m) => menus.includes(m)))
    .map((t, i) => ({ t, i, rank: MENU_ORDER.indexOf(t.menus[0]) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.t);
  return [...near, ...rest];
}

const MENU_ORDER = Object.keys(CHECK_MENU_LABELS) as CheckMenu[];

export type CheckChoices = {
  options: CheckOption[];
  /** Ticked for you: the protocol's own tests and the primary menu's
   *  recommended ones, less any with a caution or that needs a long path. */
  recommended: string[];
  /** What the picker opens with: last time's list where there was one. */
  initial: string[];
};

export function checkChoices(
  protocol: SessionProtocol,
  input: {
    off?: ReadonlySet<string>;
    flags?: ReadonlySet<ContraFlag>;
    intake?: Readonly<Record<string, unknown>> | null;
    lastChosen?: readonly string[] | null;
    /** Steps the patient has already answered before the call (prepQuestions.ts). */
    answered?: ReadonlySet<string>;
  } = {}
): CheckChoices {
  const flags = input.flags ?? new Set<ContraFlag>();
  const menus = menusForProtocol(protocol.key);
  const options: CheckOption[] = protocolTests(protocol).map((s) => {
    const info = BASE_INFO[s.id];
    return {
      id: s.id,
      title: s.title,
      finds: info?.finds ?? "",
      minutes: input.answered?.has(s.id) ? 1 : info?.minutes ?? 2,
      menu: null,
      caution: cautionFor(info?.risks ?? [], flags),
      needsHelper: s.needsHelper,
      wider: false,
      position: info?.afterWalking ? POSITION_ORDER.walking : POSITION_ORDER[s.patientPicture],
    };
  });
  for (const t of offeredLibraryTests(protocol, input.off)) {
    const own = t.menus.find((m) => menus.includes(m));
    options.push({
      id: t.key,
      title: t.step.title,
      finds: t.finds,
      minutes: t.minutes,
      menu: own ?? t.menus[0] ?? null,
      caution: cautionFor(t.risks ?? [], flags),
      needsHelper: t.step.needsHelper,
      wider: !own,
      position: POSITION_ORDER[t.step.patientPicture],
    });
  }
  const primary = primaryMenu(protocol.key, input.intake);
  const recommended = options
    .filter((o) => !o.caution)
    .filter((o) => !(protocol.profileKind === "ortho" && o.menu === null && BASE_INFO[o.id]?.needsSpace))
    .filter((o) => o.menu === null || (primary !== null && (checkTest(o.id)?.recommendedIn ?? []).includes(primary)))
    .map((o) => o.id);
  const offeredIds = new Set(options.map((o) => o.id));
  const last = (input.lastChosen ?? []).filter((id) => offeredIds.has(id));
  const suggested = byPosition(options, recommended);
  return { options, recommended: suggested, initial: last.length > 0 ? byPosition(options, last) : suggested };
}

/** Minutes for a list of chosen ids, by the options' estimates. */
export function chosenMinutes(options: readonly CheckOption[], chosen: readonly string[]): number {
  const byId = new Map(options.map((o) => [o.id, o.minutes]));
  return chosen.reduce((sum, id) => sum + (byId.get(id) ?? 0), 0);
}

/** The picker's groups, in the options' order: the protocol's own tests
 *  first ("Usual for this check"), then each menu. */
export function optionGroups(options: readonly CheckOption[]): { menu: CheckMenu | null; label: string; options: CheckOption[] }[] {
  const groups: { menu: CheckMenu | null; label: string; options: CheckOption[] }[] = [];
  for (const o of options) {
    let g = groups.find((x) => x.menu === o.menu);
    if (!g) {
      g = { menu: o.menu, label: o.menu ? CHECK_MENU_LABELS[o.menu] : "Usual for this check", options: [] };
      groups.push(g);
    }
    g.options.push(o);
  }
  return groups;
}

/**
 * The picker's search: every word typed must appear in the test's name,
 * what it finds or its area (any case). An empty query matches nothing, so
 * the grouped list shows instead.
 */
export function searchOptions(options: readonly CheckOption[], query: string): CheckOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return options.filter((o) => {
    const hay = `${o.title} ${o.finds} ${o.menu ? CHECK_MENU_LABELS[o.menu] : "usual for this check"}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Why a sent list cannot be kept, or null. The list is ids, unique, at most
 * CHOSEN_TESTS_MAX, each one of this protocol's own tests or a library test
 * it offers (not switched off). An empty list is allowed: a check of the
 * spine alone (safety, the exam, the summary, Home exercises).
 */
export function chosenTestsProblem(protocol: SessionProtocol, chosen: unknown, off: ReadonlySet<string> = new Set()): string | null {
  if (!Array.isArray(chosen)) return "The tests must be a list.";
  if (chosen.length > CHOSEN_TESTS_MAX) return `Choose at most ${CHOSEN_TESTS_MAX} tests.`;
  const allowed = new Set([...protocolTests(protocol).map((s) => s.id), ...offeredLibraryTests(protocol, off).map((t) => t.key)]);
  const seen = new Set<string>();
  for (const id of chosen) {
    if (typeof id !== "string" || !allowed.has(id)) return "One of those tests is not offered for this check.";
    if (seen.has(id)) return "A test is listed twice.";
    seen.add(id);
  }
  return null;
}

/**
 * The protocol with the chosen tests in place of its own: the spine keeps
 * its order, and the chosen list (in the order given) stands where the
 * protocol's first test stood - after the safety check, the exam and the
 * resting check, before the after-test check and the summary. An id this
 * protocol does not offer is dropped (a stored list is re-read, never
 * trusted). null keeps the protocol as it is.
 */
export function composeProtocol(protocol: SessionProtocol, chosen: readonly string[] | null | undefined): SessionProtocol {
  if (!chosen) return protocol;
  const own = new Map(protocolTests(protocol).map((s) => [s.id, s]));
  const library = new Map(offeredLibraryTests(protocol).map((t) => [t.key, t.step]));
  const picked: ProtocolStep[] = [];
  const seen = new Set<string>();
  for (const id of chosen) {
    const step = own.get(id) ?? library.get(id);
    if (step && !seen.has(id)) {
      picked.push(step);
      seen.add(id);
    }
  }
  const firstTest = protocol.steps.findIndex((s) => !isFixedStep(s));
  const at = firstTest >= 0 ? firstTest : protocol.steps.findIndex((s) => s.tool === "summary");
  const before = protocol.steps.slice(0, at).filter(isFixedStep);
  const after = protocol.steps.slice(at).filter(isFixedStep);
  return { ...protocol, steps: [...before, ...picked, ...after] };
}

/** Read a stored chosen_tests value: a list of text, or null. */
export function parseChosenTests(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((v): v is string => typeof v === "string");
}

/** The steps a run follows: its protocol with the tests it was started
 *  with. Every reader of a run uses this, never the bare protocol. */
export function runProtocol(run: { protocolKey: string; chosenTests: readonly string[] | null }): SessionProtocol | null {
  const protocol = sessionProtocol(run.protocolKey);
  return protocol ? composeProtocol(protocol, run.chosenTests) : null;
}

/** Every step a run of this protocol could hold - its own and every
 *  library test it offers - for reading the patient's screen, which names
 *  only the protocol and the step. */
export function displayProtocol(protocolKey: string): SessionProtocol | null {
  const protocol = sessionProtocol(protocolKey);
  if (!protocol) return null;
  return composeProtocol(protocol, [...protocolTests(protocol).map((s) => s.id), ...offeredLibraryTests(protocol).map((t) => t.key)]);
}
