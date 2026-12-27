import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverNowMs } from "@/lib/debugClock";
import { preExerciseCheck, resolveOxygenStopLimit, type PreExerciseCheck } from "@/lib/cardioSafety";
import type { MeasurementConditions } from "@/lib/outcomeMeasures";
import { OUTCOME_MEASUREMENT_SELECT, parseMeasurementRow, type MeasurementPoint } from "@/lib/outcomeSeries";
import { needsPreExerciseCheck, type PatientAreaHints, type ProtocolStep, type SessionProtocol } from "@/lib/sessionProtocols";
import { displayProtocol, parseChosenTests, runProtocol } from "@/lib/checkPlan";
import {
  ASSESSMENT_LIVE_DISPLAY_SELECT,
  ASSESSMENT_RUN_EVENT_SELECT,
  ASSESSMENT_RUN_SELECT,
  checkRunAbandon,
  checkRunOpen,
  checkRunSave,
  orderRunEvents,
  parseLiveDisplayRow,
  parseRunEventRow,
  parseRunRow,
  preExerciseVitalsFromRun,
  runStateFromEvents,
  type AssessmentRun,
  type LiveDisplayView,
  type LiveDisplayWrite,
  type RunEvent,
  type RunRefusal,
  type RunState,
} from "@/lib/assessmentRun";
import { requireAssignedTherapist, requireSignedInUser, requireStartedSession } from "@/lib/therapistClinicalGate";
import type { IntakeRead, LastNoteRead } from "@/lib/cockpitBriefing";
import { contraFlagsFromIntake } from "@/lib/exercisePlan";
import type { ContraFlag } from "@/lib/exerciseLibrary";
import { parseAreaPain, type AreaPainEntry } from "@/lib/conditionIntake";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatSlotTime } from "@/lib/formatSlotTime";
import type { LiveCheckSession } from "@/lib/liveCheckBanner";
import { isNoteEditable, noteEditHoursLeft, type SessionNoteRow } from "@/lib/sessionNotes";
import { SESSION_SUMMARY_SELECT, summaryForDialog, type SessionSummaryRow, type SummaryForDialog } from "@/lib/sessionSummary";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import { loadRecommendableRates } from "@/lib/carePlanServer";
import { readCarePlanRequiresApproval } from "@/lib/carePlanAuthoring";
import type { RecommendableRate } from "@/lib/carePlans";

// The server half of the guided check (phase 7a): the reads every
// screen uses and the gate every run route shares. The shapes and the rules
// are assessmentRun.ts (pure, tested); this file only reads and answers.
//
// Every read answers a discriminated result -- "could not read" is never
// "no run" (clinical.md's rule 7 for the exam reads, and "a check that could
// not be run is not a check that came back negative").

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyClient = SupabaseClient<any, any, any>;
type AdminClient = ReturnType<typeof createAdminClient>;

/** Generous: a run is tens of events. Past it the run is unreadable rather
 *  than judged on a short history. */
export const RUN_EVENTS_MAX_ROWS = 2_000;

// 42703: a column this code reads (chosen_tests) is not applied yet.
const MISSING_TABLE = new Set(["42P01", "PGRST205", "42703"]);

export function databaseNotReady(): NextResponse {
  return NextResponse.json(
    { error: "This database has not been updated for guided checks yet.", code: "not_migrated" },
    { status: 503 }
  );
}

export function couldNotCheck(): NextResponse {
  return NextResponse.json({ error: "We couldn't check this assessment just now. Please try again." }, { status: 503 });
}

export function refusalResponse(refusal: RunRefusal): NextResponse {
  return NextResponse.json({ error: refusal.error, code: refusal.code }, { status: refusal.status });
}

// --- Reads ------------------------------------------------------------------------

export type RunRead =
  | { status: "ok"; run: AssessmentRun; events: RunEvent[] }
  | { status: "not_found" }
  | { status: "not_migrated" }
  | { status: "unreadable" };

async function loadEvents(client: AnyClient, runId: string): Promise<RunEvent[] | null> {
  const { data, error } = await client
    .from("assessment_run_events")
    .select(ASSESSMENT_RUN_EVENT_SELECT)
    .eq("run_id", runId)
    .order("created_at", { ascending: true })
    .limit(RUN_EVENTS_MAX_ROWS + 1);
  if (error || !data || data.length > RUN_EVENTS_MAX_ROWS) return null;
  const events = data.map(parseRunEventRow);
  if (events.some((e) => e === null)) return null;
  return orderRunEvents(events as RunEvent[]);
}

