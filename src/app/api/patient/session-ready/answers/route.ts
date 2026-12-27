import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPatientProfile, isProfileActive, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { prepRefusal } from "@/lib/patientVideoSession";
import { parsePrepAnswers } from "@/lib/prepQuestions";

// The patient's answers to the everyday questions, before the video session
// (docs/rules/clinical.md "Everyday questions before the call"). The whole
// list is sent each time and replaces the last one, so an answer can be
// changed and a half-done list is kept. It is a hand-off: the physiotherapist
// goes over it on the call and saves the score there. It gates nothing.
//
// The patient is the signed-in user, never an id from the body, and the same
// session rules as "I'm ready" hold (patientVideoSession.ts).
//
// Request:  { appointmentId: string, measureKey: string, answers: (number | null)[] }
// Response: 200 { answeredAt: string }
//           400 bad body, 401 not signed in, 403 not an active patient,
//           404 not this patient's session,
//           409 { code: "not_open" } cancelled, not by video, or outside the window,
//           429 rate limited, 503 a check that could not be run.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const active = await isProfileActive(user.id);
  if (active === null) return profileCheckUnavailable();
  if (!active) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  const isPatient = await isPatientProfile(user.id);
  if (isPatient === null) return profileCheckUnavailable();
  if (!isPatient) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;
  if (!isUuid(body.appointmentId)) return NextResponse.json({ error: "We couldn't find that session." }, { status: 400 });
  const measureKey = typeof body.measureKey === "string" ? body.measureKey : "";
  const answers = parsePrepAnswers(measureKey, body.answers);
  if (!answers) return NextResponse.json({ error: "Those answers can't be saved. Reload the page and try again." }, { status: 400 });

  const limited = await enforceRateLimit(request, "sessionPrepAnswers", { identifier: user.id });
  if (limited) return limited;

  const admin = createAdminClient();
  const refused = await prepRefusal(request, admin, { appointmentId: body.appointmentId as string, patientId: user.id });
  if (refused) return refused;

  const answeredAt = new Date().toISOString();
  const { error } = await admin
    .from("session_prep_answers")
    .upsert({ appointment_id: body.appointmentId, patient_id: user.id, measure_key: measureKey, answers, answered_at: answeredAt }, { onConflict: "appointment_id,measure_key" });
  if (error) return NextResponse.json({ error: "That didn't save. Your physiotherapist can ask these on the call." }, { status: 503 });
  return NextResponse.json({ answeredAt });
}
