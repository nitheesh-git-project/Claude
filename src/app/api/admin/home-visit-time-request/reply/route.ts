import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { readHomeVisitTimeRequest, validateTimeRequestReply } from "@/lib/homeVisitTimeRequest";

/**
 * The clinic answers a home visit's "Ask for a new time" without moving it:
 * the request closes and the patient reads the reply on their visit card.
 * (Moving the visit is the other answer, and needs no call here -- a
 * trigger clears the request whenever slot_time changes.)
 *
 * Sessions scope: this changes what happens to a booking.
 *
 * Body: { appointmentId: string, reply: string (10-500 characters) }
 */
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data: body, error: parseError } = await parseJsonBody<{ appointmentId?: unknown; reply?: unknown }>(request);
  if (parseError) return parseError;
  const appointmentId = typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
  if (!appointmentId) return NextResponse.json({ error: "Which visit?" }, { status: 400 });
  const checked = validateTimeRequestReply(body.reply);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });

  const admin = createAdminClient();
  const { data: appointment, error: readError } = await admin
    .from("appointments")
    .select("id, session_code, home_visit_time_request_slots, home_visit_time_request_note, home_visit_time_requested_at")
    .eq("id", appointmentId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "We couldn't load this visit just now. Please try again." }, { status: 503 });
  }
  if (!appointment) return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  const current = readHomeVisitTimeRequest(appointment);
  if (current?.kind !== "pending") {
    return NextResponse.json(
      { error: "This request has already been answered or withdrawn." },
      { status: 409 }
    );
  }

  const { data: saved, error: saveError } = await admin
    .from("appointments")
    .update({
      home_visit_time_request_slots: null,
      home_visit_time_request_note: null,
      home_visit_time_requested_at: null,
      home_visit_time_request_reply: checked.reply,
      home_visit_time_request_replied_at: new Date().toISOString(),
    })
    .eq("id", appointmentId)
    .eq("home_visit_time_requested_at", current.requestedAt)
    .select("id")
    .maybeSingle();
  if (saveError) {
    console.error("admin/home-visit-time-request/reply: save failed", appointmentId, saveError.message);
    return NextResponse.json({ error: "Could not send the reply. Please try again." }, { status: 500 });
  }
  if (!saved) {
    return NextResponse.json(
      { error: "The patient changed this request a moment ago. Refresh to see the latest." },
      { status: 409 }
    );
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "session.reply_time_request",
    targetId: appointmentId,
    targetLabel: appointment.session_code ?? null,
    details: { reply: checked.reply, preferred: current.slots },
  });

  return NextResponse.json({ success: true });
}
