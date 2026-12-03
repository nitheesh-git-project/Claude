import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import {
  intakeVersionForSpecialty,
  mergeSpecialtyAnswers,
  questionKeysForSpecialty,
  questionsForSpecialty,
  validateIntakeAnswers,
} from "@/lib/conditionIntake";
import { parseConditionSpecialty } from "@/lib/conditionSpecialty";
import { conditionProfileUnavailable, loadConditionProfileCore } from "@/lib/conditionProfileServer";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";

// Approve or decline a Patient Care Intake submission - a patient editing
// their own record, or a therapist editing it on their behalf with an
// approved access grant. (The therapist's *first* fill does not come
// through here: it writes live via /api/therapist/condition-profile/onboard
// and records itself as an already-approved row in this same table.)
//
// Approving MERGES proposed_data onto the live profile rather than
// replacing it. `data` is one flat blob shared by all three specialty
// question sets, so a replace would delete a re-triaged patient's earlier
// record the moment a submission for their current specialty was
// approved. See mergeSpecialtyAnswers in conditionIntake.ts.
//
// Declining requires a note and keeps proposed_data intact so the
// submitter can amend and resubmit instead of retyping everything.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    requestId?: string;
    action?: string;
    adminNotes?: string;
  }>(request);
  if (parseError) return parseError;
  const { requestId, action, adminNotes } = body;
  if (!requestId || (action !== "approve" && action !== "decline")) {
    return NextResponse.json({ error: "Missing requestId or invalid action" }, { status: 400 });
  }
  if (action === "decline" && !adminNotes?.trim()) {
    return NextResponse.json({ error: "A reason is required to decline." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: changeRequest } = await admin
    .from("condition_change_requests")
    .select("id, patient_id, submitted_by, submitted_by_role, proposed_data, status")
    .eq("id", requestId)
    .single();
  if (!changeRequest) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }
  if (changeRequest.status !== "pending") {
    return NextResponse.json({ error: "This request has already been reviewed" }, { status: 400 });
  }

  // proposed_specialty is a newer column, so it is read on its own and
  // merged in -- an unknown-column error here must not take the whole
  // review action down with it. A row written before the column existed
  // reads as ortho, which is what it was.
  const { data: proposedSpecialtyRow } = await admin
    .from("condition_change_requests")
    .select("proposed_specialty")
    .eq("id", requestId)
    .maybeSingle();

  const profile = await loadConditionProfileCore(admin, changeRequest.patient_id);
  // Before the review is claimed: merging answers onto a record that could not
  // be read would write the proposal over whatever was really there.
  if (profile.unreadable) return conditionProfileUnavailable();
  // The submission was written against whichever set was current when it
  // was made; the profile's own specialty is the fallback for rows that
  // predate the column.
  const targetSpecialty = parseConditionSpecialty(
    proposedSpecialtyRow?.proposed_specialty ?? profile.specialty
  );
  const targetKeys = questionKeysForSpecialty(targetSpecialty);

  if (action === "approve") {
    const proposedData = changeRequest.proposed_data as Record<string, unknown>;
    const allowedKeys = new Set(targetKeys);
    const invalidKeys = Object.keys(proposedData).filter((k) => !allowedKeys.has(k));
    if (invalidKeys.length > 0) {
      return NextResponse.json(
        { error: "This request contains fields that can't be applied." },
        { status: 400 }
      );
    }
    // The routes validate values before queueing, but a row can also reach
    // this table straight through PostgREST (the insert policy lets a patient
    // or a granted therapist), skipping them. Approving merges these answers
    // into the live record, so they are held to the same rule here: text,
    // within the limit. The admin declines it instead.
    if (validateIntakeAnswers(questionsForSpecialty(targetSpecialty), proposedData) !== null) {
      return NextResponse.json(
        { error: "This request contains answers that can't be applied. Decline it and ask for a fresh submission." },
        { status: 400 }
      );
    }
    // A therapist re-triaged the patient while this was sitting in the
    // queue, so these answers belong to a set the profile no longer has.
    // Refuse rather than write a record nothing will render.
    if (targetSpecialty !== profile.specialty && profile.specialtyChosen) {
      return NextResponse.json(
        {
          error:
            "The patient's condition type changed after this was submitted, so these answers no longer apply. Decline it and ask for a fresh submission.",
        },
        { status: 409 }
      );
    }
  }

  // Atomic guard: the initial read above is only for validation and early
  // messaging -- two admins acting on the same row near-simultaneously
  // could both pass it. This conditional update is the real race guard --
  // only the caller whose write actually flips a still-"pending" row wins,
  // so the side effects below only ever run once per request.
  const { data: reviewedRow, error: reviewError } = await admin
    .from("condition_change_requests")
    .update({
      status: action === "approve" ? "approved" : "declined",
      admin_notes: adminNotes?.trim() || null,
      reviewed_by: adminUser.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", requestId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (reviewError) {
    return serverError("admin/condition-requests/decide", reviewError);
  }
  if (!reviewedRow) {
    return NextResponse.json({ error: "This request has already been reviewed" }, { status: 409 });
  }

  if (action === "approve") {
    const proposedData = changeRequest.proposed_data as Record<string, string>;
    const { error: profileError } = await admin
      .from("patient_condition_profiles")
      .upsert(
        {
          patient_id: changeRequest.patient_id,
          data: mergeSpecialtyAnswers(profile.data, proposedData, targetKeys),
          specialty: targetSpecialty,
          schema_version: intakeVersionForSpecialty(targetSpecialty),
          status: "active",
          last_submitted_by: changeRequest.submitted_by,
          last_submitted_role: changeRequest.submitted_by_role,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "patient_id" }
      );
    if (profileError) {
      // Put the request back to pending.
      //
      // The review was claimed first (which is right -- it is what stops two
      // admins both running the side effects), but that left a failure here
      // in the worst possible state: the request reads *approved*, the
      // patient's record was never updated, and the compare-and-swap above
      // means nobody can ever approve it again. The submission would sit
      // looking dealt with, for ever, with the patient's answers not applied.
      //
      // Same posture as the care-plan review and the risk-signal review: when
      // the thing that makes a decision real cannot be written, the decision
      // is un-made rather than left standing.
      await admin
        .from("condition_change_requests")
        .update({ status: "pending", reviewed_by: null, reviewed_at: null, admin_notes: null })
        .eq("id", requestId)
        // Only while it is still the approval this request wrote.
        .eq("status", "approved");

      return serverError("admin/condition-requests/decide", profileError, {
        message:
          "The patient's record could not be updated, so nothing has been changed. Please try again.",
      });
    }
  } else {
    // Declining leaves the profile's own status where it was before this
    // submission (active if there was already approved data, not_started
    // otherwise) rather than stuck on pending_review forever.
    const fallbackStatus = profile.specialtyChosen ? "active" : "not_started";
    const { error: statusError } = await admin
      .from("patient_condition_profiles")
      .update({ status: fallbackStatus })
      .eq("patient_id", changeRequest.patient_id);
    if (statusError) {
      // The same reasoning as the approve branch. Left standing, the request
      // reads declined while the profile stays on `pending_review` -- so the
      // patient is locked out of their own record by a submission that has
      // already been turned down, and the compare-and-swap means it cannot
      // be declined again to clear it.
      await admin
        .from("condition_change_requests")
        .update({ status: "pending", reviewed_by: null, reviewed_at: null, admin_notes: null })
        .eq("id", requestId)
        .eq("status", "declined");

      return serverError("admin/condition-requests/decide", statusError, {
        message:
          "That could not be recorded, so nothing has been changed. Please try again.",
      });
    }
  }

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "condition_change.decide",
    targetId: requestId,
    details: { action },
  });

  return NextResponse.json({ success: true });
}
