import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { mirrorAdminRestore } from "@/lib/sessionCreditMirror";
import { serverError } from "@/lib/apiError";

// Hands a session (or a home visit) back to a programme's balance after it was
// forfeited -- a late cancellation or a no-show, both of which deliberately
// leave the used counter untouched (see the counter-semantics comment in
// schema.sql). The admin override for "the patient had a genuine emergency,
// waive the forfeiture"; it never happens automatically.
//
// One implementation for the two programme kinds and for both callers: the
// Restore buttons (/api/admin/restore-package-session, /restore-home-visit)
// and "Excuse this no-show" (/api/admin/excuse-no-show). Idempotent per
// appointment: there is no other natural key to stop a double-click handing
// back two free sessions for one forfeiture.

export type ProgrammeKind = "package" | "home_visit";

const KINDS = {
  package: {
    purchases: "patient_package_purchases",
    events: "package_purchase_events",
    eventType: "session_restored",
    used: "sessions_used",
    total: "session_count",
    link: "package_purchase_id",
    word: "session",
    notFound: "Package purchase not found",
    route: "admin/restore-package-session",
  },
  home_visit: {
    purchases: "home_visit_package_purchases",
    events: "home_visit_purchase_events",
    eventType: "visit_restored",
    used: "visits_used",
    total: "visit_count",
    link: "home_visit_purchase_id",
    word: "visit",
    notFound: "Home visit package purchase not found",
    route: "admin/restore-home-visit",
  },
} as const;

export const MAX_RESTORE_REASON_LENGTH = 500;

export async function restoreProgrammeCredit(
  adminUser: { id: string },
  input: { kind: ProgrammeKind; purchaseId: string; appointmentId: string; reason?: string | null }
): Promise<NextResponse> {
  const k = KINDS[input.kind];
  const { purchaseId, appointmentId } = input;
  const reason = input.reason?.trim() || null;
  const admin = createAdminClient();

  const [{ data: purchaseRaw }, { data: appointmentRaw }] = await Promise.all([
    admin.from(k.purchases).select(`id, ${k.used}, ${k.total}, status`).eq("id", purchaseId).single(),
    admin.from("appointments").select(`id, ${k.link}, status`).eq("id", appointmentId).single(),
  ]);
  const purchase = purchaseRaw as unknown as Record<string, number | string> | null;
  const appointment = appointmentRaw as unknown as Record<string, string | null> | null;

  if (!purchase) return NextResponse.json({ error: k.notFound }, { status: 404 });
  if (!appointment || appointment[k.link] !== purchaseId) {
    return NextResponse.json(
      { error: `That ${k.word} doesn't belong to this package purchase.` },
      { status: 400 }
    );
  }
  if (appointment.status !== "cancelled" && appointment.status !== "completed") {
    return NextResponse.json(
      { error: `Only a cancelled or completed (no-show) ${k.word} can be restored.` },
      { status: 400 }
    );
  }

  const { data: existingRestore } = await admin
    .from(k.events)
    .select("id")
    .eq("purchase_id", purchaseId)
    .eq("appointment_id", appointmentId)
    .eq("event_type", k.eventType)
    .maybeSingle();
  if (existingRestore) {
    return NextResponse.json({ error: `This ${k.word} has already been restored.` }, { status: 409 });
  }

  const used = Number(purchase[k.used]);
  if (used <= 0) {
    return NextResponse.json(
      { error: `This package has no claimed ${k.word}s to restore.` },
      { status: 400 }
    );
  }

  const { data: claimed, error: updateError } = await admin
    .from(k.purchases)
    .update({
      [k.used]: used - 1,
      // A fully "completed" purchase now has one pending again.
      ...(purchase.status === "completed" ? { status: "active" } : {}),
    })
    .eq("id", purchaseId)
    .eq(k.used, used)
    .select("id")
    .maybeSingle();
  if (updateError) return serverError(k.route, updateError);
  if (!claimed) {
    return NextResponse.json({ error: "This package changed concurrently - please try again." }, { status: 409 });
  }

  // The purchase event is the programme's own timeline; the activity row below
  // is the clinic-wide one.
  const { error: eventError } = await admin.from(k.events).insert({
    purchase_id: purchaseId,
    event_type: k.eventType,
    actor_id: adminUser.id,
    appointment_id: appointmentId,
    detail: { reason },
  });
  if (eventError) console.error(`Failed to log ${k.eventType} for purchase`, purchaseId, eventError);

  // The ledger equivalent of the decrement above. A late cancellation never
  // spent its reserve and is released; a no-show consumed it and takes an
  // adjustment instead -- handing back a spent credit is a decision, and
  // belongs in the ledger with a name and a reason on it.
  await mirrorAdminRestore(admin, { appointmentId, actorId: adminUser.id, reason });

  // isMoneyAction counts session.restore: the patient keeps value they had
  // lost and recognised revenue moves with it.
  await recordAdminActivity(admin, adminUser.id, {
    action: "session.restore",
    targetId: appointmentId,
    targetLabel: purchaseId,
    details: { purchaseId, reason },
  });

  return NextResponse.json({ success: true });
}
