import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { recordUserActivity } from "@/lib/userActivityLog";
import { requireOpenRun } from "@/lib/assessmentRunServer";
import { runHasEmergency, type EmergencyContact, type EmergencyTrigger } from "@/lib/emergencySteps";

// The emergency steps in a guided check (QA L5 / L7). When a safety question
// was answered yes, or a test was stopped for symptoms or a near-fall, the
// cockpit shows the clinic's emergency steps at once. This route is what makes
// that shown-and-written-down rather than only shown:
//
//   - it works out FROM THE RUN'S OWN EVENTS whether there is an emergency
//     (the cockpit's claim is not taken), so it cannot be used to read a
//     patient's emergency contact without a reason the run itself recorded;
//   - it writes one audit row (`assessment_run.emergency_shown`) for the
//     moment the steps were opened, naming the trigger and the run;
//   - it answers with the emergency contact the clinic holds for the patient
//     (name and number, or "none held", or "could not check" -- never "none"
//     for a failed read), so the therapist is not hunting for it with a
//     patient in trouble.
//
// Gated like every run route (the run's own therapist, assigned, inside a
// started video session, the protocol version the run started on), rate
// limited as `assessmentRun`. Nothing is written to the run or the patient's
// screen here: the patient's hold line is the display route's.
//
// Request:  { runId: string, trigger: "red_flag" | "stop" }
// Response: 200 { success: true, contact: EmergencyContact }
//           400 malformed, 401/403/404 as the event route,
//           409 { code: "no_emergency" } the run holds none of that kind,
//           429 rate limited, 503 a check that could not be run.
export async function POST(request: NextRequest) {
  const { data: body, error: parseError } = await parseJsonBody<{ runId?: unknown; trigger?: unknown }>(request);
  if (parseError) return parseError;
  const trigger: EmergencyTrigger | null = body.trigger === "red_flag" || body.trigger === "stop" ? body.trigger : null;

  const opened = await requireOpenRun(request, body.runId);
  if (!opened.ok) return opened.response;
  const { gate } = opened;
  if (!trigger) return NextResponse.json({ error: "Say what raised the emergency.", code: "bad_request" }, { status: 400 });
  const limited = await enforceRateLimit(request, "assessmentRun", { identifier: gate.therapistId });
  if (limited) return limited;

  const flagged = gate.state.redFlags?.flagged.length ?? 0;
  const stoppedReasons = gate.events.filter((e) => e.kind === "stopped").map((e) => (typeof e.details.reason === "string" ? e.details.reason : null));
  if (!runHasEmergency(trigger, { redFlagsFlagged: flagged, stoppedReasons })) {
    return NextResponse.json({ error: "This guided check has no emergency to act on.", code: "no_emergency" }, { status: 409 });
  }

  let contact: EmergencyContact;
  const { data: profile, error } = await gate.admin
    .from("profiles")
    .select("emergency_contact_name, emergency_contact_phone")
    .eq("id", gate.run.patientId)
    .maybeSingle();
  if (error || !profile) {
    contact = { status: "unknown" };
  } else {
    const phone = typeof profile.emergency_contact_phone === "string" ? profile.emergency_contact_phone.trim() : "";
    const name = typeof profile.emergency_contact_name === "string" ? profile.emergency_contact_name.trim() : "";
    contact = phone ? { status: "held", name: name || null, phone } : { status: "none" };
  }

  await recordUserActivity(gate.admin, {
    action: "assessment_run.emergency_shown",
    actor: { id: gate.therapistId, role: "therapist" },
    patientId: gate.run.patientId,
    therapistId: gate.therapistId,
    appointmentId: gate.run.appointmentId,
    // The trigger and whether a contact was held -- never the number itself.
    details: { runId: gate.run.id, trigger, contact: contact.status },
  });

  return NextResponse.json({ success: true, contact }, { headers: { "Cache-Control": "no-store" } });
}
