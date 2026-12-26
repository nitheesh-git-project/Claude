import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasStartedSessionWithPatient, isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { formatClinicTime } from "@/lib/formatDateTime";
import { loadEnabledLicensedMeasures, loadGoalAndMilestones, loadMeasurements, loadPatientProfileKind } from "@/lib/outcomeServer";
import { parseMeasurementRows, buildMeasureSeries } from "@/lib/outcomeSeries";
import { protocolChoicesFor, type SessionProtocol } from "@/lib/sessionProtocols";
import { checkChoices, runProtocol, type CheckChoices } from "@/lib/checkPlan";
import { readBookingHindiEnabled } from "@/lib/bookingHindiServer";
import { loadCheckSettings } from "@/lib/checkSettingsServer";
import { loadActiveRun, loadBriefingReads, loadFinishContext, loadLastChosenTests, loadOpenSessionId, loadPatientAreaHints, loadRun, loadRunMeasurements, loadRunPainScore } from "@/lib/assessmentRunServer";
import FinishedPanel from "@/components/therapist/assessment/FinishedPanel";
import { assessmentSummaryDraft } from "@/lib/assessmentSummaryDraft";
import { runStateFromEvents, type AssessmentRun, type RunEvent } from "@/lib/assessmentRun";
import { resultRows } from "@/lib/cockpit";
import { treatedLineFromRun } from "@/lib/finishFromRun";
import { homeExerciseNotePrefill } from "@/lib/exercisePlan";
import { SESSION_SUMMARY_MAX_CHARS } from "@/lib/sessionSummary";
import { loadAnsweredBefore, loadPatientReadiness, type AnsweredBefore } from "@/lib/sessionPrepServer";
import { answeredCount, prepAnswersComplete, prepQuestionStep } from "@/lib/prepQuestions";
import { cockpitBriefing } from "@/lib/cockpitBriefing";
import { resolveOxygenStopLimit } from "@/lib/cardioSafety";
import { loadActiveExercisePlan, loadPatientExerciseContext, loadTeachingEvents } from "@/lib/exercisePlanServer";
import { CONTRA_FLAGS } from "@/lib/exerciseLibrary";
import SessionCockpit from "@/components/therapist/assessment/SessionCockpit";
import StartPanel from "@/components/therapist/assessment/StartPanel";

export const metadata: Metadata = {
  title: "Guided check",
};

// The session cockpit (Health Profile redesign, phase 7b): the therapist's
// second screen next to Google Meet for the guided check. Guarded
// like the chart: reaching it needs the therapist to be assigned to this
// patient (clinical access), and anything else is a 404, never a hint that the
// patient exists. The started-session half is the start route's and the
// event routes' to judge, on the debug bar's clock; this page only says so
// when it can see the session has not begun. A read that could not be run is
// said as "we couldn't check", never as "none" or "not allowed".

// A clock read behind a function: the page reads "now" once per request. It is
// the real clock, like the chart's page: the debug bar's offset lives in the
// browser and reaches the server only on a fetch (debugClock.ts), never on a
// page navigation, so there is no simulated clock for a page to honour.
function nowTimestamp() {
  return Date.now();
}

/** The steps this patient has already answered, enough to be a minute's work. */
function answeredSteps(protocol: SessionProtocol, before: AnsweredBefore): ReadonlySet<string> {
  const step = prepQuestionStep(protocol);
  const answers = step && before[step.questions.measureKey]?.answers;
  return new Set(answers && prepAnswersComplete(step.questions, answers) ? [step.stepId] : []);
}

/**
 * The wrap-up of a run that has ended, drawn by the server (T8): the same
 * FinishedPanel the cockpit shows at the end, so a refresh - the note's own
 * save refreshes the page - never drops the physiotherapist back on the start
 * panel with the session still open. The draft and the note's blank fields
 * are rebuilt from what the run saved; lines added to "Anything to watch"
 * during the run live only in the cockpit and are not rebuilt.
 */
