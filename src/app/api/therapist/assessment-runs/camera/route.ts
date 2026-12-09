import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { requireOpenRun } from "@/lib/assessmentRunServer";
import { parseCameraMeasureRow, validateCameraRequest } from "@/lib/cameraMeasure";
import { serverError } from "@/lib/apiError";

// Camera measuring during a guided check, the physiotherapist's side
// (docs/rules/clinical.md "Measuring with the patient's camera").
//
// POST asks the patient's screen to measure one movement on one side in a
// step of this run, or (`cancel: true`) stops asking. The same gate as every
// other guided-check write (requireOpenRun: the run's own therapist, the run
// in progress, a started session), then validateCameraRequest: the step is
// in the run and the camera can measure that movement there. A new request
// replaces the last one and clears its reading. Rate limited
// (`assessmentCameraWrite`, keyed on the therapist).
//
// GET reads the request and the patient's reading, with the therapist's OWN
// client: the table's select policy is the run's therapist (or an admin), so
// another run reads as nothing. A failed read is `known: false`, which the
// cockpit says as "couldn't check", never as "no reading". Rate limited
// (`assessmentCameraRead`).
//
// The reading is not a measurement: the physiotherapist saves it through
// the ordinary measurement route, corrects it, or ignores it.
//
// Request:  POST { runId, stepId, movement, side?: "left" | "right" } | { runId, cancel: true }
//           GET  ?runId=<uuid>
// Response: POST 200 { success: true, camera: CameraMeasureView | null }
//           GET  200 { known: true, camera: CameraMeasureView | null, serverNow } | { known: false }
//           400 malformed or not measurable there, 403 / 404 / 409 as the
//           other run routes, 429 rate limited, 503 a check that could not run.
export async function POST(request: NextRequest) {
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;

  const opened = await requireOpenRun(request, body.runId);
  if (!opened.ok) return opened.response;
  const { gate } = opened;
  const limited = await enforceRateLimit(request, "assessmentCameraWrite", { identifier: gate.therapistId });
  if (limited) return limited;

  if (body.cancel === true) {
    const { error } = await gate.admin.from("assessment_camera_measure").delete().eq("run_id", gate.run.id);
    if (error) return serverError("therapist/assessment-runs/camera", error);
    return NextResponse.json({ success: true, camera: null });
  }

  const checked = validateCameraRequest(gate.protocol, body);
  if (!checked.ok) {
    return NextResponse.json({ error: checked.refusal.message, code: checked.refusal.code }, { status: checked.refusal.status });
  }
  const { request: ask } = checked;
  const { data, error } = await gate.admin
    .from("assessment_camera_measure")
    .upsert(
      {
        run_id: gate.run.id,
        patient_id: gate.run.patientId,
        step_id: ask.stepId,
        movement: ask.movement,
        side: ask.side,
        requested_at: new Date().toISOString(),
        reading_value: null,
        reading_at: null,
      },
      { onConflict: "run_id" }
    )
    .select("step_id, movement, side, requested_at, reading_value, reading_at")
    .single();
  if (error) return serverError("therapist/assessment-runs/camera", error);
  return NextResponse.json({ success: true, camera: parseCameraMeasureRow(data) });
}

export async function GET(request: NextRequest) {
  const runId = request.nextUrl.searchParams.get("runId")?.trim() ?? "";
  if (!runId) return NextResponse.json({ error: "Missing runId" }, { status: 400 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const limited = await enforceRateLimit(request, "assessmentCameraRead", { identifier: user.id });
  if (limited) return limited;
  try {
    const { data, error } = await supabase
      .from("assessment_camera_measure")
      .select("step_id, movement, side, requested_at, reading_value, reading_at")
      .eq("run_id", runId)
      .maybeSingle();
    if (error) return NextResponse.json({ known: false }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(
      { known: true, camera: data ? parseCameraMeasureRow(data) : null, serverNow: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ known: false }, { headers: { "Cache-Control": "no-store" } });
  }
}
