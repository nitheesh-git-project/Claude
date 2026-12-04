import { examSideRefusal } from "@/lib/examSideServer";
import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { loadConditionProfileCore } from "@/lib/conditionProfileServer";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { hasStartedSessionWithPatient, isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import {
  isPainMapRegion,
  regionRequiresSide,
  getDefaultQuestionsForRegion,
  mergeQuestionOverrides,
  type PainMapSide,
} from "@/lib/painMap";
import { guardCommunication } from "@/lib/communicationFlags";
import { serverError } from "@/lib/apiError";
import { serverNowMs } from "@/lib/debugClock";
import { careRecipientForClinicalWrite } from "@/lib/careRecipientServer";

type AnswerInput = { key: string; value: string };

// Therapist posts one region's clinical exam findings. Unlike the general
// intake, this does NOT queue for admin review - it's the therapist's own
// clinical judgement, live immediately (see schema.sql's section comment).
//
// Gated on being *assigned* to the patient rather than on an approved
// condition_access_grant, matching session-notes: both record work this
// therapist personally did, as opposed to editing the patient's own account
// of their history, which still needs admin approval. Mirrors the RLS policy
// pain_assessments_insert_assigned_therapist as defence in depth.
//
// Rows are append-only: a re-assessment is a new row, never an edit, so the
// Pain Map can show a trend against the previous visit - and a mistaken
// entry is corrected by recording a truer one, not by erasing it.
export async function POST(request: NextRequest) {
  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    patientId?: string;
    region?: string;
    side?: string;
    sideConfirmed?: boolean;
    answers?: AnswerInput[];
    painPercent?: number;
    appointmentId?: unknown;
  }>(request);
  if (parseError) return parseError;
  const { patientId, region, side, answers, painPercent } = body;

  if (!patientId || !region) {
    return NextResponse.json({ error: "Missing patientId or region" }, { status: 400 });
  }
  if (!isPainMapRegion(region)) {
    return NextResponse.json({ error: "Unknown region" }, { status: 400 });
  }
  const needsSide = regionRequiresSide(region);
  const resolvedSide: PainMapSide = needsSide ? (side === "left" || side === "right" ? side : "") as PainMapSide : "na";
  if (needsSide && resolvedSide !== "left" && resolvedSide !== "right") {
    return NextResponse.json({ error: "This region requires a side (left/right)." }, { status: 400 });
  }
  if (typeof painPercent !== "number" || painPercent < 0 || painPercent > 100 || !Number.isFinite(painPercent)) {
    return NextResponse.json({ error: "painPercent must be a number between 0 and 100." }, { status: 400 });
  }
  if (!Array.isArray(answers)) {
    return NextResponse.json({ error: "Missing answers" }, { status: 400 });
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json(
      { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "therapist") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const assigned = await isTherapistAssignedToPatient(admin, user.id, patientId);
  if (assigned === null) return profileCheckUnavailable();
  if (!assigned) {
    return NextResponse.json(
      { error: "You can only record findings for a patient you've been assigned to." },
      { status: 403 }
    );
  }

  // The Pain Map is an ORTHOPAEDIC instrument -- seventeen body regions
  // and a pain percentage. A patient recorded as neurological or
  // paediatric does not render it, so an exam posted against one would be
  // orphaned clinical data: written, stored, and shown nowhere. Refuse it
  // instead. Rows recorded before a re-triage stay (this table is
  // append-only) and simply stop being displayed.
  const conditionProfile = await loadConditionProfileCore(admin, patientId);
  if (conditionProfile.specialty !== "ortho") {
    return NextResponse.json(
      {
        error:
          "The Pain Map applies to orthopaedic profiles. This patient is recorded under a different condition type.",
      },
      { status: 400 }
    );
  }

  // An exam is an observation from a session this therapist ran -- so one
  // has to have started (confirmed and inside its join window) or been
  // delivered. Assigned alone let findings be recorded before any treatment,
  // or against a session that was later cancelled.
  //
  // "Started" is judged on the debug bar's simulated clock while the bar is
  // on, the same clock the session card and complete-session use: Done
  // opens the note, the note requires this exam, and a gate on the real
  // clock refused the exam the dialog had just asked for.
  const { data: settingsRow } = await admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle();
  const started = await hasStartedSessionWithPatient(
    admin,
    user.id,
    patientId,
    parseAdminSettings(settingsRow).joinWindowMinutes,
    serverNowMs(request)
  );
  if (started === null) return profileCheckUnavailable();
  if (!started) {
    return NextResponse.json(
      {
        error:
          "Findings are recorded from a session you've started with this patient. Open this once your session with them begins.",
      },
      { status: 409 }
    );
  }


  // Filed under the person the session was for, not the account holder who
  // booked it (QA-Session-Scenarios M10): a daughter's booking for her mother
  // must not put the mother's findings in the daughter's own record.
  const recipient = await careRecipientForClinicalWrite(admin, {
    therapistId: user.id,
    patientId,
    appointmentId: typeof body.appointmentId === "string" ? body.appointmentId : null,
    joinWindowMinutes: parseAdminSettings(settingsRow).joinWindowMinutes,
    nowMs: serverNowMs(request),
  });
  if (!recipient.ok) return NextResponse.json({ error: recipient.error }, { status: recipient.status });

  // Build the region's current question set (code defaults + any admin
  // overrides) and snapshot the exact wording shown at submit time into
  // each answer row - see pain_assessments.answers' column comment in
  // schema.sql for why this must never be re-derived from the live
  // template later.
  const { data: overrideRows } = await admin
    .from("pain_map_question_templates")
    .select("question_key, question_text")
    .eq("region", region);
  const questions = mergeQuestionOverrides(getDefaultQuestionsForRegion(region), overrideRows ?? []);
  const questionByKey = new Map(questions.map((q) => [q.key, q]));

  const answerMap = new Map(answers.map((a) => [a.key, a.value]));
  const snapshot = questions.map((q) => ({
    question_key: q.key,
    question_text: q.text,
    input_type: q.inputType,
    answer: answerMap.get(q.key) ?? "",
  }));
  const unknownKeys = answers.filter((a) => !questionByKey.has(a.key));
  if (unknownKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  // Exam answers reach the patient through the health-profile export PDF
  // even though the dashboard does not render them -- an inconsistency that
  // makes this a real cross-role channel, so it is scanned at write time.
  // Cleaning the record is better than filtering it at every reader: there
  // is one writer and there are already two readers.
  const leak = await guardCommunication(
    admin,
    snapshot
      .filter((a) => a.answer.trim().length > 0)
      .map((a) => ({ surface: "pain_assessment_answer" as const, text: a.answer })),
    { authorId: user.id, authorRole: "therapist", patientId }
  );
  if (leak.blockedMessage) {
    return NextResponse.json({ error: leak.blockedMessage }, { status: 400 });
  }

  // Not on a side the patient did not report, unless the therapist confirmed
  // it (examSide.ts) -- this reading feeds the patient's summary.
  const sideRefusal = await examSideRefusal(admin, {
    patientId,
    region,
    side: resolvedSide,
    confirmed: body.sideConfirmed === true,
  });
  if (sideRefusal) return NextResponse.json(sideRefusal, { status: 409 });

  const { error: insertError } = await admin.from("pain_assessments").insert({
    patient_id: patientId,
    region,
    side: resolvedSide,
    submitted_by: user.id,
    submitted_by_role: "therapist",
    care_recipient_id: recipient.careRecipientId,
    answers: snapshot,
    pain_percent: Math.round(painPercent),
  });
  if (insertError) {
    return serverError("therapist/pain-assessments/submit", insertError);
  }

  await recordUserActivity(admin, {
    action: "pain_assessment.recorded",
    actor: { id: user.id, role: "therapist" },
    patientId,
    therapistId: user.id,
    details: { region },
  });

  return NextResponse.json({ success: true });
}
