import type { SupabaseClient } from "@supabase/supabase-js";
import { parseConditionSpecialty } from "@/lib/conditionSpecialty";
import { profileKindFor } from "@/lib/profileKind";
import { parseAreaPain } from "@/lib/conditionIntake";
import { PREP_QUESTIONS_AGAIN_MS, answeredCount, parsePrepAnswers, prepQuestionStep, type PrepAnswers } from "@/lib/prepQuestions";
import { sessionProtocol } from "@/lib/sessionProtocols";
import { PREP_LEAD_MS, prepListFor, prepListForProtocol, prepWindowOpen, type PrepList, type Readiness } from "@/lib/sessionPrep";

// Reads for the guided check's get-ready list (phase 2, P1). The patient's
// side uses the patient's own client (RLS on appointments and
// patient_condition_profiles is the gate); the therapist's start screen uses
// the service role after the page's own assigned-therapist guard.
// `patient_ready_at` is migration-dependent, so it is read in its own call
// and a database without it shows the list with no "ready" state rather than
// nothing.

export type PatientPrep =
  | { status: "none" }
  | { status: "ok"; appointmentId: string; slotTime: string; list: PrepList; readyAt: string | null; questions: { measureKey: string; answers: PrepAnswers | null } | null };

/** The patient's next video session whose get-ready list is open now, with
 *  the list for their condition type and whether they already said ready.
 *  Any failed read shows no card: the list is a help, never a claim. */
export async function loadPatientPrep(supabase: SupabaseClient, patientId: string, nowMs: number): Promise<PatientPrep> {
  try {
    const from = new Date(nowMs - 4 * 60 * 60 * 1000).toISOString();
    const to = new Date(nowMs + PREP_LEAD_MS).toISOString();
    const { data: rows, error } = await supabase
      .from("appointments")
      .select("id, slot_time, duration_minutes, visit_mode, status, concern")
      .eq("patient_id", patientId)
      .eq("status", "confirmed")
      .gte("slot_time", from)
      .lte("slot_time", to)
      .order("slot_time", { ascending: true })
      .limit(10);
    if (error || !rows) return { status: "none" };
    const next = rows.find(
      (r) => (r.visit_mode ?? "online") === "online" && typeof r.slot_time === "string" && prepWindowOpen(r.slot_time, r.duration_minutes as number | null, nowMs)
    );
    if (!next) return { status: "none" };

    const [profileRead, readyRead] = await Promise.all([
      supabase.from("patient_condition_profiles").select("specialty, data").eq("patient_id", patientId).maybeSingle(),
      supabase.from("appointments").select("patient_ready_at").eq("id", next.id).maybeSingle(),
    ]);
    const list = profileRead.error
      ? null
      : profileRead.data
        ? prepListFor(profileKindFor(parseConditionSpecialty(profileRead.data.specialty), (profileRead.data.data ?? {}) as Record<string, unknown>), {
            intakeAreas: parseAreaPain(
              typeof (profileRead.data.data as Record<string, unknown> | null)?.area_pain === "string"
                ? ((profileRead.data.data as Record<string, unknown>).area_pain as string)
                : null
            ).map((a) => ({ region: a.region, pain: a.pain })),
            painLocation:
              typeof (profileRead.data.data as Record<string, unknown> | null)?.pain_location === "string"
                ? ((profileRead.data.data as Record<string, unknown>).pain_location as string)
                : null,
            mainProblem:
              typeof (profileRead.data.data as Record<string, unknown> | null)?.chief_complaint === "string"
                ? ((profileRead.data.data as Record<string, unknown>).chief_complaint as string)
                : null,
            concern: typeof (next as { concern?: unknown }).concern === "string" ? ((next as { concern?: string }).concern as string) : null,
          })
        : prepListForProtocol("ortho_general");
    if (!list) return { status: "none" };
    const readyAt = !readyRead.error && typeof readyRead.data?.patient_ready_at === "string" ? readyRead.data.patient_ready_at : null;
    const questions = await loadPrepQuestions(supabase, { patientId, appointmentId: next.id as string, protocolKey: list.protocolKey, nowMs });
    return { status: "ok", appointmentId: next.id as string, slotTime: next.slot_time as string, list, readyAt, questions };
  } catch {
    return { status: "none" };
  }
}

