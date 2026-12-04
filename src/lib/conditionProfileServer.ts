import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  mergeIntakeQuestionOverrides,
  questionsForSpecialty,
  type IntakeQuestion,
  type IntakeQuestionOverrideRow,
} from "@/lib/conditionIntake";
import {
  subjectFromRow,
  subjectOptions,
  type ProfileSubject,
  type SubjectOption,
} from "@/lib/profileSubject";
import {
  DEFAULT_CONDITION_SPECIALTY,
  DEFAULT_ENABLED_INTAKE_SPECIALTIES,
  isConditionSpecialty,
  parseConditionSpecialty,
  type ConditionSpecialty,
} from "@/lib/conditionSpecialty";

// Server-side helpers every condition-profile route and page needs, in one
// place so seven call sites cannot grow seven slightly different copies of
// "which question set is this patient's, and what has the admin reworded".

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyClient = SupabaseClient<any, any, any>;

export type ConditionProfileCore = {
  exists: boolean;
  specialty: ConditionSpecialty;
  /** True once a specialty has actually been chosen by a therapist, as
   *  opposed to the column's ortho default on a row that predates the
   *  choice or was created by an autosave. */
  specialtyChosen: boolean;
  data: Record<string, string>;
  draftData: Record<string, string> | null;
  status: string;
  /** The version token for the compare-and-set in /onboard. */
  updatedAt: string | null;
  /** The record itself could not be read. Not "there is no record": a
   *  caller that writes must say "try again" (503) rather than treat an
   *  unreadable record as an empty one -- which is how an outage became
   *  "this patient was never onboarded" and, on the onboard route, a
   *  success reply for a write that never happened. The `specialty` column
   *  is read separately and its failure is deliberately tolerated (a
   *  database that predates it), so only the base read counts here. */
  unreadable: boolean;
};

/** The 503 a write route answers with when `unreadable` is set. */
export function conditionProfileUnavailable(): NextResponse {
  return NextResponse.json(
    { error: "We couldn't read this health profile just now, so nothing was changed. Please try again." },
    { status: 503 }
  );
}

/** The 503 for an access check that could not be run -- a failed read is
 *  "we couldn't check", never "you may not". */
export function conditionAccessUnavailable(): NextResponse {
  return NextResponse.json(
    { error: "We couldn't check your access to this health profile just now. Please try again." },
    { status: 503 }
  );
}

/** Reads the profile plus its specialty. `specialty` and `triage_data` are
 *  new columns, so they go in their own call and are merged in -- a live
 *  database may not have them yet, and one unknown-column error must not
 *  blank the answers, the status and the draft along with them (the rule
 *  sessionCode.ts documents). */
export async function loadConditionProfileCore(
  admin: AnyClient,
  patientId: string
): Promise<ConditionProfileCore> {
  const [{ data: base, error: baseError }, { data: specialtyRow }] = await Promise.all([
    admin
      .from("patient_condition_profiles")
      .select("data, draft_data, status, updated_at")
      .eq("patient_id", patientId)
      .maybeSingle(),
    admin
      .from("patient_condition_profiles")
      .select("specialty")
      .eq("patient_id", patientId)
      .maybeSingle(),
  ]);

  const data = (base?.data as Record<string, string> | null) ?? {};
  // "A therapist has chosen this" is "there is a record on file", not "the
  // column is non-null" -- the column defaults to ortho, and an autosaved
  // draft creates the row before anyone has decided anything.
  const hasRecord = Object.values(data).some((v) => typeof v === "string" && v.trim());

  return {
    exists: !!base,
    specialty: parseConditionSpecialty(specialtyRow?.specialty),
    specialtyChosen: hasRecord,
    data,
    draftData: (base?.draft_data as Record<string, string> | null) ?? null,
    status: (base?.status as string | null) ?? "not_started",
    updatedAt: (base?.updated_at as string | null) ?? null,
    unreadable: !!baseError,
  };
}

/** The specialty's question list with the admin's wording and
 *  required-ness overrides applied. */
export async function loadMergedIntakeQuestions(
  admin: AnyClient,
  specialty: ConditionSpecialty = DEFAULT_CONDITION_SPECIALTY
): Promise<IntakeQuestion[]> {
  const { data: rows } = await admin
    .from("intake_question_templates")
    .select("question_key, question_text, required, specialty");
  return mergeIntakeQuestionOverrides(
    questionsForSpecialty(specialty),
    (rows ?? []) as IntakeQuestionOverrideRow[],
    specialty
  );
}

/** Which specialties triage may offer. Read on its own for the usual
 *  migration-tolerance reason, and failing OPEN rather than closed: a
 *  missing column must not make every specialty unavailable and leave a
 *  clinician unable to onboard anyone. */
export async function readEnabledSpecialties(admin: AnyClient): Promise<ConditionSpecialty[]> {
  const { data } = await admin
    .from("site_settings")
    .select("enabled_intake_specialties")
    .eq("id", true)
    .maybeSingle();
  const raw = data?.enabled_intake_specialties;
  // Failing open means the column's own default -- the three original types.
  // The two phase-6a types are never switched on by a failed read: they are
  // off until an admin chooses them.
  if (!Array.isArray(raw)) return [...DEFAULT_ENABLED_INTAKE_SPECIALTIES];
  const parsed = raw.filter(isConditionSpecialty);
  // Never empty, and ortho is always available: an admin cannot switch off
  // every specialty and leave triage with nothing to pick.
  return parsed.length > 0 ? Array.from(new Set(["ortho" as const, ...parsed])) : [...DEFAULT_ENABLED_INTAKE_SPECIALTIES];
}

/** Whose record this is. Its own read for the usual reason -- the columns are
 *  new, and a database that predates them must not blank the answers -- so a
 *  missing column (42703) is the account holder, which is what every record
 *  without one is. Any other failure is `null`: "we couldn't check", never
 *  "it is the account holder's". */
export async function loadProfileSubject(admin: AnyClient, patientId: string): Promise<ProfileSubject | null> {
  const { data, error } = await admin
    .from("patient_condition_profiles")
    .select("subject_kind, subject_name, subject_relationship, subject_age")
    .eq("patient_id", patientId)
    .maybeSingle();
  if (error) return error.code === "42703" ? subjectFromRow(null) : null;
  return subjectFromRow(data);
}

/** The family members this therapist has a live or delivered session for.
 *  `null` when the sessions could not be read. */
export async function loadSubjectOptions(
  admin: AnyClient,
  therapistId: string,
  patientId: string
): Promise<SubjectOption[] | null> {
  const { data, error } = await admin
    .from("appointments")
    .select("id, notes, slot_time")
    .eq("patient_id", patientId)
    .eq("therapist_id", therapistId)
    .in("status", ["requested", "confirmed", "completed"])
    .order("slot_time", { ascending: false })
    .limit(100);
  if (error) return null;
  return subjectOptions((data ?? []) as { id: string; notes: string | null; slot_time: string }[]);
}
