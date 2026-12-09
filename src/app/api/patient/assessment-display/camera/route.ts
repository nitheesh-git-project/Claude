import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPatientProfile, isProfileActive, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { loadLiveDisplay } from "@/lib/assessmentRunServer";
import { parseCameraMeasureRow, patientCameraAsk, validateCameraReading } from "@/lib/cameraMeasure";
import { serverError } from "@/lib/apiError";

// Camera measuring during a guided check, the patient's side
// (docs/rules/clinical.md "Measuring with the patient's camera").
//
// GET: whether the physiotherapist has asked this screen to measure, and
// what - one movement, one side, the camera view - for the step the screen
// is on now. Never the number: the screen measured it. The patient's own
// live display is read with THEIR row-level-scoped client (the same gate as
// the display route); the request row is then read with the service role,
// for that run and this patient only.
//
// POST: the one held number the patient's device worked out. Nothing else
// is accepted - no picture, no body point, no text. It is taken only for
// the patient's own live run, while their screen is on the asked step, for
// the very request it measured (its requestedAt: a newer ask, even for the
// same step, refuses an older reading), and only in range for the asked
// movement (validateCameraReading). It is not a measurement until the
// physiotherapist saves it.
//
// Request:  GET; POST { runId: string, requestedAt: string, value: integer }
// Response: GET  200 { ask: { stepId, movement, side, view, requestedAt } | null }
//           POST 200 { success: true }
//           400 malformed or out of range, 403 not a signed-in active
//           patient, 409 nothing asked on this step any more, 429 rate
//           limited, 503 a check that could not be run.
async function patientGate(request: NextRequest, scope: "assessmentCameraRead" | "assessmentCameraWrite") {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  const active = await isProfileActive(user.id);
  if (active === null) return { ok: false as const, response: profileCheckUnavailable() };
  if (!active) return { ok: false as const, response: NextResponse.json({ error: "Your account is not active." }, { status: 403 }) };
  const isPatient = await isPatientProfile(user.id);
  if (isPatient === null) return { ok: false as const, response: profileCheckUnavailable() };
  if (!isPatient) return { ok: false as const, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  const limited = await enforceRateLimit(request, scope, { identifier: user.id });
  if (limited) return { ok: false as const, response: limited };
  const read = await loadLiveDisplay(supabase, user.id);
  if (read.status !== "ok") {
    return { ok: false as const, response: NextResponse.json({ error: "We couldn't check the screen just now." }, { status: 503 }) };
  }
  return { ok: true as const, userId: user.id, display: read.display };
}

async function loadAsk(runId: string, patientId: string) {
  const { data, error } = await createAdminClient()
    .from("assessment_camera_measure")
    .select("step_id, movement, side, requested_at, reading_value, reading_at")
    .eq("run_id", runId)
    .eq("patient_id", patientId)
    .maybeSingle();
  if (error) return { ok: false as const };
  return { ok: true as const, row: data ? parseCameraMeasureRow(data) : null };
}

export async function GET(request: NextRequest) {
  const gate = await patientGate(request, "assessmentCameraRead");
  if (!gate.ok) return gate.response;
  const { display } = gate;
  if (!display || display.ended) return NextResponse.json({ ask: null }, { headers: { "Cache-Control": "no-store" } });
  const read = await loadAsk(display.runId, gate.userId);
  if (!read.ok) return NextResponse.json({ error: "We couldn't check the screen just now." }, { status: 503 });
  return NextResponse.json({ ask: patientCameraAsk(read.row, display.stepId) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;
  const gate = await patientGate(request, "assessmentCameraWrite");
  if (!gate.ok) return gate.response;
  const { display } = gate;
  const runId = typeof body.runId === "string" ? body.runId.trim() : "";
  const gone = NextResponse.json({ error: "Your physio isn't asking for this any more.", code: "not_asked" }, { status: 409 });
  if (!display || display.ended || !runId || display.runId !== runId) return gone;

  const read = await loadAsk(display.runId, gate.userId);
  if (!read.ok) return NextResponse.json({ error: "We couldn't check the screen just now." }, { status: 503 });
  const ask = patientCameraAsk(read.row, display.stepId);
  if (!ask || body.requestedAt !== ask.requestedAt) return gone;

  const value = validateCameraReading(ask.movement, body.value);
  if (!value.ok) return NextResponse.json({ error: value.refusal.message, code: value.refusal.code }, { status: value.refusal.status });

  // Only the request the screen measured for: a newer one replaces it.
  const { data, error } = await createAdminClient()
    .from("assessment_camera_measure")
    .update({ reading_value: value.value, reading_at: new Date().toISOString() })
    .eq("run_id", display.runId)
    .eq("patient_id", gate.userId)
    .eq("step_id", ask.stepId)
    .eq("requested_at", ask.requestedAt)
    .select("run_id");
  if (error) return serverError("patient/assessment-display/camera", error);
  if (!data || data.length === 0) return gone;
  return NextResponse.json({ success: true });
}