async function wrapUpBody(input: {
  admin: ReturnType<typeof createAdminClient>;
  therapistId: string;
  patientId: string;
  patientName: string;
  chartHref: string;
  read: { run: AssessmentRun; events: RunEvent[] };
}): Promise<ReactNode> {
  const { admin } = input;
  const run = input.read.run;
  const protocol = runProtocol(run);
  const [measured, teaching, planRead, finish, painScore] = await Promise.all([
    loadRunMeasurements(admin, input.read.events),
    loadTeachingEvents(admin, run.id),
    loadActiveExercisePlan(admin, input.patientId),
    loadFinishContext(admin, { therapistId: input.therapistId, patientId: input.patientId, appointmentId: run.appointmentId, nowMs: nowTimestamp() }),
    loadRunPainScore(admin, input.read.events),
  ]);
  const readable = measured.status === "ok" && teaching.status !== "unreadable";
  const measurements = measured.status === "ok" ? measured.measurements : [];
  const draft =
    protocol && readable
      ? assessmentSummaryDraft({
          run,
          protocol,
          events: input.read.events,
          measurements,
          profileKind: run.profileKind,
          voice: "patient",
          teaching: teaching.status === "ok" ? teaching.events : [],
          painScore,
        })
      : null;
  const rows = protocol ? resultRows(protocol, runStateFromEvents(input.read.events), measurements, painScore) : [];
  const plan = planRead.status === "ok" ? planRead.plan : null;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <FinishedPanel
        patientId={input.patientId}
        patientName={input.patientName}
        profileKind={run.profileKind}
        outcome={run.status === "completed" ? "completed" : "abandoned"}
        reason={run.endedReason ?? null}
        summaryDraft={draft}
        draftReadable={!protocol || readable}
        chartHref={input.chartHref}
        finish={finish}
        prefill={{
          treated: protocol ? treatedLineFromRun(protocol.title, rows) : null,
          homeExercise: plan && plan.items.length > 0 ? homeExerciseNotePrefill(plan) : null,
          watch: null,
          whatWeDid: draft ? draft.slice(0, SESSION_SUMMARY_MAX_CHARS) : null,
        }}
      />
    </div>
  );
}

function Notice({ title, children, back }: { title: string; children: ReactNode; back: string }) {
  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" data-testid="cockpit-notice-page">
      <h1 className="font-display text-xl font-extrabold text-slate-900">{title}</h1>
      <div className="space-y-2 text-base text-slate-800">{children}</div>
      <Link
        href={back}
        className="inline-flex min-h-[48px] items-center rounded-xl border border-slate-300 px-5 text-base font-semibold text-slate-900 hover:border-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
      >
        Back to Health Profile
      </Link>
    </div>
  );
}

