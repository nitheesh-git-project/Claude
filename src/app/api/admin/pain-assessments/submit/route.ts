import { examSideRefusal } from "@/lib/examSideServer";
import { careRecipientOfAppointment } from "@/lib/careRecipientServer";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { loadConditionProfileCore } from "@/lib/conditionProfileServer";
import {
  isPainMapRegion,
  regionRequiresSide,
  getDefaultQuestionsForRegion,
  mergeQuestionOverrides,
  type PainMapSide,
} from "@/lib/painMap";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";

type AnswerInput = { key: string; value: string };

// Admin posts one region's Pain Map entry directly - no access-grant
// gate (admin is the final authority, same reasoning as
// ConditionDirectEditForm for the general intake). Still append-only like
// every other pain_assessments write: this is a new row, not an edit of
// a past one, so the trend/history stays intact - see that table's
// comment in schema.sql.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) {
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

  const admin = createAdminClient();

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

  // Not on a side the patient did not report, unless the therapist confirmed
  // it (examSide.ts) -- this reading feeds the patient's summary.
  const sideRefusal = await examSideRefusal(admin, {
    patientId,
    region,
    side: resolvedSide,
    confirmed: body.sideConfirmed === true,
  });
  if (sideRefusal) return NextResponse.json(sideRefusal, { status: 409 });


  // An admin recording against a session says which (appointmentId), so the
  // finding is filed under the person it was for, as the therapist's is
  // (QA-Session-Scenarios M10). Without one it is the account holder's own.
  let careRecipientId: string | null = null;
  if (typeof body.appointmentId === "string" && body.appointmentId.trim()) {
    const of = await careRecipientOfAppointment(admin, body.appointmentId.trim());
    if (!of.ok || of.patientId !== patientId) {
      return NextResponse.json({ error: "That session doesn't belong to this patient." }, { status: 400 });
    }
    careRecipientId = of.careRecipientId;
  }

  const { error: insertError } = await admin.from("pain_assessments").insert({
    patient_id: patientId,
    region,
    side: resolvedSide,
    submitted_by: adminUser.id,
    submitted_by_role: "admin",
    care_recipient_id: careRecipientId,
    answers: snapshot,
    pain_percent: Math.round(painPercent),
  });
  if (insertError) {
    return serverError("admin/pain-assessments/submit", insertError);
  }

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "pain_assessment.create",
    targetId: patientId,
    details: { region, side },
  });

  return NextResponse.json({ success: true });
}