/** One run and its events. The therapist's cockpit and the admin's read
 *  pass the service-role client after their own access checks. */
export async function loadRun(client: AnyClient, runId: string): Promise<RunRead> {
  try {
    const { data, error } = await client.from("assessment_runs").select(ASSESSMENT_RUN_SELECT).eq("id", runId).maybeSingle();
    if (error) {
      if (MISSING_TABLE.has(error.code ?? "")) return { status: "not_migrated" };
      if (error.code === "22P02") return { status: "not_found" };
      return { status: "unreadable" };
    }
    if (!data) return { status: "not_found" };
    const run = parseRunRow(data);
    if (!run) return { status: "unreadable" };
    const events = await loadEvents(client, run.id);
    if (!events) return { status: "unreadable" };
    return { status: "ok", run, events };
  } catch {
    return { status: "unreadable" };
  }
}

export type ActiveRunRead =
  | { status: "ok"; run: AssessmentRun | null; events: RunEvent[] }
  | { status: "not_migrated" }
  | { status: "unreadable" };

/** The patient's run in progress, if there is one (at most one, by index). */
export async function loadActiveRun(client: AnyClient, patientId: string): Promise<ActiveRunRead> {
  try {
    const { data, error } = await client
      .from("assessment_runs")
      .select(ASSESSMENT_RUN_SELECT)
      .eq("patient_id", patientId)
      .eq("status", "in_progress")
      .maybeSingle();
    if (error) return MISSING_TABLE.has(error.code ?? "") ? { status: "not_migrated" } : { status: "unreadable" };
    if (!data) return { status: "ok", run: null, events: [] };
    const run = parseRunRow(data);
    if (!run) return { status: "unreadable" };
    const events = await loadEvents(client, run.id);
    if (!events) return { status: "unreadable" };
    return { status: "ok", run, events };
  } catch {
    return { status: "unreadable" };
  }
}

export type LiveDisplayRead =
  | { status: "ok"; display: LiveDisplayView | null; serverNow: string }
  | { status: "unreadable" };

/**
 * What the patient's companion screen shows: their newest live display row,
 * read with THEIR OWN RLS-scoped client (assessment_live_display_select_own
 * is the gate). Null when there is none. A row whose text does not pass the
 * patient-safe whitelist is not shown at all -- "unreadable", never a
 * partial screen. `serverNow` lets the screen correct its own clock.
 */