export default async function AssessmentCockpitPage({
  params,
  searchParams,
}: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { patientId } = await params;
  const query = await searchParams;
  const appointmentParam = typeof query.appointment === "string" && query.appointment ? query.appointment : null;
  // The run that just ended, so the wrap-up survives a refresh (the cockpit
  // puts it in the address when the run ends).
  const wrapupParam = typeof query.wrapup === "string" && query.wrapup ? query.wrapup : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();
  const chartHref = `/therapist/dashboard/health-profile/${patientId}`;
  const [assigned, { data: patient, error: patientError }, { data: settingsRow }] = await Promise.all([
    isTherapistAssignedToPatient(admin, user.id, patientId),
    admin.from("profiles").select("id, full_name").eq("id", patientId).eq("role", "patient").maybeSingle(),
    supabase.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),
  ]);
  // A read that failed is not a patient who does not exist: only a clean read
  // that finds nobody is a 404.
  if (assigned === null || patientError) {
    return (
      <div className="min-h-screen bg-slate-50 p-3 sm:p-6">
        <Notice title="We couldn't check" back="/therapist/dashboard">
          <p>We could not check whether this patient is yours just now, so nothing is shown. Please try again in a moment.</p>
        </Notice>
      </div>
    );
  }
  if (!patient || !assigned) notFound();
  const patientName = (patient.full_name as string | null) ?? "Patient";

  const [kind, active, wrapRead] = await Promise.all([
    loadPatientProfileKind(admin, patientId),
    loadActiveRun(admin, patientId),
    wrapupParam ? loadRun(admin, wrapupParam) : Promise.resolve(null),
  ]);
  // A run of this therapist's for this patient that ended in the last twelve
  // hours: its wrap-up is drawn instead of the start panel.
  const wrapRun =
    wrapRead?.status === "ok" &&
    wrapRead.run.status !== "in_progress" &&
    wrapRead.run.patientId === patientId &&
    wrapRead.run.therapistId === user.id &&
    !!wrapRead.run.endedAt &&
    nowTimestamp() - Date.parse(wrapRead.run.endedAt) < 12 * 60 * 60 * 1000
      ? wrapRead
      : null;

  let body: ReactNode;
  if (active.status === "not_migrated") {
    body = (
      <Notice title="Not available yet" back={chartHref}>
        <p>The guided check is not set up on this database yet. Ask the clinic to apply the latest schema.</p>
      </Notice>
    );
  } else if (active.status === "unreadable") {
    body = (
      <Notice title="We couldn't check" back={chartHref}>
        <p>We could not check whether an assessment is already open for {patientName}, so we have not started a second one. Please try again in a moment.</p>
      </Notice>
    );
  } else if (active.run && active.run.therapistId !== user.id) {
    body = (
      <Notice title="Another physiotherapist is running it" back={chartHref}>
        <p>Another physiotherapist has a guided check open for {patientName} right now. Only one can run at a time.</p>
      </Notice>
    );
  } else if (active.run) {
    const run = active.run;
    const protocol = runProtocol(run);
    const [measurementsRead, savedRead, licensed, planRead, marksRead, exerciseContext, briefingReads, goalsRead, finish, runSettings, hindi, answeredBefore, painScore] = await Promise.all([
      loadMeasurements(admin, patientId),
      loadRunMeasurements(admin, active.events),
      loadEnabledLicensedMeasures(admin),
      loadActiveExercisePlan(admin, patientId),
      loadTeachingEvents(admin, run.id),
      loadPatientExerciseContext(admin, patientId, nowTimestamp()),
      loadBriefingReads(admin, patientId, nowTimestamp()),
      loadGoalAndMilestones(admin, patientId),
      loadFinishContext(admin, { therapistId: user.id, patientId, appointmentId: run.appointmentId ?? appointmentParam, nowMs: nowTimestamp() }),
      loadCheckSettings(admin),
      readBookingHindiEnabled(admin),
      loadAnsweredBefore(admin, { patientId, appointmentId: run.appointmentId ?? appointmentParam, nowMs: nowTimestamp() }),
      loadRunPainScore(admin, active.events),
    ]);
    // The clinic's switches for the plan builder. Unreadable falls back to
    // the strict rule and nothing hidden; the publish route checks again.
    const clinic = runSettings.status === "ok" ? runSettings.settings : null;
    const clinicSwitches = { sternalRule: clinic?.sternalRule ?? ("strict" as const), exercisesOff: clinic ? [...clinic.exercisesOff].sort() : [] };
    // The Home exercises step: a read that could not be run is said as such,
    // never as "no plan yet".
    const exercises: ComponentProps<typeof SessionCockpit>["exercises"] =
      planRead.status === "not_migrated" || marksRead.status === "not_migrated"
        ? { loadStatus: "not_migrated", plan: null, marks: [], contraFlags: [], ...clinicSwitches }
        : planRead.status !== "ok" || marksRead.status !== "ok" || exerciseContext.status !== "ok"
          ? { loadStatus: "unreadable", plan: null, marks: [], contraFlags: [], ...clinicSwitches }
          : {
              ...clinicSwitches,
              loadStatus: "ok",
              plan: planRead.plan
                ? { id: planRead.plan.id, version: planRead.plan.version, items: planRead.plan.items.map((i) => ({ exerciseKey: i.exerciseKey, dose: i.dose })) }
                : null,
              marks: marksRead.events,
              contraFlags: CONTRA_FLAGS.filter((f) => exerciseContext.contraFlags.has(f)),
            };
    // The session this run is filed against, for the header line.
    const apptId = run.appointmentId ?? appointmentParam;
    const { data: appt } = apptId
      ? await admin.from("appointments").select("id, patient_id, therapist_id, slot_time, concern").eq("id", apptId).maybeSingle()
      : { data: null };
    const own = appt && appt.patient_id === patientId && appt.therapist_id === user.id ? appt : null;
    const headline = [
      (own?.concern as string | null) ?? (protocol ? protocol.title : "Guided check"),
      "Video",
      own?.slot_time ? formatClinicTime(own.slot_time as string) : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const points = measurementsRead.status === "ok" ? parseMeasurementRows(measurementsRead.rows as unknown as unknown[]) : [];
    // "Last time" beside a reading: what was on the record before today's run.
    const before = points.filter((p) => Date.parse(p.createdAt) < Date.parse(run.startedAt));
    body = (
      <SessionCockpit
        patient={{ id: patientId, name: patientName }}
        headline={headline}
        run={run}
        events={active.events}
        measurements={savedRead.status === "ok" ? savedRead.measurements : []}
        series={buildMeasureSeries(before, { profileKind: run.profileKind })}
        profileKind={run.profileKind}
        enabledLicensed={licensed.status === "ok" ? licensed.keys : []}
        licenceUnreadable={licensed.status !== "ok"}
        chartHref={chartHref}
        exercises={exercises}
        hindiOffered={hindi === true}
        painScore={painScore}
        answeredBefore={answeredBefore}
        briefing={cockpitBriefing({ ...briefingReads, profileKind: run.profileKind })}
        intakeAreas={briefingReads.intakeAreas}
        finish={finish}
        oxygenLimit={
          briefingReads.intake.status === "ok" ? resolveOxygenStopLimit(briefingReads.intake.data as Record<string, string | undefined>) : null
        }
        milestones={goalsRead.status === "ok" ? { status: "ok", items: goalsRead.milestones } : { status: "unreadable" }}
      />
    );
    if (savedRead.status !== "ok" || measurementsRead.status !== "ok") {
      body = (
        <div className="space-y-3">
          <p role="status" data-testid="cockpit-read-warning" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
            {savedRead.status !== "ok"
              ? "We couldn't load the readings already saved in this assessment, so today's results may look shorter than they are. Reload to try again."
              : "We couldn't load the earlier readings, so \"last time\" is not shown beside new ones. Reload to try again."}
          </p>
          {body}
        </div>
      );
    }
  } else if (wrapRun) {
    body = await wrapUpBody({ admin, therapistId: user.id, patientId, patientName, chartHref, read: wrapRun });
  } else if (kind.status === "unreadable") {
    body = (
      <Notice title="We couldn't check" back={chartHref}>
        <p>We could not check {patientName}{"'"}s condition type just now, so no assessment was offered. Please try again in a moment.</p>
      </Notice>
    );
  } else if (kind.status === "no_profile") {
    body = (
      <Notice title="Record the condition type first" back={chartHref}>
        <p>{patientName}{"'"}s condition type has not been recorded yet, so there is no assessment to run. Record it on their Health Profile first.</p>
      </Notice>
    );
  } else {
    const adminSettings = parseAdminSettings(settingsRow);
    // Opened from the chart, which names no session: the one under way.
    const appointmentId =
      appointmentParam ??
      (await loadOpenSessionId(admin, { therapistId: user.id, patientId, joinWindowMinutes: adminSettings.joinWindowMinutes, nowMs: nowTimestamp() }));
    const [started, briefingReads, readiness, areaHints, exerciseContext, checkSettings, lastChosen, answeredBefore] = await Promise.all([
      hasStartedSessionWithPatient(admin, user.id, patientId, adminSettings.joinWindowMinutes, nowTimestamp()),
      loadBriefingReads(admin, patientId, nowTimestamp()),
      loadPatientReadiness(admin, { therapistId: user.id, patientId, appointmentId, nowMs: nowTimestamp() }),
      kind.profileKind === "ortho" ? loadPatientAreaHints(admin, { patientId, appointmentId }) : Promise.resolve({}),
      loadPatientExerciseContext(admin, patientId, nowTimestamp()),
      loadCheckSettings(admin),
      loadLastChosenTests(admin, patientId),
      loadAnsweredBefore(admin, { patientId, appointmentId, nowMs: nowTimestamp() }),
    ]);
    const answeredTotal = Object.values(answeredBefore).reduce((n, a) => n + answeredCount(a.answers), 0);
    const protocols = protocolChoicesFor(kind.profileKind, areaHints);
    // Today's tests ("Choosing today's tests"): only offered when the
    // intake's safety flags and the clinic's switches were both read - a
    // list ticked without them could tick a test the intake rules out.
    // Otherwise the check runs its usual tests, and the panel says so.
    const choices: Record<string, CheckChoices> | null =
      exerciseContext.status === "ok" && checkSettings.status === "ok"
        ? Object.fromEntries(
            protocols.map((p) => [
              p.key,
              checkChoices(p, {
                off: checkSettings.settings.testsOff,
                flags: exerciseContext.contraFlags,
                intake: exerciseContext.intake,
                lastChosen: lastChosen[p.key] ?? null,
                answered: answeredSteps(p, answeredBefore),
              }),
            ])
          )
        : null;
    const sessionNote =
      started === null
        ? "We couldn't check whether your session has started. You can still try to start; the check is made again when you do."
        : started
          ? null
          : "Your session with this patient has not started yet. The assessment opens once it begins.";
    body = (
      <StartPanel
        patientId={patientId}
        patientName={patientName}
        appointmentId={appointmentId}
        // The patient's own area first: the check opens on it without asking.
        protocols={protocols.map((p) => ({ key: p.key, title: p.title }))}
        testChoices={choices}
        sessionNote={sessionNote}
        chartHref={chartHref}
        briefing={cockpitBriefing({ ...briefingReads, profileKind: kind.profileKind })}
        readiness={readiness}
        answeredQuestions={answeredTotal > 0 ? `${patientName.split(" ")[0] || "The patient"} has answered the everyday questions (${answeredTotal}). They open filled in.` : null}
      />
    );
  }

  return (
    // The site layout already draws the page's one <main>.
    <div className="dash-readable min-h-screen bg-slate-50 p-3 pb-6 sm:p-6">
      <div className="mx-auto w-full max-w-[1400px]">{body}</div>
    </div>
  );
}
