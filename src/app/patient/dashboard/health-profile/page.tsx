import TabSummary from "@/components/dashboard/TabSummary";
import { progressHeadline, trendSentence } from "@/lib/tabSummaries";
import { answersLine, hasLineToDraw, patientGraphLines, progressQuestion, statusBeforeExercises, needsAttention, improvingMeasure, progressWin } from "@/lib/patientProgress";
import OpenAnswers, { ANSWERS_ID } from "@/components/profile/OpenAnswers";
import type { Metadata } from "next";
import TutorialInfoButton from "@/components/tutorial/TutorialInfoButton";
import { formatClinicDate, formatClinicDateTime } from "@/lib/formatDateTime";
import { createClient } from "@/lib/supabase/server";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import ProgressWinFigures from "@/components/patient/ProgressWinFigures";
import ProfileDetails, { ProfileDetailsList } from "@/components/profile/ProfileDetails";
import DiaryLogButton from "@/components/profile/neuro/DiaryLogButton";
import { clinicPhoneRead } from "@/components/profile/CallClinicLine";
import { hiddenGraphMeasureKeys, type WidgetPick } from "@/lib/profileWidgets";
import { loadProfileLayout } from "@/lib/profileWidgetsServer";
import { diaryKindsFor } from "@/lib/patientDiary";
import type { ReactNode } from "react";
import ConditionIntakePanel from "@/components/profile/ConditionIntakePanel";
import SpecialtyExamPanel from "@/components/profile/SpecialtyExamPanel";
import SpecialtySnapshotStrip from "@/components/profile/SpecialtySnapshotStrip";
import PainTrendChart from "@/components/profile/PainTrendChart";
import IntakeTrendChart from "@/components/profile/IntakeTrendChart";
import HealthProfileSteps from "@/components/profile/HealthProfileSteps";
import HealthProfileActions from "@/components/profile/HealthProfileActions";
import MedicalDocumentsPanel from "@/components/profile/MedicalDocumentsPanel";
import CarePlanHistory from "@/components/therapist/CarePlanHistory";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBookingHindiEnabled } from "@/lib/bookingHindiServer";
import { loadCarePlanHistory } from "@/lib/carePlanServer";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import {
  answerAuthorship,
  intakeTrendSeries,
  painTrendSeries,
  type AuthorshipRow,
  type IntakeTrendRow,
} from "@/lib/healthProfileSummary";
import type { MedicalDocumentRow } from "@/lib/medicalDocuments";
import type { PainAssessmentRow } from "@/lib/painMap";
import type { NeuroAssessmentRow } from "@/lib/neuroExam";
import {
  countAnswered,
  countedQuestions,
  intakeNeedsAnotherLook,
  intakeVersionForSpecialty,
  mergeIntakeQuestionOverrides,
  parseAreaPain,
  patientIntakeGate,
  questionsForSpecialty,
  type ConditionProfileStatus,
} from "@/lib/conditionIntake";
import {
  parseConditionSpecialty,
  specialtyPatientLabel,
} from "@/lib/conditionSpecialty";
import OrthoProfileTop from "@/components/profile/ortho/OrthoProfileTop";
import NeuroProfileTop from "@/components/profile/neuro/NeuroProfileTop";
import PedsProfileTop from "@/components/profile/peds/PedsProfileTop";
import { loadOrthoReads } from "@/lib/orthoProfileServer";
import { shapeOrthoView } from "@/lib/orthoProfileView";
import { loadNeuroReads } from "@/lib/neuroProfileServer";
import { shapeNeuroView } from "@/lib/neuroProfileView";
import { filledInLine, type NeuroKind } from "@/lib/neuroProfile";
import GeriatricProfileTop from "@/components/profile/geriatric/GeriatricProfileTop";
import CardioProfileTop from "@/components/profile/cardio/CardioProfileTop";
import { loadGeriatricReads } from "@/lib/geriatricProfileServer";
import { loadCardioReads } from "@/lib/cardioProfileServer";
import { shapeGeriatricView } from "@/lib/geriatricProfile";
import { shapeCardioView } from "@/lib/cardioProfile";
import { loadPedsReads } from "@/lib/pedsProfileServer";
import { shapePedsView } from "@/lib/pedsProfileView";
import { pedsEquipmentChips } from "@/lib/pedsProfile";
import { profileKindFor } from "@/lib/profileKind";
import { loadActiveExercisePlan } from "@/lib/exercisePlanServer";
import { exercisePlanView, hasHomeExercises, type HomeExercisesRead } from "@/lib/exercisePlan";
import HomeExercisesCard from "@/components/patient/HomeExercisesCard";

export const metadata: Metadata = {
  title: "My progress",
};

const STATUS_BANNER_STYLE: Record<ConditionProfileStatus, string> = {
  not_started: "bg-slate-50 border-slate-200 text-slate-600",
  draft: "bg-slate-50 border-slate-200 text-slate-600",
  pending_review: "bg-amber-50 border-amber-200 text-amber-700",
  // Live, but with questions still open. Complete has its own (ANSWERS_DONE_STYLE).
  active: "bg-slate-50 border-slate-200 text-slate-700",
};
const ANSWERS_DONE_STYLE = "bg-emerald-50 border-emerald-200 text-emerald-700";

