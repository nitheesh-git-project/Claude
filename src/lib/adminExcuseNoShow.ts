import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { scopeCanManage, type AdminScope } from "@/lib/adminScope";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { isUuid } from "@/lib/uuid";
import { recordSessionSettlement } from "@/lib/sessionSettlement";
import { restoreProgrammeCredit } from "@/lib/restoreProgrammeCredit";
import { refundSessionPartial } from "@/lib/adminRefundSession";
import { writeOffPayLaterSession } from "@/lib/adminPayLaterWriteOff";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import {
  excuseKindFor,
  excuseReasonProblem,
  scaledNoShowSharePercent,
  type ExcuseOutcome,
} from "@/lib/noShowPolicy";

// "Excuse this no-show": the one decision an admin takes when a patient who
// missed a session had a good reason. It makes the patient whole in the way
// the booking was paid, re-prices what the therapist earns under the excused
// policy, and leaves a record of who decided and why.
//
//   programme session  -> the credit goes back (restoreProgrammeCredit)
//   paid directly      -> refunded in full (refundSessionPartial)
//   pay later, owed    -> written off (writeOffPayLaterSession)
//   nothing was paid   -> nothing is owed; the excuse is only recorded
//
// The money moves are the existing, audited lanes -- not a second copy of
// them -- so every ceiling and guard they carry applies here unchanged. The
// excuse is **claimed first** on `no_show_excused_at is null`, so a double
// tap or two admins produce one excuse; if the lane then refuses, the claim
// is put back and the lane's own words go to the admin, so an excuse never
// exists without the money it promised.
//
// Capability, not button: the lane decides the scope. Restoring a credit is a
// Programmes action, a refund or write-off is Money, and recording an excuse
// where nothing moves is Sessions. An admin who may excuse but not move money
// is told so rather than being half-served.

export type ExcuseNoShowBody = { appointmentId?: unknown; reason?: unknown };

const MONEY_LANES = new Set(["paid", "pay_later"]);

