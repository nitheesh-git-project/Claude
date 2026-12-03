import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import {
  authorCarePlanVersion,
  readCarePlanRequiresApproval,
} from "@/lib/carePlanAuthoring";
import { tryFastTrackCarePlan } from "@/lib/carePlanFastTrackServer";

// A therapist recommending treatment after a session they ran.
//
// This route is the therapist's door onto authorCarePlanVersion(); the
// admin's author-on-behalf route is the other. What lives here is who is
// allowed through it -- an approved, active therapist assigned to this
// patient -- and nothing else, because the rules about what may be
// recommended must not differ by door.
//
// **It writes into the clinic's review queue, not straight to the patient.**
// This route used to publish on save, on the same reasoning as
// /api/therapist/condition-profile/onboard -- a queue in front of a
// clinician's own judgement means the patient hears nothing for hours after
// a session that has just ended. That reasoning held while a recommendation
// was one clinical record among several. It stopped holding once a care plan
// became the only route by which a patient buys a programme: what is being
// written is now a bill, and the clinic that carries it sees one before the
// patient is asked to pay it.
//
// `care_plan_requires_approval` is the switch, read here and failing closed.
// With it off the behaviour is exactly what it was.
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
    appointmentId?: string;
    sessionNoteId?: string;
    categoryId?: string;
    sessionCount?: number;
    handsOnRequired?: boolean;
    frequencyPerWeek?: number | null;
    clinicalRationale?: string;
    instructions?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["patientId", "appointmentId", "sessionNoteId", "categoryId", "clinicalRationale", "instructions"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.patientId === "string" && body.patientId.trim() && !isUuid(body.patientId.trim())) {
    return NextResponse.json({ error: "That patientId isn't a valid id." }, { status: 400 });
  }
  if (typeof body.appointmentId === "string" && body.appointmentId.trim() && !isUuid(body.appointmentId.trim())) {
    return NextResponse.json({ error: "That appointmentId isn't a valid id." }, { status: 400 });
  }
  if (typeof body.sessionNoteId === "string" && body.sessionNoteId.trim() && !isUuid(body.sessionNoteId.trim())) {
    return NextResponse.json({ error: "That sessionNoteId isn't a valid id." }, { status: 400 });
  }
  if (typeof body.categoryId === "string" && body.categoryId.trim() && !isUuid(body.categoryId.trim())) {
    return NextResponse.json({ error: "That categoryId isn't a valid id." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role, active, approved")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "therapist") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (profile.active === false || profile.approved === false) {
    return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  }

  const patientId = body.patientId?.trim();
  const appointmentId = body.appointmentId?.trim();
  const categoryId = body.categoryId?.trim();
  const sessionCount = body.sessionCount;

  if (!patientId || !appointmentId || !categoryId) {
    return NextResponse.json(
      { error: "Choose the condition this recommendation is for." },
      { status: 400 }
    );
  }
  // The count is checked by authorCarePlanVersion with every other rule;
  // only "nothing sent" is answered here.
  if (typeof sessionCount !== "number") {
    return NextResponse.json({ error: "Say how many sessions to recommend." }, { status: 400 });
  }

  if (!(await isTherapistAssignedToPatient(admin, user.id, patientId))) {
    return NextResponse.json({ error: "That isn't your patient." }, { status: 403 });
  }

  // The rules themselves live in one place, shared with the admin's
  // author-on-behalf route, so the second door cannot grow weaker rules than
  // this one.
  const requiresApproval = await readCarePlanRequiresApproval(admin);
  const result = await authorCarePlanVersion(admin, {
    patientId,
    appointmentId,
    categoryId,
    sessionCount,
    handsOnRequired: body.handsOnRequired === true,
    frequencyPerWeek:
      typeof body.frequencyPerWeek === "number" ? body.frequencyPerWeek : null,
    clinicalRationale: body.clinicalRationale ?? "",
    instructions: body.instructions ?? "",
    authoredBy: user.id,
    actorRole: "therapist",
    landsApproved: !requiresApproval,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // With review on, a recommendation nothing about which needs a person --
  // the programme unchanged, no sessions left unused -- can publish now when
  // the owner has switched fast-tracking on (carePlanFastTrack.ts). Any doubt
  // leaves it in the queue, where it already is.
  const fastTrack = requiresApproval
    ? await tryFastTrackCarePlan(admin, {
        carePlanId: result.carePlanId,
        versionId: result.versionId,
        patientId,
      })
    : null;

  await recordUserActivity(admin, {
    action: "care_plan.recommended",
    actor: { id: user.id, role: "therapist" },
    carePlanId: result.carePlanId,
    appointmentId: appointmentId ?? null,
    patientId,
    therapistId: user.id,
    categoryId: categoryId ?? null,
    note: `${sessionCount} sessions`,
    details: { versionNo: result.versionNo, sessionCount, fastTracked: fastTrack?.publish === true },
    dedupeKey: `care_plan_version:${result.versionId}`,
  });

  return NextResponse.json({
    success: true,
    carePlanId: result.carePlanId,
    versionId: result.versionId,
    versionNo: result.versionNo,
    // Whether the patient can already see it, so the therapist's screen can
    // say "sent to the patient" rather than "waiting for the clinic".
    published: !requiresApproval || fastTrack?.publish === true,
  });
}