const STATUS_ICON: Record<ConditionProfileStatus, string> = {
  not_started: "fa-clipboard-question",
  draft: "fa-pen-to-square",
  pending_review: "fa-hourglass-half",
  active: "fa-list-check",
};

// What the four statuses mean *to a patient*, in their terms -- the raw
// CONDITION_STATUS_LABEL wording ("Pending admin review") is the admin's
// vocabulary and stays on the admin/therapist screens. A live record is said
// by answersLine() (patientProgress.ts), which counts before it claims.
const STATUS_HEADLINE: Record<Exclude<ConditionProfileStatus, "active">, string> = {
  not_started: "You haven't told us about your condition yet",
  draft: "You started this and haven't sent it in yet",
  pending_review: "Sent in - the clinic is checking it",
};

// Before a therapist has filled this in, none of the four statuses above
// describes the screen: the patient has not failed to do anything, so an
// amber "not started" would be a to-do marker for a job that is not
// theirs. This is a state of its own, in the patient's terms.
const AWAITING_THERAPIST_HEADLINE = "Your physiotherapist fills this in with you at your first session";

export default async function PatientHealthProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return null;
  }
  // The shared patient shell (A9): the same sidebar, load banner, guided-check
  // bar and "Suggested for you" bar as every sibling screen. The core only.
  const d = await loadPatientDashboard("health-profile");

  // Two-phase read. The specialty decides whether this page has a Pain
  // Map at all -- and for a neurological or paediatric profile it must not
  // merely hide it but never query pain_assessments in the first place, or
  // the "no dead props" rule is only cosmetic. That means knowing the
  // specialty before choosing what to fetch, which costs one extra round
  // trip on this page and the therapist's twin. `specialty` is also a new
  // column, so it is read on its own for the usual migration-tolerance
  // reason.
  const { data: specialtyRow } = await supabase
    .from("patient_condition_profiles")
    .select("specialty")
    .eq("patient_id", user.id)
    .maybeSingle();
  const specialty = parseConditionSpecialty(specialtyRow?.specialty);
  const isOrtho = specialty === "ortho";

  // Who left the autosaved draft. `draft_data` is one column shared by both
  // roles' autosave, so without this a therapist's abandoned half-edit is
  // announced back to the patient as their own unfinished work. New
  // column, so its own call.
  const { data: draftOwnerRow } = await supabase
    .from("patient_condition_profiles")
    .select("draft_saved_by_role")
    .eq("patient_id", user.id)
    .maybeSingle();
  const draftIsMine = draftOwnerRow?.draft_saved_by_role === "patient";

  const [
    { data: conditionProfile },
    { data: lastRequest },
    { data: assessments },
    { data: intakeHistory },
    { data: medicalDocuments },
    { data: settingsRow, error: settingsError },
    { data: intakeOverrideRows },
    { data: latestSession },
    orthoReads,
  ] = await Promise.all([
    supabase
      .from("patient_condition_profiles")
      .select("data, draft_data, schema_version, status, last_submitted_role")
      .eq("patient_id", user.id)
      .maybeSingle(),
    supabase
      .from("condition_change_requests")
      .select("status, admin_notes, proposed_data, created_at")
      .eq("patient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    isOrtho
      ? supabase
          .from("pain_assessments")
          .select("region, side, pain_percent, created_at, submitted_by_role")
          .eq("patient_id", user.id)
      : Promise.resolve({ data: [] as PainAssessmentRow[] }),
    // Two jobs from one read. It is the progress line for the specialties
    // with no exam layer -- every approved submission is a dated row, so
    // their headline figure can be read back out in order -- and it is how
    // the page knows who wrote each answer, so the counter can say "3
    // answered with your therapist" rather than implying four were left
    // blank. Nothing new is collected for either.
    supabase
      .from("condition_change_requests")
      .select("proposed_data, submitted_by_role, reviewed_at, created_at, status")
      .eq("patient_id", user.id)
      .eq("status", "approved")
      .order("created_at", { ascending: true }),
    supabase
      .from("patient_medical_documents")
      .select("id, title, document_type, taken_on, mime_type, size_bytes, created_at")
      .eq("patient_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),
    supabase
      .from("intake_question_templates")
      .select("question_key, question_text, required, specialty"),

    // The next session this record is expected to be filled in at, or the
    // last one it should already have been. Read so the waiting state can
    // say *when*, rather than leaving a patient looking at a locked screen
    // with no idea whether it is normal or stuck. One row, and only ever
    // rendered while the record does not exist yet.
    supabase
      .from("appointments")
      .select("slot_time, status")
      .eq("patient_id", user.id)
      .in("status", ["confirmed", "completed"])
      .not("slot_time", "is", null)
      .order("slot_time", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // The orthopaedic progress record (measurements, goal and steps, phase
    // and status history): three more reads, each its own call inside the
    // loader so one failing degrades one card. Orthopaedic only, like the
    // Pain Map above - another specialty makes none of them.
    isOrtho ? loadOrthoReads(supabase, user.id) : Promise.resolve(null),
  ]);

  const questions = mergeIntakeQuestionOverrides(
    questionsForSpecialty(specialty),
    intakeOverrideRows ?? [],
    specialty
  );
  const adminSettings = parseAdminSettings(settingsRow);
  const profile = d.profile;
  const clinicPhone = clinicPhoneRead(adminSettings, !!settingsError);

  const status = (conditionProfile?.status ?? "not_started") as ConditionProfileStatus;
  const currentData = (conditionProfile?.data ?? {}) as Record<string, string>;
  const isPending = status === "pending_review";
  const gate = patientIntakeGate({ data: currentData, status });
  // Only when the newer set asks something required that this record has
  // not answered (intakeNeedsAnotherLook): a newer version alone would send
  // every existing neurological patient to re-read a complete record.
  const isOutdatedVersion = intakeNeedsAnotherLook({
    status,
    schemaVersion: conditionProfile?.schema_version,
    currentVersion: intakeVersionForSpecialty(specialty),
    questions,
    answers: currentData,
  });
  // Resume priority: an in-progress autosaved draft beats everything else
  // (it's the most recent thing the patient was actually doing); then a
  // declined submission's answers, so the submitter edits and resubmits
  // instead of retyping (see condition_change_requests' "preserve
  // proposed_data on decline" design); otherwise the last approved data.
  const draftData = (conditionProfile?.draft_data ?? null) as Record<string, string> | null;
  const hasDraft = !!draftData && Object.values(draftData).some(Boolean);
  const formInitialData = hasDraft
    ? draftData!
    : lastRequest?.status === "declined"
      ? ((lastRequest.proposed_data ?? {}) as Record<string, string>)
      : currentData;

  const selfReportedAreas = isOrtho ? parseAreaPain(currentData.area_pain) : [];
  // The neurological examination chart: read only on a neurological
  // profile, and in its own call because neuro_assessments is a new table --
  // a failed read says so on the card instead of reading as "nothing yet".
  // A neurological page also makes the progress reads (measurements, goal and
  // steps, phase and status, the diary, the intake history, the licence
  // switch), each its own call inside the loader; another condition type
  // makes none of them. Which profile kind the record is - plain neurological
  // or the Parkinson's sub-profile - is read from the answers just fetched.
  const neuroKind: NeuroKind | null =
    specialty === "neuro" ? (profileKindFor(specialty, currentData) === "neuro_parkinsons" ? "neuro_parkinsons" : "neuro") : null;
  // The paediatric profile: its own reads (the examinations, the child's date
  // of birth, the measurements, the goal and steps, the phase and status, the
  // sessions), each its own call inside the loader, and only for a
  // paediatric record - another condition type makes none of them.
  const isPeds = specialty === "pediatrics";
  // Strength and balance care and Heart and lung rehabilitation (phase 6b):
  // their own reads, each its own call inside the loader, for those records
  // only. Neither has an examination layer.
  const isGeriatric = specialty === "geriatric";
  const isCardio = specialty === "cardiopulmonary";
  const [neuroRead, neuroReads, pedsReads, geriReads, cardioReads] = await Promise.all([
    specialty === "neuro"
      ? supabase
          .from("neuro_assessments")
          .select("id, created_at, submitted_by_role, schema_version, findings")
          .eq("patient_id", user.id)
          .order("created_at", { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [] as NeuroAssessmentRow[], error: null }),
    neuroKind ? loadNeuroReads(supabase, user.id, { kind: neuroKind }) : Promise.resolve(null),
    isPeds ? loadPedsReads(supabase, user.id) : Promise.resolve(null),
    isGeriatric ? loadGeriatricReads(supabase, user.id) : Promise.resolve(null),
    isCardio ? loadCardioReads(supabase, user.id) : Promise.resolve(null),
  ]);
  const geriView = isGeriatric && geriReads ? shapeGeriatricView(geriReads, { intake: currentData, voice: "patient" }) : null;
  const cardioView = isCardio && cardioReads ? shapeCardioView(cardioReads, { intake: currentData, voice: "patient" }) : null;
  const neuroView =
    neuroKind && neuroReads
      ? shapeNeuroView(
          { ...neuroReads, exams: (neuroRead.data ?? []) as NeuroAssessmentRow[], examsFailed: !!neuroRead.error },
          { kind: neuroKind, intake: currentData, voice: "patient", nowMs: neuroReads.nowMs }
        )
      : null;
  const pedsView =
    isPeds && pedsReads
      ? shapePedsView(pedsReads, {
          intake: currentData,
          voice: "patient",
          milestoneOptions: questions.find((q) => q.key === "peds_milestones")?.options ?? [],
        })
      : null;
  const trendPoints = painTrendSeries(assessments ?? []);
  // Out of 10, as the graph under it says it. Once the first card has said
  // "down from 7 to 3", nothing else on the open page says it again.
  const painHeadline = isOrtho ? trendSentence(trendPoints.map((p) => Math.round(p.percent) / 10), "down", "out of 10") : null;
  const orthoView =
    isOrtho && orthoReads
      ? shapeOrthoView({ ...orthoReads, assessments: assessments ?? [] }, "patient", orthoReads.nowMs, { painSaidAbove: painHeadline !== null })
      : null;
  const intakeTrend =
    isOrtho ? [] : intakeTrendSeries((intakeHistory ?? []) as IntakeTrendRow[], specialty);
  const authorship = answerAuthorship((intakeHistory ?? []) as AuthorshipRow[]);
  const milestoneCount =
    questions.find((q) => q.key === "peds_milestones")?.options?.length ?? 0;

  // Home exercises (phase 7d): read with the patient's OWN client, so RLS is
  // the gate (their one active plan and their own marks). "Could not read"
  // and "not set up" are said as such, never as "nothing yet".
  const exercisesRead = await loadActiveExercisePlan(supabase, user.id);
  const homeExercises: HomeExercisesRead =
    exercisesRead.status === "ok"
      ? { status: "ok", view: exercisesRead.plan ? exercisePlanView(exercisesRead.plan, exercisesRead.teaching, { parent: isPeds }) : null }
      : { status: exercisesRead.status };

  // Read with the admin client: a patient can select their own care_plans
  // through RLS, but not the therapist names attached to them
  // (profiles_select_own), which is the same lookup every dashboard makes
  // for a therapist's name.
  const carePlanAdmin = createAdminClient();
  const [carePlanVersions, hindiOffered] = await Promise.all([
    loadCarePlanHistory(carePlanAdmin, user.id),
    readBookingHindiEnabled(carePlanAdmin).then((on) => on === true),
  ]);
  const carePlanAuthorNames = new Map<string, string>();
  if (carePlanVersions.length > 0) {
    const { data: authors } = await carePlanAdmin
      .from("profiles")
      .select("id, full_name")
      .in("id", [...new Set(carePlanVersions.map((v) => v.authoredBy))]);
    for (const a of authors ?? []) carePlanAuthorNames.set(a.id, a.full_name);
  }

  const conditionSection = (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4">
        <h2 className="details-title font-display text-lg font-bold text-slate-800">Your condition</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          {gate.canEdit
            ? `Recorded as ${specialtyPatientLabel(specialty).toLowerCase()}. Only your physiotherapist and the clinic can read this.`
            : "Only your physiotherapist and the clinic can read this."}
        </p>
      </div>
      <ConditionIntakePanel
        specialty={specialty}
        questions={questions}
        endpoint="/api/patient/condition-profile/submit"
        draftEndpoint="/api/patient/condition-profile/save-draft"
        currentData={currentData}
        formInitialData={formInitialData}
        canEdit={gate.canEdit}
        authorship={authorship}
        draftIsMine={draftIsMine}
        locked={isPending}
        emptyStateText={
          gate.reason === "awaiting_therapist"
            ? "Nothing here for you to fill in yet."
            : undefined
        }
        lockedMessage={
          gate.reason === "awaiting_therapist"
            ? "You'll be able to correct and add to this once your physiotherapist has been through it with you."
            : "You can edit again as soon as the clinic finishes checking your last submission."
        }
      />
    </section>
  );

  // What the clinic shows this patient (profileWidgets.ts): the page decides,
  // so a hidden section's data never reaches this screen. A layer that could
  // not be read falls back to the standard layout.
  const profileKind = profileKindFor(specialty, currentData);
  const onNewLayout = !!((orthoView && isOrtho) || (pedsView && isPeds) || (neuroView && neuroKind) || (geriView && isGeriatric) || (cardioView && isCardio));
  const layout = onNewLayout ? await loadProfileLayout(carePlanAdmin, user.id, profileKind) : null;
  const shown = (keys: string[]) => (layout ? keys.filter((k) => layout.shown.has(k)) : keys);
  const has = (key: string) => (layout ? layout.shown.has(key) : true);
  const hiddenGraphKeys = layout ? hiddenGraphMeasureKeys(layout) : [];
  const patientName = profile?.full_name ?? "Patient";
  const childWord = isPeds;

  // Counted from what the physiotherapist can read (`data`), not an unsent
  // draft: this line says what they have.
  const answers =
    status === "active" && gate.canEdit
      ? answersLine({
          answered: countAnswered(questions, currentData),
          total: countedQuestions(questions, currentData).length,
          writtenBy: conditionProfile?.last_submitted_role === "therapist" ? "therapist" : conditionProfile?.last_submitted_role === "patient" ? "patient" : null,
          changedSince: isOutdatedVersion,
        })
      : null;
  const canOpenAnswers = onNewLayout && has("condition_answers") && gate.canEdit;
  const bannerStyle = gate.reason === "awaiting_therapist" ? "border-slate-200 bg-slate-50 text-slate-600" : answers?.done ? ANSWERS_DONE_STYLE : STATUS_BANNER_STYLE[status];
  const bannerIcon = gate.reason === "awaiting_therapist" ? "fa-user-doctor" : answers?.done ? "fa-circle-check" : STATUS_ICON[status];

  // Inside the status card a plain line needs no box of its own; only a
  // submission being checked and a complete record are tinted.
  const flatBanner = onNewLayout && bannerStyle.includes("bg-slate-50");

  const intakeBanner = (
        <div
          data-testid="answers-status"
          className={`flex flex-wrap items-start gap-3 sm:flex-nowrap ${flatBanner ? "text-slate-700" : `rounded-2xl border p-4 ${bannerStyle}`} print:hidden`}
        >
          <i aria-hidden className={`fa-solid ${bannerIcon} mt-0.5 text-sm`} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {gate.reason === "awaiting_therapist"
                ? AWAITING_THERAPIST_HEADLINE
                : (answers?.headline ?? (status === "active" ? "Your physiotherapist has your answers" : STATUS_HEADLINE[status]))}
            </p>
            {answers?.note && <p className="mt-1 text-xs font-normal">{answers.note}</p>}
            {gate.reason === "awaiting_therapist" && (
              <>
                <p className="mt-1 text-xs font-normal">
                  They go through a short set of questions with you and write down your answers. It
                  appears here straight away, and you can add to it from then on. In the meantime you
                  can upload any scans or reports you already have - see below.
                </p>
                {/* Which session it is waiting on. Without it this screen is
                    a locked door with no sign on it: a patient cannot tell
                    whether the wait is normal or whether they have been
                    forgotten, and the honest answer is a date. */}
                {latestSession?.slot_time && (
                  <p className="mt-1 text-xs font-normal">
                    {latestSession.status === "completed"
                      ? `Expected at your session on ${formatClinicDate(latestSession.slot_time)}. If it still isn't here in a day or two, tell us and we'll chase it.`
                      : `Your session on ${formatClinicDate(latestSession.slot_time)} is when this gets filled in.`}
                  </p>
                )}
              </>
            )}
            {isPending && lastRequest?.status === "pending" && (
              <p className="mt-1 text-xs font-normal">
                Sent {formatClinicDateTime(lastRequest.created_at)}. Until it&apos;s checked, your physiotherapist
                still sees your previous answers - you can edit again once it clears.
              </p>
            )}
            {!isPending && lastRequest?.status === "declined" && (
              <p className="mt-1 text-xs font-normal">
                Your last submission came back with a note: {lastRequest.admin_notes}. Open the questions again
                to fix it and resend.
              </p>
            )}
            {canOpenAnswers && <OpenAnswers label={answers?.done ? "See your answers" : "Open the questions"} />}
          </div>
        </div>
  );

  // One rendering of this patient's profile, drawing only `only` (the page
  // draws it in slices, in the patient's order). Never a control: a patient
  // records nothing here but their own diary.
  const view = (isOrtho && orthoView) || (isPeds && pedsView) || (neuroKind && neuroView) || (isGeriatric && geriView) || (isCardio && cardioView) || null;
  // Good news from the measured tests, for a record whose own line has
  // nothing to compare yet.
  const measured = painHeadline ? null : improvingMeasure(view, profileKind, hiddenGraphKeys);
  const profileTop = (only: WidgetPick, headerExtra?: ReactNode) => {
    const common = {
      voice: "patient" as const,
      patientId: user.id,
      patientName,
      chipLabel: specialtyPatientLabel(specialty),
      canSetStatus: null,
      record: null,
      planner: false,
      reopen: false,
      enabledLicensed: [] as string[],
      licenceUnreadable: false,
      only,
      // The page's own wrapper carries the kind's test id (below), so the
      // slices carry none and a spec scoped to it sees the whole profile.
      testId: null,
      hiddenGraphKeys,
      headerExtra,
      clinicPhone,
      quotedAbove: painHeadline ? "pain_nprs" : (measured?.measureKey ?? null),
    };
    if (orthoView && isOrtho) {
      return (
        <OrthoProfileTop
          {...common}
          conditionLine={currentData.chief_complaint?.trim() || null}
          view={orthoView}
          assessments={assessments ?? []}
          areaPain={selfReportedAreas}
        />
      );
    }
    if (pedsView && isPeds) {
      return (
        <PedsProfileTop
          {...common}
          view={pedsView}
          equipmentChips={pedsEquipmentChips(currentData.peds_equipment, pedsView.exam.latest?.findings.equipment)}
        />
      );
    }
    const diaryDoors = { canLogDiary: false, canConfirmDiary: false, canCorrectDiary: true };
    if (neuroView && neuroKind) {
      return (
        <NeuroProfileTop
          {...common}
          {...diaryDoors}
          provenance={filledInLine(conditionProfile?.last_submitted_role, "patient")}
          view={neuroView}
          neuroAssessments={(neuroRead.data ?? []) as NeuroAssessmentRow[]}
        />
      );
    }
    if (geriView && isGeriatric) {
      return <GeriatricProfileTop {...common} {...diaryDoors} provenance={filledInLine(conditionProfile?.last_submitted_role, "patient")} view={geriView} />;
    }
    if (cardioView && isCardio) {
      return <CardioProfileTop {...common} {...diaryDoors} provenance={filledInLine(conditionProfile?.last_submitted_role, "patient")} view={cardioView} />;
    }
    return null;
  };

  // The patient's order (B2): what to do (home exercises, once there are
  // any), then "Am I getting better?" with its graph in the same card, then
  // where things stand; then "Log a fall"; then everything else closed. The
  // status comes first of all when something in it should be read before
  // exercising (statusBeforeExercises).
  const statusSlice = shown(["status_header", "fall_risk", "orthostatic", "cardio_safety", "precautions"]);
  // On an orthopaedic record the four tiles are the first rows of the
  // measures list again, so the patient gets the list; the tiles stand in for
  // it when the clinic hides it. (Other kinds' tiles hold figures it lacks.)
  const tilesRepeatList = isOrtho && has("measures_table");
  const measuresSlice = shown([...(tilesRepeatList ? [] : ["key_numbers"]), "steps", "measures_table"]);
  const pictureSlice = shown([
    "body_map",
    "exam_picture",
    "parkinsons_symptoms",
    "milestone_chart",
    "steadi_tests",
    "daily_living",
    "home_safety",
    "walk_track",
    "oxygen",
    "effort",
    "vitals",
    "breathlessness",
  ]);
  const diarySlice = shown(["diary", "freezing_chart", "active_minutes"]);
  // A row with nothing behind it yet is left out rather than opened to be
  // told so. A read that failed keeps its row, which says it failed.
  const measuresEmpty =
    tilesRepeatList && !!orthoView && !orthoView.measuresFailed && !orthoView.goalsFailed && orthoView.tableRows.length === 0 && !orthoView.goal && orthoView.views.length === 0;
  const pictureEmpty = isOrtho && !!orthoView && !orthoView.measuresFailed && (assessments ?? []).length === 0 && selfReportedAreas.length === 0;
  const diaryView = (neuroKind && neuroView) || (isGeriatric && geriView) || (isCardio && cardioView) || null;
  const diaryEmpty = !!diaryView && diaryView.diary.status === "ok" && diaryView.diary.entries.length === 0;
  const pictureTitle = isOrtho
    ? "Your body map"
    : isPeds
      ? "Your child's milestones"
      : isGeriatric
        ? "Your balance and strength tests"
        : isCardio
          ? "Your heart and lung readings"
          : "Your examination";
  const diaryKinds = diaryKindsFor(profileKind);
  const showAnswers = has("condition_answers");
  const showSteps = has("who_writes_what");
  const stepsGuide = (
    <HealthProfileSteps
      specialty={specialty}
      collapsed={gate.canEdit && conditionProfile?.last_submitted_role === "patient"}
    />
  );
  const reportsCard = (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4">
        <h2 className="details-title font-display text-lg font-bold text-slate-800">Test reports and scans</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          X-rays, MRI reports, blood tests, prescriptions - anything another doctor gave you. Your
          physiotherapist can open these before your session, so you don&apos;t have to remember to carry them.
        </p>
      </div>
      <MedicalDocumentsPanel
        documents={(medicalDocuments ?? []) as MedicalDocumentRow[]}
        canManage
        emptyMessage="Nothing uploaded yet. If a doctor has given you a scan or a test result, add it here."
      />
    </section>
  );
  const shareCard = (
    <section className="px-1 pt-2 print:hidden" data-testid="share-profile-card">
      <h2 className="text-base font-bold text-slate-700">Share with another doctor</h2>
      <p className="mt-0.5 text-base text-slate-700">
        Download your record as a PDF to take to another doctor, or print this page.
      </p>
      <div className="mt-3">
        <HealthProfileActions />
      </div>
    </section>
  );

  // "Am I getting better?" answered before anything else on the screen, from
  // the same series the charts below draw -- pain going down is good; for the
  // other records, the line going up is (breathlessness, like pain, the
  // other way round).
  const trendLabel = isOrtho
    ? "Overall pain"
    : specialty === "neuro"
      ? "Independence"
      : specialty === "pediatrics"
        ? "Milestones reached"
        : specialty === "geriatric"
          ? "Daily activities without help"
          : "Breathlessness grade";
  const lineTrend = isOrtho
    ? painHeadline
    : trendSentence(
        intakeTrend.map((p) => p.value),
        specialty === "cardiopulmonary" ? "down" : "up",
        specialty === "neuro" ? "/ 10" : ""
      );

  const progressTrend = lineTrend ?? measured;
  const hasLines = !!view && has("progress_graph") && hasLineToDraw(patientGraphLines(profileKind, "graphSeries" in view ? view.graphSeries : view.series, hiddenGraphKeys));
  // The graph is drawn once a line has two readings, or when the readings
  // could not be loaded, which must be said rather than look like none.
  const showGraph = !!view && has("progress_graph") && (hasLines || view.measuresFailed);
  const better = progressTrend?.verdict === "better";
  const readingValues = lineTrend || !measured ? (isOrtho ? trendPoints.map((p) => Math.round(p.percent) / 10) : intakeTrend.map((p) => p.value)) : measured.values;
  const win = progressWin({
    values: readingValues,
    verdict: progressTrend?.verdict ?? null,
    needsAttention: needsAttention(view),
    pain: isOrtho && !!lineTrend,
    parent: isPeds,
  });
  const question = onNewLayout ? progressQuestion(profileKind) : isPeds ? "Is my child getting better?" : "Am I getting better?";
  const headline = progressHeadline(progressTrend, { parent: isPeds, otherResults: hasLines });
  // Nothing measured twice yet: one plain line under the status, not a card
  // with an empty middle.
  const progressEmpty = !progressTrend && !showGraph;
  const progressLine = (
    <p data-testid="progress-summary" className="px-1 text-base text-slate-700">
      <strong className="text-slate-900">{question}</strong> {headline}.
    </p>
  );
  const progressCard = (
    <TabSummary
      testId="progress-summary"
      eyebrow={question}
      tone={win ? "win" : "plain"}
      title={
        <>
          {better && !win && <i aria-hidden className="fa-solid fa-circle-check mr-2 text-emerald-600" />}
          {headline}
        </>
      }
      detail={
        lineTrend
          ? `${trendLabel} ${lineTrend.text}, across ${readingValues.length} readings.`
          : measured
            ? `${measured.label}: ${measured.text}, across ${measured.readings} readings.`
            : undefined
      }
    >
      {win && <ProgressWinFigures win={win} />}
      {showGraph && <div className="mt-4 border-t border-slate-200 pt-4">{profileTop(["progress_graph"])}</div>}
    </TabSummary>
  );
  const exercisesCard = gate.reason !== "awaiting_therapist" && hasHomeExercises(homeExercises) && (
    <HomeExercisesCard read={homeExercises} voice={isPeds ? "parent" : "patient"} hindiOffered={hindiOffered} />
  );
  const statusCard = statusSlice.length > 0 && profileTop(statusSlice, intakeBanner);
  const statusLeads = statusBeforeExercises(profileKind, view);

  return (
    <PatientDashboardShell
      data={d}
      title="My progress"
      subtitle={
        gate.reason === "awaiting_therapist"
          ? "Your condition and your physiotherapist's findings, once your first session has happened."
          : "Your condition, and what your physiotherapist found."
      }
      extraRealtimeTables={[
        "condition_change_requests",
        "pain_assessments",
        "neuro_assessments",
        "intake_question_templates",
        ...(isOrtho || neuroView || pedsView || geriView || cardioView ? ["outcome_measurements", "care_goals", "care_milestones", "care_status_events"] : []),
        ...(neuroView || geriView || cardioView ? ["patient_diary_entries"] : []),
        ...(pedsView ? ["peds_assessments"] : []),
      ]}
    >
      <div className={`mx-auto space-y-5 ${onNewLayout ? "max-w-6xl" : "max-w-5xl"}`}>
        {onNewLayout ? (
          <div
            className="space-y-5"
            data-testid={isOrtho ? "ortho-profile" : isPeds ? "peds-profile" : isGeriatric ? "geriatric-profile" : isCardio ? "cardio-profile" : "neuro-profile"}
            data-profile-kind={profileKind}
          >
            {statusLeads && statusCard}
            {exercisesCard}
            {!progressEmpty && progressCard}
            {!statusLeads && statusCard}
            {progressEmpty && progressLine}

            {diaryKinds.length > 0 && <DiaryLogButton profileKind={profileKind} />}

            {/* Before the first session there are no answers to open: the card
                above says who fills them in. */}
            <ProfileDetailsList title={childWord ? "More about your child's record" : "More about your record"}>
              {measuresSlice.length > 0 && !measuresEmpty && (
                <ProfileDetails title={childWord ? "Your child's measures" : "Your measures"} icon="fa-ruler" testId="details-measures">
                  {profileTop(measuresSlice)}
                </ProfileDetails>
              )}
              {pictureSlice.length > 0 && !pictureEmpty && (
                <ProfileDetails title={pictureTitle} icon="fa-person" testId="details-picture">
                  {profileTop(pictureSlice)}
                </ProfileDetails>
              )}
              {diarySlice.length > 0 && !diaryEmpty && (
                <ProfileDetails title={isCardio ? "Your active minutes" : "Your diary"} icon="fa-book-open" testId="details-diary">
                  {profileTop(diarySlice)}
                </ProfileDetails>
              )}
              {(showAnswers || showSteps) && gate.reason !== "awaiting_therapist" && (
                <ProfileDetails title="Your answers" id={ANSWERS_ID} icon="fa-clipboard-list" testId="details-answers">
                  {showSteps && stepsGuide}
                  {showAnswers && conditionSection}
                </ProfileDetails>
              )}
              {has("reports_scans") && (
                <ProfileDetails title="Reports and scans" icon="fa-file-medical" testId="details-reports">
                  {reportsCard}
                </ProfileDetails>
              )}
              {has("care_plan_history") && carePlanVersions.length > 0 && (
                <ProfileDetails title="Past recommendations" icon="fa-clock-rotate-left" testId="details-recommendations">
                  <CarePlanHistory versions={carePlanVersions} authorNames={carePlanAuthorNames} voice="patient" />
                </ProfileDetails>
              )}
            </ProfileDetailsList>
          </div>
        ) : (
          <>
            {exercisesCard}
            {!progressEmpty && progressCard}
            {intakeBanner}
            {progressEmpty && progressLine}
          <>
          {specialty !== "geriatric" && specialty !== "cardiopulmonary" && (
            <SpecialtySnapshotStrip
              specialty={specialty}
              questions={questions}
              data={currentData}
              assessments={assessments ?? []}
              showProgress={!gate.canEdit}
            />
          )}

          {/* Full while the flow is still ahead of them; one line once they
              have written to the record themselves. */}
          <HealthProfileSteps
            specialty={specialty}
            collapsed={gate.canEdit && conditionProfile?.last_submitted_role === "patient"}
          />

          {/* Strength and balance care and Heart and lung rehabilitation have
              their own layouts above (phase 6b) and no exam layer or intake
              trend card; this is only the defensive fallback, which lists
              the answers rather than an empty "Your examination" card. */}
          {specialty === "geriatric" || specialty === "cardiopulmonary" ? (
            conditionSection
          ) : (
          /* Two columns on a wide screen, one on a phone: what you said on
              the left, what the exam found on the right. The body map is
              the heavier of the two, so it gets the sticky column -- a
              patient scrolling their own answers keeps the figure in view. */
          <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr] lg:items-start">
            <div className="space-y-5">
              {conditionSection}

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-3">
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-800">
                    {isPeds ? "Your child's readings over time" : "Your readings over time"}
                    <TutorialInfoButton section="card:health-profile" label="your progress" size="sm" />
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {specialty === "ortho"
                      ? "Your overall pain after each exam, over time - every exam is its own dot."
                      : specialty === "neuro"
                        ? "How much of the day you can manage on your own, each time it has been asked."
                        : "How many milestones your child has reached, each time this was updated."}
                  </p>
                </div>
                {/* Ortho trends the Pain Map; the other two have no exam
                    layer yet, so they trend their own headline answer out of
                    the submissions already on file. Two components rather
                    than one with a flag, because the direction is opposite:
                    on a pain score down is good, on these two up is. */}
                {specialty === "ortho" ? (
                  <PainTrendChart points={trendPoints} />
                ) : (
                  <IntakeTrendChart
                    points={intakeTrend}
                    max={specialty === "neuro" ? 10 : milestoneCount}
                    unit={specialty === "neuro" ? "/ 10" : "milestones"}
                    caption={
                      specialty === "neuro"
                        ? "Each dot is a time your independence was recorded - the line going up is the goal."
                        : "Each dot is a time the milestone list was updated - the line going up is the goal."
                    }
                    emptyText={
                      specialty === "neuro"
                        ? "Nothing to chart yet - this line appears once your independence has been recorded twice, and shows whether it is going up."
                        : "Nothing to chart yet - this line appears once the milestone list has been updated twice, and shows what your child has gained."
                    }
                  />
                )}
              </section>
            </div>

            {/* Sticky only for the body map: the neurological summary can be
                taller than the screen, and a sticky block taller than the
                viewport hides its own bottom half until the column ends. */}
            <section
              className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${isOrtho ? "lg:sticky lg:top-4" : ""}`}
            >
              <div className="mb-4">
                <h2 className="font-display text-lg font-bold text-slate-800">
                  {isOrtho ? "Your body map" : "Your examination"}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isOrtho
                    ? "Filled in by your physiotherapist after examining you - tap any marked point for that area's detail."
                    : "What your physiotherapist found when they examined you."}
                </p>
              </div>
              <SpecialtyExamPanel
                specialty={specialty}
                assessments={assessments ?? []}
                areaPain={selfReportedAreas}
                neuro={
                  specialty === "neuro"
                    ? {
                        assessments: (neuroRead.data ?? []) as NeuroAssessmentRow[],
                        loadFailed: !!neuroRead.error,
                      }
                    : undefined
                }
              />
            </section>
          </div>
          )}
          </>


            {/* Full width under both columns: reports belong to the whole
                chart rather than to either side of it. */}
            {reportsCard}

            {/* The same care_plan_versions rows the therapist's chart renders --
                one authoritative record, two readers, in the patient's own
                voice. Their live recommendation and its Accept button live on
                Suggested Sessions; this is the history behind it. */}
            <CarePlanHistory versions={carePlanVersions} authorNames={carePlanAuthorNames} voice="patient" />
          </>
        )}

        {shareCard}
      </div>
    </PatientDashboardShell>
  );
}