export async function excuseNoShow(
  adminUser: { id: string; scope: AdminScope },
  body: ExcuseNoShowBody
): Promise<NextResponse> {
  const appointmentId = typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
  if (!appointmentId || !isUuid(appointmentId)) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }
  const problem = excuseReasonProblem(body.reason);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const reason = (body.reason as string).trim();

  const admin = createAdminClient();
  const { data: a, error: readError } = await admin
    .from("appointments")
    .select(
      "id, session_code, status, no_show, no_show_excused_at, patient_id, therapist_id, package_purchase_id, home_visit_purchase_id, payment_terms, payment_status, amount_paid_paise, amount_due_paise, therapist_payout_paid_at, therapist_share_percent_at_completion, no_show_base_share_percent, hospital_share_percent_at_completion, hospital_id_at_completion"
    )
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) return serverError("admin/excuse-no-show", readError);
  if (!a) return NextResponse.json({ error: "Session not found." }, { status: 404 });
  if (a.status !== "completed" || !a.no_show) {
    return NextResponse.json({ error: "Only a session marked as a no-show can be excused." }, { status: 409 });
  }
  if (a.no_show_excused_at) {
    return NextResponse.json({ error: "This no-show has already been excused." }, { status: 409 });
  }

  const kind = excuseKindFor(a);

  // Which capability this excuse needs on top of Sessions.
  if (kind.kind === "package" || kind.kind === "home_visit") {
    if (!scopeCanManage(adminUser.scope, "programmes")) {
      return NextResponse.json(
        { error: "Returning a programme session needs Programmes access, which your role doesn't have." },
        { status: 403 }
      );
    }
  } else if (MONEY_LANES.has(kind.kind) && !scopeCanManage(adminUser.scope, "money")) {
    return NextResponse.json(
      { error: "Refunding or writing off a session needs Money access, which your role doesn't have." },
      { status: 403 }
    );
  }

  // What the therapist earns once excused: their ordinary rate (kept when the
  // no-show was marked) scaled by the excused policy. A settled payout is
  // never reopened: if the excuse would pay them LESS than what has already
  // gone out, it is refused rather than left as a silent negative.
  const { data: policyRow } = await admin
    .from("site_settings")
    .select("no_show_excused_therapist_share_percent")
    .maybeSingle();
  const excusedPolicy =
    typeof policyRow?.no_show_excused_therapist_share_percent === "number"
      ? policyRow.no_show_excused_therapist_share_percent
      : DEFAULT_ADMIN_SETTINGS.noShowExcusedTherapistSharePercent;
  const currentShare = a.therapist_share_percent_at_completion as number | null;
  const newShare = scaledNoShowSharePercent(a.no_show_base_share_percent as number | null, excusedPolicy);
  const shareChanges = newShare !== null && currentShare !== null && newShare !== Number(currentShare);
  if (shareChanges && a.therapist_payout_paid_at && newShare < Number(currentShare)) {
    return NextResponse.json(
      {
        error:
          "This session's payout has already been settled, and excusing it would pay the physiotherapist less than they have already received. Settle that with them first, or raise the excused share in Settings.",
        payoutSettled: true,
      },
      { status: 409 }
    );
  }

  // Claim: one excuse per no-show.
  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimError } = await admin
    .from("appointments")
    .update({
      no_show_excused_at: claimedAt,
      no_show_excused_by: adminUser.id,
      no_show_excuse_reason: reason,
      no_show_dispute_resolved_at: claimedAt,
    })
    .eq("id", appointmentId)
    .eq("no_show", true)
    .is("no_show_excused_at", null)
    .select("id")
    .maybeSingle();
  if (claimError) return serverError("admin/excuse-no-show", claimError);
  if (!claimed) {
    return NextResponse.json({ error: "This no-show was already updated - please refresh." }, { status: 409 });
  }
  const unclaim = () =>
    admin
      .from("appointments")
      .update({
        no_show_excused_at: null,
        no_show_excused_by: null,
        no_show_excuse_reason: null,
        no_show_dispute_resolved_at: null,
      })
      .eq("id", appointmentId);

  // The money lane. Each returns the NextResponse the existing route would.
  let outcome: ExcuseOutcome;
  let lane: NextResponse | null = null;
  const laneReason = `Excused no-show: ${reason}`;
  if (kind.kind === "package" || kind.kind === "home_visit") {
    outcome = "credit_restored";
    lane = await restoreProgrammeCredit(adminUser, {
      kind: kind.kind,
      purchaseId: kind.purchaseId,
      appointmentId,
      reason: laneReason,
    });
  } else if (kind.kind === "paid") {
    outcome = "refunded";
    lane = await refundSessionPartial(adminUser, {
      appointmentId,
      amountPaise: kind.amountPaidPaise,
      reason: laneReason,
    });
  } else if (kind.kind === "pay_later" && kind.amountDuePaise > 0) {
    outcome = "written_off";
    lane = await writeOffPayLaterSession(adminUser, { appointmentId, writtenOff: true, reason: laneReason });
  } else {
    outcome = "nothing_owed";
  }

  if (lane && !lane.ok) {
    await unclaim();
    return lane;
  }

  const { error: outcomeError } = await admin
    .from("appointments")
    .update({ no_show_excuse_outcome: outcome })
    .eq("id", appointmentId);
  if (outcomeError) console.error("admin/excuse-no-show: could not record the outcome", appointmentId, outcomeError.message);

  // Re-freeze what the therapist earns, and let the settlement record say so:
  // the live one is superseded (never edited) and the next written at the
  // excused percentage. Best effort like every settlement write.
  if (shareChanges) {
    const { error: shareError } = await admin
      .from("appointments")
      .update({ therapist_share_percent_at_completion: newShare })
      .eq("id", appointmentId);
    if (shareError) {
      console.error("admin/excuse-no-show: could not re-freeze the share", appointmentId, shareError.message);
    } else {
      await admin
        .from("session_settlements")
        .update({ superseded_at: new Date().toISOString() })
        .eq("appointment_id", appointmentId)
        .is("superseded_at", null);
      await recordSessionSettlement(admin, {
        appointmentId,
        therapistId: a.therapist_id ?? null,
        hospitalId: (a.hospital_id_at_completion as string | null) ?? null,
        therapistSharePercent: newShare,
        hospitalSharePercent: (a.hospital_share_percent_at_completion as number | null) ?? null,
      });
    }
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "session.no_show_excused",
    targetId: appointmentId,
    targetLabel: a.session_code ?? null,
    details: { outcome, reason, therapistShareBefore: currentShare, therapistShareAfter: shareChanges ? newShare : currentShare },
  });

  return NextResponse.json({ success: true, outcome });
}