export async function loadLiveDisplay(client: AnyClient, patientId: string): Promise<LiveDisplayRead> {
  try {
    const { data, error } = await client
      .from("assessment_live_display")
      .select(ASSESSMENT_LIVE_DISPLAY_SELECT)
      .eq("patient_id", patientId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const serverNow = new Date().toISOString();
    if (error) return MISSING_TABLE.has(error.code ?? "") ? { status: "ok", display: null, serverNow } : { status: "unreadable" };
    if (!data) return { status: "ok", display: null, serverNow };
    const view = parseLiveDisplayRow(data, displayProtocol, "counter");
    if (!view) return { status: "unreadable" };
    return { status: "ok", display: view, serverNow };
  } catch {
    return { status: "unreadable" };
  }
}

/**
 * The booked session a guided check belongs to, for the live check banner's
 * end time (liveCheckBanner.ts): the run's appointment, read with the admin
 * client but only for this patient's own run. `none` for a run started
 * outside a session; `unreadable` when it could not be read -- the banner
 * then stays up until End rather than guessing an end time.
 */
export async function loadLiveCheckSession(
  admin: AnyClient,
  runId: string,
  patientId: string
): Promise<{ status: "ok"; session: LiveCheckSession | null } | { status: "unreadable" }> {
  try {
    const run = await admin.from("assessment_runs").select("appointment_id").eq("id", runId).eq("patient_id", patientId).maybeSingle();
    if (run.error) return { status: "unreadable" };
    const appointmentId = (run.data as { appointment_id?: unknown } | null)?.appointment_id;
    if (typeof appointmentId !== "string") return { status: "ok", session: null };
    const appt = await admin
      .from("appointments")
      .select("slot_time, duration_minutes")
      .eq("id", appointmentId)
      .eq("patient_id", patientId)
      .maybeSingle();
    if (appt.error) return { status: "unreadable" };
    const row = appt.data as { slot_time?: unknown; duration_minutes?: unknown } | null;
    if (!row || typeof row.slot_time !== "string" || typeof row.duration_minutes !== "number") return { status: "ok", session: null };
    return { status: "ok", session: { slotTime: row.slot_time, durationMinutes: row.duration_minutes } };
  } catch {
    return { status: "unreadable" };
  }
}

/** The outcome measurements a run's "saved" events point at. */
export async function loadRunMeasurements(
  client: AnyClient,
  events: readonly RunEvent[]
): Promise<{ status: "ok"; measurements: MeasurementPoint[] } | { status: "unreadable" }> {
  const ids = [...new Set(events.map((e) => e.measurementId).filter((id): id is string => !!id))];
  if (ids.length === 0) return { status: "ok", measurements: [] };
  try {
    const { data, error } = await client.from("outcome_measurements").select(OUTCOME_MEASUREMENT_SELECT).in("id", ids);
    if (error || !data) return { status: "unreadable" };
    const points = data.map(parseMeasurementRow).filter((p): p is MeasurementPoint => !!p);
    return { status: "ok", measurements: points };
  } catch {
    return { status: "unreadable" };
  }
}

/** The pain score the run saved, 0 to 10, for the patient's draft. Null when
 *  the step was not saved or the read failed: the draft then only says it was
 *  noted, never a number it could not read. */
export async function loadRunPainScore(client: AnyClient, events: readonly RunEvent[]): Promise<number | null> {
  const saved = [...events].reverse().find((e) => e.kind === "saved" && e.details.layer === "pain_map" && typeof e.details.recordId === "string");
  if (!saved) return null;
  try {
    const { data, error } = await client.from("pain_assessments").select("pain_percent").eq("id", saved.details.recordId as string).maybeSingle();
    return !error && typeof data?.pain_percent === "number" ? data.pain_percent / 10 : null;
  } catch {
    return null;
  }
}

// --- The pre-exercise check, re-derived ---------------------------------------------

/**
 * The heart and lung pre-exercise check for this run, worked out on the
 * server from the resting vitals SAVED IN THIS RUN and the patient's own
 * oxygen limit (the intake; the default for the condition when none) --
 * never from what the cockpit says. Null when no step here needs it.
 */
export async function runPreExerciseCheck(
  admin: AdminClient,
  run: AssessmentRun,
  protocol: SessionProtocol,
  state: RunState,
  events: readonly RunEvent[]
): Promise<{ ok: true; check: PreExerciseCheck } | { ok: false }> {
  const measurements = await loadRunMeasurements(admin, events);
  if (measurements.status !== "ok") return { ok: false };
  const { data, error } = await admin.from("patient_condition_profiles").select("data").eq("patient_id", run.patientId).maybeSingle();
  if (error) return { ok: false };
  const intake = (data?.data ?? {}) as Record<string, string | undefined>;
  const vitals = preExerciseVitalsFromRun(
    protocol,
    state,
    measurements.measurements.map((m) => ({ id: m.id, measureKey: m.measureKey, variant: m.variant, value: m.value, items: m.items, measuredAt: m.measuredAt }))
  );
  return { ok: true, check: preExerciseCheck(vitals, resolveOxygenStopLimit(intake)) };
}

/** The check only where a step (or the measure saved in it) needs one. */
export async function preExerciseFor(
  admin: AdminClient,
  ctx: { run: AssessmentRun; protocol: SessionProtocol; state: RunState; events: readonly RunEvent[] },
  step: ProtocolStep,
  measureKey?: string
): Promise<{ ok: true; check: PreExerciseCheck | null } | { ok: false; response: NextResponse }> {
  if (!needsPreExerciseCheck(ctx.protocol, step, measureKey)) return { ok: true, check: null };
  const computed = await runPreExerciseCheck(admin, ctx.run, ctx.protocol, ctx.state, ctx.events);
  if (!computed.ok) return { ok: false, response: couldNotCheck() };
  return { ok: true, check: computed.check };
}

// --- The gate every run route shares --------------------------------------------------

export type RunGate = {
  admin: AdminClient;
  therapistId: string;
  nowMs: number;
  run: AssessmentRun;
  events: RunEvent[];
  protocol: SessionProtocol;
  state: RunState;
};

/**
 * Signed in; the run exists; the caller is an active therapist assigned to
 * the run's patient (live or delivered care) with a session that has
 * started or been delivered on the debug bar's clock; the run is theirs,
 * in progress, and on the protocol version it started with. `patientId`,
 * when the caller names one (the measurement route), must be the run's.
 */
export async function requireOpenRun(
  request: NextRequest,
  rawRunId: unknown,
  opts: { patientId?: string } = {}
): Promise<{ ok: true; gate: RunGate } | { ok: false; response: NextResponse }> {
  if (typeof rawRunId !== "string" || !rawRunId.trim()) {
    const who = await requireSignedInUser();
    if (!who.ok) return who;
    return { ok: false, response: NextResponse.json({ error: "Missing runId", code: "bad_request" }, { status: 400 }) };
  }
  // Every guided-check step goes through this gate, so its reads run side by
  // side where they do not depend on each other: a therapist saving steps
  // during a live call waited on about seven round trips in a row. The
  // service role reads the run to learn whose it is; nothing is answered
  // from it until the caller has passed the therapist gate below.
  const [who, read] = await Promise.all([requireSignedInUser(), loadRun(createAdminClient(), rawRunId.trim())]);
  if (!who.ok) return who;
  if (read.status === "not_migrated") return { ok: false, response: databaseNotReady() };
  if (read.status === "unreadable") return { ok: false, response: couldNotCheck() };
  if (read.status === "not_found") {
    return { ok: false, response: NextResponse.json({ error: "That assessment could not be found.", code: "run_not_found" }, { status: 404 }) };
  }
  const { run, events } = read;

  // Assigned, and inside a started session: asked together. The session
  // answer is used only once the assignment gate has passed, so a caller who
  // is not this patient's therapist learns nothing from it.
  const nowMs = serverNowMs(request);
  const [gate, notStarted] = await Promise.all([
    requireAssignedTherapist(
      who.userId,
      run.patientId,
      "You can only run an assessment for a patient you've been assigned to."
    ),
    requireStartedSession(
      createAdminClient(),
      who.userId,
      run.patientId,
      nowMs,
      "A guided check runs inside a session you've started with this patient."
    ),
  ]);
  if (!gate.ok) return gate;
  if (notStarted) return { ok: false, response: notStarted };

  const protocol = runProtocol(run);
  const open = checkRunOpen(run, { therapistId: gate.therapistId, patientId: opts.patientId, protocol });
  if (open) return { ok: false, response: refusalResponse(open) };
  return {
    ok: true,
    gate: {
      admin: gate.admin,
      therapistId: gate.therapistId,
      nowMs,
      run,
      events,
      protocol: protocol!,
      state: runStateFromEvents(events),
    },
  };
}

export type AbandonGate = {
  admin: AdminClient;
  therapistId: string;
  run: AssessmentRun;
  events: RunEvent[];
  /** The run's protocol when it is still the version the run started on;
   *  null when the steps changed (or the protocol is gone), so nothing is
   *  drafted from steps the run never had. */
  protocol: SessionProtocol | null;
  /** The current protocol of the run's key, whatever its version: enough to
   *  move the patient's screen to "All done". */
  displayProtocol: SessionProtocol | null;
};

/**
 * The gate for ABANDONING a run (the end route with outcome "abandoned"):
 * signed in, an active approved therapist, the run in progress, and the
 * caller its own physiotherapist or one assigned to the patient now
 * (checkRunAbandon). Deliberately NOT the protocol-version or started-session
 * checks requireOpenRun makes: those are what leave a run stuck -- the steps
 * changed, the assignment moved, the session is over -- and "End it and
 * start a new one" has to be something the physiotherapist can do.
 */
export async function requireRunToAbandon(
  rawRunId: unknown
): Promise<{ ok: true; gate: AbandonGate } | { ok: false; response: NextResponse }> {
  const who = await requireSignedInUser();
  if (!who.ok) return who;
  if (typeof rawRunId !== "string" || !rawRunId.trim()) {
    return { ok: false, response: NextResponse.json({ error: "Missing runId", code: "bad_request" }, { status: 400 }) };
  }
  const standing = await isProfileActiveAndApproved(who.userId);
  if (standing === null) return { ok: false, response: profileCheckUnavailable() };
  if (!standing) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
        { status: 403 }
      ),
    };
  }
  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", who.userId).maybeSingle();
  if (profileError) return { ok: false, response: profileCheckUnavailable() };
  if (profile?.role !== "therapist") return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };

  const read = await loadRun(admin, rawRunId.trim());
  if (read.status === "not_migrated") return { ok: false, response: databaseNotReady() };
  if (read.status === "unreadable") return { ok: false, response: couldNotCheck() };
  const run = read.status === "ok" ? read.run : null;

  // Assignment is asked only of somebody else's run: the owner may always
  // close their own, even after the patient moved to a colleague.
  let assignedToPatient = false;
  if (run && run.therapistId !== who.userId) {
    const assigned = await isTherapistAssignedToPatient(admin, who.userId, run.patientId);
    if (assigned === null) return { ok: false, response: profileCheckUnavailable() };
    assignedToPatient = assigned;
  }
  const refused = checkRunAbandon(run, { therapistId: who.userId, assignedToPatient });
  if (refused) return { ok: false, response: refusalResponse(refused) };
  if (!run || read.status !== "ok") return { ok: false, response: couldNotCheck() }; // unreachable: checkRunAbandon refuses no run
  const current = runProtocol(run);
  return {
    ok: true,
    gate: {
      admin,
      therapistId: who.userId,
      run,
      events: read.events,
      protocol: current && current.version === run.protocolVersion ? current : null,
      displayProtocol: current,
    },
  };
}

