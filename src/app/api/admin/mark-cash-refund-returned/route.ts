import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { serverError } from "@/lib/apiError";

// Admin confirming that money owed back to a patient has actually been handed
// over. Two things reach `refund_status: 'manual_pending'` and this route
// clears both: a cancelled cash-on-visit booking, flagged by
// cancelAppointmentAndRefund and worked on the Pay therapists screen, and a session a
// trusted patient had already settled, refunded through
// refund-session-partial and worked on Money → Patients owe. Neither has
// a Razorpay payment on the appointment to reverse, so nothing can refund
// itself -- this is the human step, and until it lands the patient is out of
// pocket and the queue says so.
//
// One route rather than two because the work is identical: the same CAS, the
// same column, the same audit row. Its action key stays `cash.mark_refund_
// returned` -- ACTION_DOMAIN and the QA plan quote keys, and renaming one
// orphans every entry already written -- while its label says "money" rather
// than "cash", which is true of both.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
  }>(request);
  if (parseError) return parseError;

  const { appointmentId } = body;
  if (!appointmentId) {
    return NextResponse.json({ error: "Missing appointmentId" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: appointment } = await admin
    .from("appointments")
    .select("id, home_visit_purchase_id, refund_amount_paise")
    .eq("id", appointmentId)
    .maybeSingle();

  if (!appointment) {
    return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  }

  // CAS on refund_status staying 'manual_pending' -- an admin double-click,
  // or two admins working the same ledger, must not both count the same
  // cash hand-back as cleared twice.
  const { data: claimed, error } = await admin
    .from("appointments")
    // The cash has actually been handed over now, so this is the moment the
    // refund completed -- the earlier stamp recorded when it became owed.
    .update({
      refund_status: "processed",
      refunded_at: new Date().toISOString(),
      refunded_by: adminUser.id,
    })
    .eq("id", appointmentId)
    .eq("refund_status", "manual_pending")
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/mark-cash-refund-returned", error);
  }
  if (!claimed) {
    return NextResponse.json(
      { error: "This refund was already cleared." },
      { status: 409 }
    );
  }

  if (appointment.home_visit_purchase_id) {
    try {
      await admin.from("home_visit_purchase_events").insert({
        purchase_id: appointment.home_visit_purchase_id,
        event_type: "refunded",
        actor_id: adminUser.id,
        appointment_id: appointmentId,
        detail: { amountPaise: appointment.refund_amount_paise, method: "cash" },
      });
    } catch (eventError) {
      console.error("Failed to log refunded event", appointmentId, eventError);
    }
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "cash.mark_refund_returned",
    targetId: appointmentId,
  });

  return NextResponse.json({ success: true });
}
