import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverNowMs } from "@/lib/debugClock";
import { prepWindowOpen } from "@/lib/sessionPrep";

/**
 * Whether the get-ready list of this session is open to this patient now: the
 * session is their own, confirmed, by video, and between two days before its
 * start and its end (on the debug clock). Null when it is, else the answer to
 * send back.
 */
export async function prepRefusal(request: NextRequest, admin: SupabaseClient, input: { appointmentId: string; patientId: string }): Promise<NextResponse | null> {
  const { data: appt, error } = await admin
    .from("appointments")
    .select("id, patient_id, status, visit_mode, slot_time, duration_minutes")
    .eq("id", input.appointmentId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "We couldn't check your session just now. Please try again." }, { status: 503 });
  // Someone else's session reads exactly like no session.
  if (!appt || appt.patient_id !== input.patientId) return NextResponse.json({ error: "We couldn't find that session." }, { status: 404 });
  const byVideo = (appt.visit_mode ?? "online") === "online";
  if (appt.status !== "confirmed" || !byVideo || !prepWindowOpen(appt.slot_time as string, appt.duration_minutes as number | null, serverNowMs(request))) {
    return NextResponse.json({ error: "This session isn't open for that right now.", code: "not_open" }, { status: 409 });
  }
  return null;
}