// --- Writes -------------------------------------------------------------------------

export async function insertRunEvent(
  admin: AdminClient,
  input: { runId: string; stepId: string; kind: RunEvent["kind"]; details: Record<string, unknown>; measurementId?: string | null; actor: string }
): Promise<{ ok: true; event: RunEvent } | { ok: false; code: "duplicate" | "run_not_in_progress" | "not_migrated" | "failed" }> {
  const { data, error } = await admin
    .from("assessment_run_events")
    .insert({
      run_id: input.runId,
      step_id: input.stepId,
      kind: input.kind,
      measurement_id: input.measurementId ?? null,
      details: input.details,
      actor: input.actor,
    })
    .select(ASSESSMENT_RUN_EVENT_SELECT)
    .single();
  if (error) {
    if (error.code === "23505") return { ok: false, code: "duplicate" };
    // The guard's own refusal: the run ended between the read and the write.
    if (error.code === "P0001") return { ok: false, code: "run_not_in_progress" };
    if (MISSING_TABLE.has(error.code ?? "")) return { ok: false, code: "not_migrated" };
    return { ok: false, code: "failed" };
  }
  const event = parseRunEventRow(data);
  return event ? { ok: true, event } : { ok: false, code: "failed" };
}

/** Write (insert or replace) the run's live display row. The clock's start
 *  is the server's real time: the patient's screen counts from it. */
