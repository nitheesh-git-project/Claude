import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECK_TESTS } from "@/lib/checkLibrary";
import { EXERCISE_LIBRARY } from "@/lib/exerciseLibrary";
import { DEFAULT_CHECK_SETTINGS, parseKeyList, parseSternalRule, type CheckSettings } from "@/lib/checkSettings";

const TEST_KEYS = new Set(CHECK_TESTS.map((t) => t.key));
const EXERCISE_KEYS = new Set(EXERCISE_LIBRARY.map((e) => e.key));

export type CheckSettingsRead = { status: "ok"; settings: CheckSettings } | { status: "unreadable" };

/**
 * The clinic's test and exercise switches and its sternal rule, in their own
 * query (the licensed-measures posture): a database without the columns yet
 * reads as the defaults - everything on, the strict rule, which is how the
 * app behaved before them - and a failed read is "unreadable", never
 * "everything on".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadCheckSettings(admin: SupabaseClient<any, any, any>): Promise<CheckSettingsRead> {
  try {
    const { data, error } = await admin
      .from("site_settings")
      .select("check_tests_off, exercises_off, sternal_precautions_rule")
      .eq("id", true)
      .maybeSingle();
    if (error) return error.code === "42703" ? { status: "ok", settings: DEFAULT_CHECK_SETTINGS } : { status: "unreadable" };
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      status: "ok",
      settings: {
        testsOff: parseKeyList(row.check_tests_off, TEST_KEYS),
        exercisesOff: parseKeyList(row.exercises_off, EXERCISE_KEYS),
        sternalRule: parseSternalRule(row.sternal_precautions_rule),
      },
    };
  } catch {
    return { status: "unreadable" };
  }
}