/** The questions to offer with the list, and what was answered so far. Null
 *  when the check has none, when the last score is recent enough to stand, or
 *  when either read failed: then they are asked on the call, as before. */
async function loadPrepQuestions(
  supabase: SupabaseClient,
  input: { patientId: string; appointmentId: string; protocolKey: string; nowMs: number }
): Promise<{ measureKey: string; answers: PrepAnswers | null } | null> {
  const protocol = sessionProtocol(input.protocolKey);
  const step = protocol && prepQuestionStep(protocol);
  if (!step) return null;
  const { measureKey } = step.questions;
  const [answered, recent] = await Promise.all([
    supabase.from("session_prep_answers").select("answers").eq("appointment_id", input.appointmentId).eq("measure_key", measureKey).maybeSingle(),
    supabase
      .from("outcome_measurements")
      .select("id")
      .eq("patient_id", input.patientId)
      .eq("measure_key", measureKey)
      .gte("measured_at", new Date(input.nowMs - PREP_QUESTIONS_AGAIN_MS).toISOString())
      .limit(1),
  ]);
  if (answered.error || recent.error || recent.data.length > 0) return null;
  return { measureKey, answers: answered.data ? parsePrepAnswers(measureKey, answered.data.answers) : null };
}

export type AnsweredBefore = Record<string, { answers: PrepAnswers; answeredAt: string }>;

/** What the patient answered before this session, by questionnaire, for the
 *  guided check (service role, after the page's own guard). With no session
 *  named, their answers from the last two days. Empty when there are none or
 *  the read failed: the physiotherapist then asks, as before. */
export async function loadAnsweredBefore(admin: SupabaseClient, input: { patientId: string; appointmentId: string | null; nowMs: number }): Promise<AnsweredBefore> {
  try {
    const mine = admin.from("session_prep_answers").select("measure_key, answers, answered_at").eq("patient_id", input.patientId);
    const { data, error } = await (
      input.appointmentId ? mine.eq("appointment_id", input.appointmentId) : mine.gte("answered_at", new Date(input.nowMs - PREP_LEAD_MS).toISOString())
    ).order("answered_at", { ascending: true });
    if (error || !data) return {};
    const found: AnsweredBefore = {};
    for (const row of data) {
      const answers = parsePrepAnswers(row.measure_key as string, row.answers);
      if (answers && answeredCount(answers) > 0) found[row.measure_key as string] = { answers, answeredAt: row.answered_at as string };
    }
    return found;
  } catch {
    return {};
  }
}

/**
 * What the therapist's start screen says about the list: the named session
 * when the page was opened from one, else this therapist's session with the
 * patient that is on now or next today. "unknown" when a read failed or the
 * column is not there yet.
 */
export async function loadPatientReadiness(
  admin: SupabaseClient,
  input: { therapistId: string; patientId: string; appointmentId: string | null; nowMs: number }
): Promise<Readiness> {
  try {
    let id = input.appointmentId;
    if (!id) {
      const { data, error } = await admin
        .from("appointments")
        .select("id, visit_mode")
        .eq("patient_id", input.patientId)
        .eq("therapist_id", input.therapistId)
        .eq("status", "confirmed")
        .gte("slot_time", new Date(input.nowMs - 4 * 60 * 60 * 1000).toISOString())
        .lte("slot_time", new Date(input.nowMs + 12 * 60 * 60 * 1000).toISOString())
        .order("slot_time", { ascending: true })
        .limit(5);
      if (error) return { status: "unknown" };
      id = (data ?? []).find((r) => (r.visit_mode ?? "online") === "online")?.id ?? null;
      if (!id) return { status: "no_session" };
    }
    const { data, error } = await admin
      .from("appointments")
      .select("patient_ready_at")
      .eq("id", id)
      .eq("patient_id", input.patientId)
      .eq("therapist_id", input.therapistId)
      .maybeSingle();
    if (error) return { status: "unknown" };
    if (!data) return { status: "no_session" };
    return typeof data.patient_ready_at === "string" ? { status: "ready", at: data.patient_ready_at } : { status: "not_yet" };
  } catch {
    return { status: "unknown" };
  }
}