export async function writeLiveDisplay(
  admin: AdminClient,
  run: AssessmentRun,
  write: LiveDisplayWrite,
  opts: { ended?: boolean } = {}
): Promise<{ ok: true; row: Record<string, unknown> } | { ok: false }> {
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("assessment_live_display")
    .upsert(
      {
        run_id: run.id,
        patient_id: run.patientId,
        therapist_id: run.therapistId,
        protocol_key: run.protocolKey,
        current_step_id: write.currentStepId,
        phase: write.phase,
        clock_started_at: write.clock ? now : null,
        clock_seconds: write.clock?.mode === "countdown" ? write.clock.seconds : null,
        display: write.display,
        ended_at: opts.ended ? now : null,
        updated_at: now,
      },
      { onConflict: "run_id" }
    )
    .select(ASSESSMENT_LIVE_DISPLAY_SELECT)
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, row: data as Record<string, unknown> };
}

/**
 * The measurement route's half (/api/therapist/measurements/submit with
 * `runId` and `stepId`): the caller has already passed the therapist gate
 * for this patient, so this reads the run, checks it is theirs, this
 * patient's and in progress, re-derives the step from the protocol, and
 * refuses a save the step does not allow (checkRunSave) -- including, on the
 * heart and lung protocol, an exertion measure without a clear pre-exercise
 * check worked out from this run's own resting vitals.
 */
export async function checkMeasurementInRun(
  admin: AdminClient,
  input: {
    therapistId: string;
    patientId: string;
    runId: unknown;
    stepId: unknown;
    measurement: { measureKey: string; variant: string | null; conditions: MeasurementConditions };
  }
): Promise<{ ok: true; run: AssessmentRun; step: ProtocolStep } | { ok: false; response: NextResponse }> {
  if (typeof input.runId !== "string" || !input.runId.trim() || typeof input.stepId !== "string" || !input.stepId.trim()) {
    return {
      ok: false,
      response: NextResponse.json({ error: "A reading in an assessment names both runId and stepId.", code: "bad_request" }, { status: 400 }),
    };
  }
  const read = await loadRun(admin, input.runId.trim());
  if (read.status === "not_migrated") return { ok: false, response: databaseNotReady() };
  if (read.status === "unreadable") return { ok: false, response: couldNotCheck() };
  if (read.status === "not_found") {
    return { ok: false, response: NextResponse.json({ error: "That assessment could not be found.", code: "run_not_found" }, { status: 404 }) };
  }
  const protocol = runProtocol(read.run);
  const open = checkRunOpen(read.run, { therapistId: input.therapistId, patientId: input.patientId, protocol });
  if (open) return { ok: false, response: refusalResponse(open) };
  const state = runStateFromEvents(read.events);
  const ctx = { run: read.run, protocol: protocol!, state, events: read.events };
  const step0 = protocol!.steps.find((s) => s.id === (input.stepId as string).trim());
  let preExercise: PreExerciseCheck | null = null;
  if (step0) {
    const pre = await preExerciseFor(admin, ctx, step0, input.measurement.measureKey);
    if (!pre.ok) return pre;
    preExercise = pre.check;
  }
  const checked = checkRunSave({
    protocol: protocol!,
    stepId: (input.stepId as string).trim(),
    state,
    measurement: input.measurement,
    preExercise,
  });
  if (!checked.ok) return { ok: false, response: refusalResponse(checked.refusal) };
  return { ok: true, run: read.run, step: checked.step };
}

