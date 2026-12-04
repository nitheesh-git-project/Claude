import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import {
  findContradictoryMultiSelects,
  findMissingRequiredKeys,
  intakeVersionForSpecialty,
  isSameIntakeSubmission,
  mergeSpecialtyAnswers,
  questionKeysForSpecialty,
  validateIntakeAnswers,
} from "@/lib/conditionIntake";
import { SELF_SUBJECT, sameSubject, subjectColumns, type ProfileSubject } from "@/lib/profileSubject";
import {
  conditionAccessUnavailable,
  conditionProfileUnavailable,
  loadConditionProfileCore,
  loadProfileSubject,
  loadSubjectOptions,
  loadMergedIntakeQuestions,
  readEnabledSpecialties,
} from "@/lib/conditionProfileServer";
import {
  isConditionSpecialty,
  sanitiseTriageAnswers,
  TRIAGE_CONTRADICTION_ERROR,
  TRIAGE_QUESTIONS,
} from "@/lib/conditionSpecialty";
import { serverError } from "@/lib/apiError";

// Patient onboarding: the therapist triages the patient, picks Ortho /
// Neuro / Pediatrics, and fills that specialty's questions. This is the
// route that CREATES a patient's condition record, and the one that
// re-triages an existing one.
//
// Two things separate it from /submit, and both are deliberate:
//
// 1. It needs only `isTherapistAssignedToPatient`, not an approved
//    condition_access_grant. The grant queue cannot sit in front of the
//    first record ever existing -- that is exactly the failure the Pain
//    Map gate was changed to avoid ("a clinician could finish an
//    examination with nowhere to put it until an admin noticed a
//    request"). Deciding what kind of patient this is, and writing down
//    what they told you in the session you ran, is the therapist's own
//    clinical record. Editing that record later on the patient's behalf
//    is a different act and still goes through /submit + the grant.
// 2. It writes LIVE. No review queue: the patient is locked out of their
//    own health profile until this lands, so putting an admin approval in
//    between would leave them staring at a read-only screen after their
//    first session with nothing happening.
//
// Live does not mean unrecorded. Every onboarding writes an already-
// `approved` condition_change_requests row, the same pattern an admin's
// direct edit uses, so the change appears in the ordinary Review History
// with no new concept and no queue.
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
    // No session is 401; "not allowed" is 403 (CLAUDE.md, Routes).
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    patientId?: string;
    specialty?: unknown;
    data?: unknown;
    triageData?: unknown;
    subjectAppointmentId?: unknown;
  }>(request);
  if (parseError) return parseError;

  const { patientId, data: answers } = body;
  if (!patientId) {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
  }
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return NextResponse.json({ error: "Missing data" }, { status: 400 });
  }
  if (!isConditionSpecialty(body.specialty)) {
    return NextResponse.json({ error: "Pick a condition type first." }, { status: 400 });
  }
  const specialty = body.specialty;

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json(
      { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { data: actor, error: actorError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  // A role that could not be read is "we couldn't check", not "not a therapist".
  if (actorError && actorError.code !== "PGRST116") return profileCheckUnavailable();
  if (actor?.role !== "therapist") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const assigned = await isTherapistAssignedToPatient(admin, user.id, patientId);
  if (assigned === null) return conditionAccessUnavailable();
  if (!assigned) {
    return NextResponse.json({ error: "You aren't assigned to this patient." }, { status: 403 });
  }

  const existing = await loadConditionProfileCore(admin, patientId);
  // An unreadable record is not an empty one: writing on that footing is how
  // an outage turned into a "saved" reply for a record nobody wrote.
  if (existing.unreadable) return conditionProfileUnavailable();

  // Whose record this is. Set once, at the first fill, from the family-booking
  // line on a session this therapist chose -- the browser sends only which
  // session, never a name. Later fills are for the same person: one record is
  // one person (profileSubject.ts).
  const recordSubject = await loadProfileSubject(admin, patientId);
  if (recordSubject === null) return conditionProfileUnavailable();
  const subjectOptionsRead = await loadSubjectOptions(admin, user.id, patientId);
  if (subjectOptionsRead === null) return conditionAccessUnavailable();
  const askedSubject = body.subjectAppointmentId;
  if (askedSubject !== undefined && typeof askedSubject !== "string") {
    return NextResponse.json({ error: "We couldn't read whose profile this is." }, { status: 400 });
  }
  let writeSubject: ProfileSubject | null = null;
  const subjectLocked = existing.specialtyChosen;
  if (!subjectLocked) {
    if (askedSubject === "self") {
      writeSubject = SELF_SUBJECT;
    } else if (askedSubject !== undefined) {
      const picked = subjectOptionsRead.find((o) => o.appointmentId === askedSubject);
      if (!picked) {
        return NextResponse.json(
          { error: "That session is not one of yours for this patient, so we can't tell whose profile this is." },
          { status: 400 }
        );
      }
      writeSubject = picked.subject;
    } else if (subjectOptionsRead.length > 0) {
      // A session here was booked for somebody else. Guessing would file a
      // relative's answers under the account holder, or the reverse.
      return NextResponse.json(
        { error: "Say whose profile this is: the person who booked, or the family member the session was booked for." },
        { status: 400 }
      );
    } else {
      writeSubject = SELF_SUBJECT;
    }
  } else if (askedSubject !== undefined) {
    // Re-triage of a record that already has its person. A different person
    // needs a record of their own, so this is refused rather than merged.
    const asked: ProfileSubject | null =
      askedSubject === "self"
        ? SELF_SUBJECT
        : (subjectOptionsRead.find((o) => o.appointmentId === askedSubject)?.subject ?? null);
    if (!asked || !sameSubject(asked, recordSubject)) {
      return NextResponse.json(
        {
          error: `This Health Profile is for ${
            recordSubject.kind === "family" ? recordSubject.name : "the account holder"
          }. Somebody else needs a record of their own, so it can't be filled in here.`,
        },
        { status: 409 }
      );
    }
  }

  // Whether a specialty may be offered is a server-side question -- an
  // admin can switch one off between the dialog rendering and the submit
  // landing, and the browser's copy of that list is never the authority.
  // The profile's current specialty is always allowed through, so
  // switching pediatrics off cannot strand an existing paediatric
  // patient's record.
  const enabled = await readEnabledSpecialties(admin);
  if (!enabled.includes(specialty) && specialty !== existing.specialty) {
    return NextResponse.json(
      { error: "That condition type is switched off. Ask an admin to enable it." },
      { status: 400 }
    );
  }

  const specialtyKeys = questionKeysForSpecialty(specialty);
  const allowedKeys = new Set(specialtyKeys);
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  const questions = await loadMergedIntakeQuestions(admin, specialty);
  // Values, not just keys: text only, within the length limit, no "None"
  // beside another option. Before the required check, which assumes strings.
  const answerProblem = validateIntakeAnswers(questions, answers as Record<string, unknown>);
  if (answerProblem) {
    return NextResponse.json({ error: answerProblem }, { status: 400 });
  }
  const missingKeys = findMissingRequiredKeys(questions, answers as Record<string, string>);
  if (missingKeys.length > 0) {
    return NextResponse.json(
      { error: "Please fill in all required fields before submitting." },
      { status: 400 }
    );
  }

  const triageData = sanitiseTriageAnswers(body.triageData);
  // "None of these" beside a sign is a record contradicting itself. The
  // dialog cannot produce it any more (toggleMultiSelectOption), so one
  // arriving here is a stale or hand-built request -- refused, not
  // normalised, since which half the clinician meant is not ours to guess.
  if (findContradictoryMultiSelects(TRIAGE_QUESTIONS, triageData).length > 0) {
    return NextResponse.json({ error: TRIAGE_CONTRADICTION_ERROR }, { status: 400 });
  }

  // A submission sitting in the review queue was written against the record
  // as it stood. Two ways a live write here would corrupt it, so both are
  // refused rather than silently invalidated -- the admin clears it first:
  //  - a different condition type: approving it afterwards would write
  //    answers for a specialty the profile no longer has;
  //  - the same type: the live write would flip the profile out of
  //    `pending_review` (reopening the patient's own edit, which the one-
  //    pending index then refuses), and the later approval would lay the
  //    older proposal over this newer fill. The check used to run only for
  //    a type change, so a same-type re-fill got both.
  if (existing.specialtyChosen) {
    const { count: pendingCount, error: pendingError } = await admin
      .from("condition_change_requests")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patientId)
      .eq("status", "pending");
    if (pendingError) return serverError("therapist/condition-profile/onboard (pending)", pendingError);
    if (pendingCount && pendingCount > 0) {
      return NextResponse.json(
        {
          error:
            specialty !== existing.specialty
              ? "There is a health profile submission awaiting admin review for this patient. It has to be reviewed before the condition type can change."
              : "There is a health profile submission awaiting admin review for this patient. It has to be reviewed before their health profile can be filled in again.",
        },
        { status: 409 }
      );
    }
  }

  // Merge rather than replace: a re-triage keeps the previous specialty's
  // answers on file (hidden, not deleted), which is only possible because
  // the three sets have disjoint key namespaces. See mergeSpecialtyAnswers.
  const mergedData = mergeSpecialtyAnswers(
    existing.data,
    answers as Record<string, string>,
    specialtyKeys
  );

  const nowIso = new Date().toISOString();
  const write = {
    specialty,
    data: mergedData,
    triage_data: triageData,
    schema_version: intakeVersionForSpecialty(specialty),
    status: "active",
    last_submitted_by: user.id,
    last_submitted_role: "therapist",
    updated_at: nowIso,
    draft_data: null,
    draft_specialty: null,
    draft_triage_data: null,
    // Only the first fill names the person; a re-fill never rewrites it.
    ...(writeSubject ? subjectColumns(writeSubject) : {}),
  };

  // Compare-and-set, not a bare upsert. Ten taps on Save used to run ten
  // upserts -- harmless to the profile, since they all write the same
  // thing -- and then ten audit rows, so the admin's Review History showed
  // the onboarding ten times. The history is the only record that a live
  // write happened, so duplicating it is worse than cosmetic.
  //
  // Only the caller whose write actually lands claims the row, and only
  // the claimant writes the audit entry. Same shape as the therapist_id
  // claim in /api/admin/assign-appointment.
  // An identical resubmission writes nothing at all.
  //
  // The CAS below guards two races separately -- concurrent inserts, and
  // concurrent updates -- and a burst of taps splits across both, so one
  // caller wins the insert and another wins the first update. Both then
  // claimed, and the admin's Review History showed one onboarding twice.
  // Which path a request took is not the honest test; whether it changed
  // anything clinical is. See isSameIntakeSubmission, and SPAM-001.
  //
  // triage_data is read on its own rather than added to
  // loadConditionProfileCore's shared select: it is one more
  // migration-dependent column, and a shared read that fails would cost
  // every caller of that helper rather than this one comparison.
  if (existing.exists) {
    const { data: triageRow } = await admin
      .from("patient_condition_profiles")
      .select("triage_data")
      .eq("patient_id", patientId)
      .maybeSingle();
    const currentTriage =
      (triageRow?.triage_data as Record<string, string> | null) ?? {};
    if (
      isSameIntakeSubmission(
        {
          specialty: existing.specialty,
          status: existing.status,
          data: existing.data,
          triageData: currentTriage,
        },
        { specialty, data: mergedData, triageData }
      )
    ) {
      return NextResponse.json({ success: true, specialty });
    }
  }

  let claimed = false;
  if (existing.exists) {
    const { data: won, error: updateError } = await admin
      .from("patient_condition_profiles")
      .update(write)
      .eq("patient_id", patientId)
      // The version token: whoever read this row's updated_at and got here
      // first is the only one who can still match it.
      .eq("updated_at", existing.updatedAt ?? "")
      .select("patient_id")
      .maybeSingle();
    if (updateError) {
      return serverError("therapist/condition-profile/onboard", updateError);
    }
    claimed = !!won;
  } else {
    const { data: won, error: insertError } = await admin
      .from("patient_condition_profiles")
      .insert({ patient_id: patientId, ...write })
      .select("patient_id")
      .maybeSingle();
    // 23505 = another caller inserted the first row a moment ago. That is
    // a lost race, not a server error.
    if (insertError && insertError.code !== "23505") {
      return serverError("therapist/condition-profile/onboard", insertError);
    }
    claimed = !!won;
  }

  if (!claimed) {
    // Somebody else wrote this record between our read and our write. If
    // what landed is what this caller was asking for -- the ordinary
    // double-tap -- their intent is satisfied and there is nothing to
    // report. If it differs, theirs did not win, and they must be told
    // rather than left thinking it applied. "Differs" is the answers and the
    // triage as well as the condition type: two therapists filling the same
    // type with different answers used to see the loser told "saved" while
    // only the winner's answers were on the chart.
    const now = await loadConditionProfileCore(admin, patientId);
    if (now.unreadable) return conditionProfileUnavailable();
    const { data: nowTriageRow } = await admin
      .from("patient_condition_profiles")
      .select("triage_data")
      .eq("patient_id", patientId)
      .maybeSingle();
    if (
      isSameIntakeSubmission(
        {
          specialty: now.specialty,
          status: now.status,
          data: now.data,
          triageData: (nowTriageRow?.triage_data as Record<string, string> | null) ?? {},
        },
        { specialty, data: mergedData, triageData }
      )
    ) {
      return NextResponse.json({ success: true, specialty });
    }
    return NextResponse.json(
      {
        error:
          "Someone else updated this patient's health profile a moment ago. Reload to see where it landed before changing it again.",
      },
      { status: 409 }
    );
  }

  // Best-effort audit row, deliberately after the write it describes and
  // deliberately not fatal: the clinical record landing matters more than
  // its history entry, same posture as recordAdminActivity(). Reached only
  // by the caller that claimed the row above, so it is written once per
  // change rather than once per tap.
  await admin.from("condition_change_requests").insert({
    patient_id: patientId,
    submitted_by: user.id,
    submitted_by_role: "therapist",
    proposed_data: answers,
    proposed_specialty: specialty,
    proposed_triage_data: triageData,
    status: "approved",
    reviewed_by: user.id,
    reviewed_at: nowIso,
    admin_notes:
      existing.specialtyChosen && specialty !== existing.specialty
        ? "Condition type changed by the therapist at re-triage."
        : "Patient onboarding by the therapist.",
  });

  return NextResponse.json({ success: true, specialty });
}
