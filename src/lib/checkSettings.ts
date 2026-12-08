// The clinic's switches for "Check, find, treat" (site_settings, owner
// approved Dec 2026): library tests and home exercises it has switched off,
// and the sternal-precautions rule the home plan follows. Pure parsing,
// shared by the server reads, the admin route and the screens.

export type SternalRule = "strict" | "tube";
export const STERNAL_RULES: readonly SternalRule[] = ["strict", "tube"];
export const DEFAULT_STERNAL_RULE: SternalRule = "strict";

export type CheckSettings = {
  testsOff: ReadonlySet<string>;
  exercisesOff: ReadonlySet<string>;
  sternalRule: SternalRule;
};

export const DEFAULT_CHECK_SETTINGS: CheckSettings = {
  testsOff: new Set(),
  exercisesOff: new Set(),
  sternalRule: DEFAULT_STERNAL_RULE,
};

/** A stored list of keys, read safely: anything but text is dropped, and
 *  only keys the code knows are kept. */
export function parseKeyList(raw: unknown, known: ReadonlySet<string>): Set<string> {
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((k): k is string => typeof k === "string" && known.has(k)));
}

export function parseSternalRule(raw: unknown): SternalRule {
  return raw === "tube" ? "tube" : DEFAULT_STERNAL_RULE;
}

/** A list an admin sent, normalised (unique, sorted) - or refused when it
 *  names a key that does not exist, so a typo never reads as saved. */
export function normaliseKeyList(raw: unknown, known: ReadonlySet<string>): { ok: true; keys: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "value must be a list" };
  if (raw.length > 500) return { ok: false, error: "too many entries" };
  for (const k of raw) {
    if (typeof k !== "string" || !known.has(k)) return { ok: false, error: `unknown entry ${JSON.stringify(k)}` };
  }
  return { ok: true, keys: [...new Set(raw as string[])].sort() };
}