// --- "Before you start" (B5) ------------------------------------------------------------------

export type BriefingReads = {
  lastNote: LastNoteRead;
  intake: IntakeRead;
  contraFlags: ContraFlag[] | null;
  /** The orthopaedic intake's painful areas (the pain step starts on the worst). */
  intakeAreas: AreaPainEntry[];
};

/**
 * The reads behind "Before you start": the newest session note for this
 * patient (any treating clinician's: the clinical-access rule already lets
 * the assigned therapist read it) and the intake. Each is its own call and
 * answers "unreadable" on a failure, which the strip says as "couldn't check".
 */
export async function loadBriefingReads(admin: AdminClient, patientId: string, nowMs: number): Promise<BriefingReads> {
  const [noteRes, profileRes] = await Promise.all([
    admin
      .from("session_notes")
      .select("data, created_at")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(
        (r) => r,
        () => ({ data: null, error: { message: "failed" } })
      ),
    admin
      .from("patient_condition_profiles")
      .select("data")
      .eq("patient_id", patientId)
      .maybeSingle()
      .then(
        (r) => r,
        () => ({ data: null, error: { message: "failed" } })
      ),
  ]);
  const lastNote: LastNoteRead = noteRes.error
    ? { status: "unreadable" }
    : {
        status: "ok",
        note: noteRes.data
          ? {
              data: ((noteRes.data as { data?: unknown }).data ?? {}) as Record<string, unknown>,
              dateLabel: formatClinicDate((noteRes.data as { created_at: string }).created_at),
            }
          : null,
      };
  if (profileRes.error) return { lastNote, intake: { status: "unreadable" }, contraFlags: null, intakeAreas: [] };
  if (!profileRes.data) return { lastNote, intake: { status: "no_profile" }, contraFlags: [], intakeAreas: [] };
  const data = ((profileRes.data as { data?: unknown }).data ?? {}) as Record<string, unknown>;
  return {
    lastNote,
    intake: { status: "ok", data },
    contraFlags: [...contraFlagsFromIntake(data, nowMs)],
    intakeAreas: parseAreaPain(typeof data.area_pain === "string" ? data.area_pain : null),
  };
}

// --- Where it hurts (version 5 protocols) -------------------------------------------------------

/**
 * What the record already says about the area that hurts, so the guided
 * check opens on that area's protocol without asking: the latest Pain Map
 * exam, the intake's areas, the booking's own words. Every read is softened -
 * a failed one only means the general joint check is offered, which the
 * therapist can Change.
 */
export async function loadPatientAreaHints(
  admin: AdminClient,
  input: { patientId: string; appointmentId: string | null; intakeAreas?: readonly AreaPainEntry[] }
): Promise<PatientAreaHints> {
  const soft = async <T,>(run: () => PromiseLike<T>, fallback: T): Promise<T> => {
    try {
      return await run();
    } catch {
      return fallback;
    }
  };
  const [exam, appt, intake] = await Promise.all([
    soft(
      async () =>
        (
          await admin
            .from("pain_assessments")
            .select("region, created_at")
            .eq("patient_id", input.patientId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        ).data as { region?: string | null } | null,
      null
    ),
    input.appointmentId
      ? soft(
          async () =>
            (await admin.from("appointments").select("concern, patient_id").eq("id", input.appointmentId as string).maybeSingle()).data as {
              concern?: string | null;
              patient_id?: string;
            } | null,
          null
        )
      : Promise.resolve(null),
    soft(async () => {
      const { data } = await admin.from("patient_condition_profiles").select("data").eq("patient_id", input.patientId).maybeSingle();
      const d = ((data as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>;
      return {
        areas: input.intakeAreas ?? parseAreaPain(typeof d.area_pain === "string" ? d.area_pain : null),
        location: typeof d.pain_location === "string" ? d.pain_location : null,
        problem: typeof d.chief_complaint === "string" ? d.chief_complaint : null,
      };
    }, { areas: (input.intakeAreas ?? []) as readonly AreaPainEntry[], location: null as string | null, problem: null as string | null }),
  ]);
  return {
    examRegion: exam?.region ?? null,
    intakeAreas: intake.areas.map((a) => ({ region: a.region, pain: a.pain })),
    painLocation: intake.location,
    mainProblem: intake.problem,
    concern: appt && appt.patient_id === input.patientId ? appt.concern ?? null : null,
  };
}

// --- The session a check opened from the chart belongs to -----------------------------------------

/** How long after its start an unfinished session still claims a check. */
const OPEN_SESSION_HOURS = 12;

/**
 * This physiotherapist's own video session with this patient that is under
 * way: confirmed, started (or inside the join window) and not finished yet,
 * the latest one. The chart's "Start guided check" names no session, so a
 * check started from it in the middle of a session was filed against none -
 * no note, no summary, no Done at the end. Null when there is none, or when
 * it could not be read: the check then runs unfiled, as before.
 */
export async function loadOpenSessionId(
  admin: AdminClient,
  input: { therapistId: string; patientId: string; joinWindowMinutes: number; nowMs: number }
): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from("appointments")
      .select("id")
      .eq("patient_id", input.patientId)
      .eq("therapist_id", input.therapistId)
      .eq("status", "confirmed")
      .neq("visit_mode", "home_visit")
      .lte("slot_time", new Date(input.nowMs + Math.max(0, input.joinWindowMinutes) * 60_000).toISOString())
      .gte("slot_time", new Date(input.nowMs - OPEN_SESSION_HOURS * 3_600_000).toISOString())
      .order("slot_time", { ascending: false })
      .limit(1)
      .maybeSingle();
    return error ? null : ((data?.id as string | undefined) ?? null);
  } catch {
    return null;
  }
}

// --- "Finish this session" (B3) ----------------------------------------------------------------

export type FinishContext =
  | { status: "none" }
  | { status: "unreadable" }
  | {
      status: "ok";
      appointmentId: string;
      slotTime: string | null;
      sessionLabel: string;
      /** Already closed: the button writes the note only. */
      completed: boolean;
      note: SessionNoteRow | null;
      noteEditable: boolean;
      hoursLeft: number | null;
      summary: SummaryForDialog;
      /** "What next": the programmes the clinic lets a therapist recommend,
       *  so the guided check's wrap-up offers the same recommendation the
       *  session card's Done does. It was passed an empty list, which hid
       *  the whole section at the one moment it matters most. */
      recommend: {
        options: RecommendableRate[];
        needsApproval: boolean;
        awaitingClinic: boolean;
        categoryId: string | null;
      };
    };

/**
 * What "Finish this session" at the end of a run needs about the run's own
 * session: it must be this therapist's session with this patient (anything
 * else is "none" - the button is absent, never pointed at someone else's),
 * with its note and its patient summary. A failed read is "unreadable", and
 * the panel says it could not check rather than offering a blank note over
 * one that may exist.
 */
export async function loadFinishContext(
  admin: AdminClient,
  input: { therapistId: string; patientId: string; appointmentId: string | null; nowMs: number }
): Promise<FinishContext> {
  if (!input.appointmentId) return { status: "none" };
  try {
    const { data: appt, error } = await admin
      .from("appointments")
      .select("id, patient_id, therapist_id, slot_time, timezone, status, category_id")
      .eq("id", input.appointmentId)
      .maybeSingle();
    if (error) return { status: "unreadable" };
    if (!appt || appt.patient_id !== input.patientId || appt.therapist_id !== input.therapistId) return { status: "none" };
    if (appt.status === "cancelled") return { status: "none" };
    // The recommendation's reads are softened: a programme list that could
    // not be read hides the section (as the session card does), and never
    // costs the note.
    const soft = async <T,>(run: () => PromiseLike<T>, fallback: T): Promise<T> => {
      try {
        return await run();
      } catch {
        return fallback;
      }
    };
    const [noteRes, summaryRes, options, needsApproval, openPlan] = await Promise.all([
      admin.from("session_notes").select("id, appointment_id, patient_id, therapist_id, data, free_text, created_at, updated_at").eq("appointment_id", appt.id).maybeSingle(),
      admin.from("session_summaries").select(SESSION_SUMMARY_SELECT).eq("appointment_id", appt.id).maybeSingle(),
      soft(() => loadRecommendableRates(admin as unknown as Parameters<typeof loadRecommendableRates>[0]), [] as RecommendableRate[]),
      soft(() => readCarePlanRequiresApproval(admin as unknown as Parameters<typeof readCarePlanRequiresApproval>[0]), true),
      soft(
        async () =>
          await admin
            .from("care_plans")
            .select("id")
            .eq("patient_id", input.patientId)
            .eq("therapist_id", input.therapistId)
            .eq("status", "pending_review")
            .limit(1),
        { data: null, error: null } as { data: unknown[] | null; error: unknown }
      ),
    ]);
    if (noteRes.error) return { status: "unreadable" };
    const note = (noteRes.data ?? null) as SessionNoteRow | null;
    return {
      status: "ok",
      appointmentId: appt.id as string,
      slotTime: (appt.slot_time as string | null) ?? null,
      sessionLabel: formatSlotTime((appt.slot_time as string | null) ?? null, (appt.timezone as string | null) ?? null),
      completed: appt.status === "completed",
      note,
      noteEditable: !note || isNoteEditable(note, input.nowMs),
      hoursLeft: note ? noteEditHoursLeft(note, input.nowMs) : null,
      summary: summaryForDialog((summaryRes.data ?? null) as SessionSummaryRow | null, !!summaryRes.error, input.nowMs),
      recommend: {
        options,
        needsApproval,
        awaitingClinic: Array.isArray(openPlan.data) && openPlan.data.length > 0,
        categoryId: ((appt as { category_id?: string | null }).category_id ?? null) as string | null,
      },
    };
  } catch {
    return { status: "unreadable" };
  }
}

// --- The companion's heartbeat (E12) ----------------------------------------------------------

/** Per-process memory of the last heartbeat written per run, so a screen
 *  polling every three seconds writes about once in ten. Losing it (a new
 *  worker) only means one extra write. */
const lastSeenWrite = new Map<string, number>();
const SEEN_WRITE_EVERY_MS = 10_000;

/**
 * Records that the patient's companion screen fetched its display during a
 * live run: one upsert of `assessment_companion_seen` with the service role,
 * after the route's own checks, only for the patient's own run in progress.
 * Best effort and silent: a database without the table, or a failed write,
 * never costs the patient their screen - the cockpit then says it couldn't
 * check, never "not open".
 */
export async function recordCompanionSeen(admin: AdminClient, view: { runId: string; ended: boolean }, patientId: string, nowMs: number): Promise<void> {
  if (view.ended) return;
  const last = lastSeenWrite.get(view.runId);
  if (last !== undefined && nowMs - last < SEEN_WRITE_EVERY_MS) return;
  lastSeenWrite.set(view.runId, nowMs);
  if (lastSeenWrite.size > 5000) lastSeenWrite.clear();
  try {
    await admin
      .from("assessment_companion_seen")
      .upsert({ run_id: view.runId, patient_id: patientId, last_seen_at: new Date(nowMs).toISOString() }, { onConflict: "run_id" });
  } catch {
    // A heartbeat; the next one tries again.
  }
}

export type CompanionSeenRead = { status: "ok"; seenAt: string | null; serverNow: string } | { status: "unknown" };

/** The run's last heartbeat, read with the therapist's own client (the
 *  table's select policy is the run's therapist). Missing table: unknown. */
export async function loadCompanionSeen(client: AnyClient, runId: string): Promise<CompanionSeenRead> {
  try {
    const { data, error } = await client.from("assessment_companion_seen").select("last_seen_at").eq("run_id", runId).maybeSingle();
    if (error) return { status: "unknown" };
    return { status: "ok", seenAt: (data?.last_seen_at as string | undefined) ?? null, serverNow: new Date().toISOString() };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * The tests each protocol was last started with for this patient, newest
 * first wins: what the picker opens with next time. A failed read is an
 * empty answer, and the picker opens on the ticked-for-you tests instead -
 * a starting point, never a record.
 */
export async function loadLastChosenTests(client: AnyClient, patientId: string): Promise<Record<string, string[]>> {
  try {
    const { data, error } = await client
      .from("assessment_runs")
      .select("protocol_key, chosen_tests")
      .eq("patient_id", patientId)
      .not("chosen_tests", "is", null)
      .order("started_at", { ascending: false })
      .limit(20);
    if (error || !Array.isArray(data)) return {};
    const last: Record<string, string[]> = {};
    for (const row of data as { protocol_key?: unknown; chosen_tests?: unknown }[]) {
      if (typeof row.protocol_key !== "string" || row.protocol_key in last) continue;
      const tests = parseChosenTests(row.chosen_tests);
      if (tests) last[row.protocol_key] = tests;
    }
    return last;
  } catch {
    return {};
  }
}
