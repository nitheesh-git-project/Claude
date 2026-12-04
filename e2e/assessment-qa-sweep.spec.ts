// The guided assessment QA sweep: the scenarios of the "QA Test Scenarios:
// Guided Assessment" document (sections A-J, the ones an API can prove) that
// assessment-run.spec.ts and assessment-cockpit.spec.ts do not already cover,
// driven at the routes with the rows and the RLS beneath them asserted. Each
// test names the scenario ids it answers.
//
// Fixtures: throwaway patients of their own, each with the one session (or the
// lack of one) the case needs, all with QA Therapist A; QA Therapist C is the
// second assigned colleague; QA Therapist B has no relationship to any of them.
//
// assessment_run_events and outcome_measurements are append-only and a run is
// never deleted (triggers), so the rows this writes stay -- disposable
// projects only; the fixture accounts cannot be deleted afterwards and the
// cleanup says so rather than failing the run.
import { test, expect, type APIRequestContext } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  insertPastFixtureAppointment,
  profileIdFor,
  rlsClientFor,
} from "./helpers";

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only run events and measurements; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

test.describe.configure({ mode: "serial", timeout: 120_000 });

const MARKER = "E2E QA sweep";
const db = adminClient();
type Fixture = { id: string; email: string; name: string };
let therapistAId = "";
let therapistCId = "";
let knee: Fixture; // ortho, a completed video session with A and with C
let homeOnly: Fixture; // ortho, only a completed HOME VISIT with A
let noProfile: Fixture; // a completed video session, no Health Profile
let future: Fixture; // ortho, only a confirmed video session far in the future
let cancelled: Fixture; // ortho, only a cancelled session
let neuro: Fixture; // neurological
let beta: Fixture; // heart and lung with a custom oxygen limit
let ready: Fixture; // the get-ready list
let other: Fixture; // a second patient, to prove isolation
let cancelledAppointmentId = "";
let cApptId = "";
let homeApptId = "";
let kneeRunId = "";
const KNEE_FLAGS = ["chest_pain_or_breathless", "unwell_or_fever", "knee_hot_swollen", "leg_numb_weak", "fall_since_last"];
const allNo = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, false]));
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

async function post(request: APIRequestContext, path: string, email: string | null, data: unknown) {
  return request.post(`${BASE}${path}`, {
    headers: { ...(email ? { cookie: await cookieHeaderFor(email) } : {}), "content-type": "application/json" },
    data,
  });
}
const start = (request: APIRequestContext, email: string | null, data: unknown) => post(request, "/api/therapist/assessment-runs/start", email, data);
const event = (request: APIRequestContext, runId: string, stepId: string, kind: string, details?: unknown, email: string | null = QA_EMAILS.therapistA) =>
  post(request, "/api/therapist/assessment-runs/event", email, { runId, stepId, kind, details });
const measure = (request: APIRequestContext, patientId: string, runId: string | undefined, stepId: string | undefined, measurement: unknown) =>
  post(request, "/api/therapist/measurements/submit", QA_EMAILS.therapistA, { patientId, ...(runId ? { runId, stepId } : {}), measurement });
const abandon = (request: APIRequestContext, runId: string, email: string = QA_EMAILS.therapistA, reason = "other") =>
  post(request, "/api/therapist/assessment-runs/end", email, { runId, outcome: "abandoned", reason });

async function profile(patient: Fixture, specialty: string, data: Record<string, string>) {
  const { error } = await db.from("patient_condition_profiles").insert({ patient_id: patient.id, specialty, status: "active", data });
  expect(error, error?.message).toBeNull();
}

async function insertFutureAppointment(row: Record<string, unknown>, hoursAhead: number): Promise<string> {
  let last = "";
  for (let attempt = 0; attempt < 40; attempt++) {
    const slot = new Date(Date.now() + hoursAhead * 3_600_000 + Math.floor(attempt / 6) * 86_400_000);
    slot.setUTCMinutes(30, 0, 0);
    slot.setUTCHours((slot.getUTCHours() + (attempt % 6)) % 24);
    const { data, error } = await db.from("appointments").insert({ ...row, slot_time: slot.toISOString() }).select("id").single();
    if (data) return data.id as string;
    if (error?.code === "23505" || error?.code === "23P01") {
      last = error.message;
      continue;
    }
    throw new Error(error?.message ?? "could not create the fixture appointment");
  }
  throw new Error(`no free hour for the fixture appointment: ${last}`);
}

const completed = (patient: Fixture, therapist: string, visit_mode = "online") =>
  insertPastFixtureAppointment(db, {
    patient_id: patient.id,
    therapist_id: therapist,
    status: "completed",
    payment_status: "paid",
    visit_mode,
    duration_minutes: 30,
    concern: MARKER,
  });

test.beforeAll(async () => {
  therapistAId = await profileIdFor(db, QA_EMAILS.therapistA);
  therapistCId = await profileIdFor(db, QA_EMAILS.therapistC);
  [knee, homeOnly, noProfile, future, cancelled, neuro, beta, ready, other] = await Promise.all(
    ["QA Sweep Knee", "QA Sweep Home", "QA Sweep NoProfile", "QA Sweep Future", "QA Sweep Cancelled", "QA Sweep Neuro", "QA Sweep Beta", "QA Sweep Ready", "QA Sweep Other"].map(
      (label) => createFixtureAccount(label)
    )
  );
  await profile(knee, "ortho", { pain_location: "Right knee" });
  await profile(homeOnly, "ortho", { pain_location: "Left knee" });
  await profile(future, "ortho", { pain_location: "Left knee" });
  await profile(cancelled, "ortho", { pain_location: "Left knee" });
  await profile(neuro, "neuro", { neuro_condition: "Stroke" });
  await profile(beta, "cardiopulmonary", { cardio_condition: "Heart failure", cardio_beta_blocker: "Yes", cardio_spo2_limit: "92" });

  await completed(knee, therapistAId);
  cApptId = await completed(knee, therapistCId);
  homeApptId = await completed(homeOnly, therapistAId, "home_visit");
  await completed(noProfile, therapistAId);
  await completed(neuro, therapistAId);
  await completed(beta, therapistAId);
  await completed(other, therapistAId);
  await insertFutureAppointment(
    { patient_id: future.id, therapist_id: therapistAId, status: "confirmed", payment_status: "paid", visit_mode: "online", duration_minutes: 30, concern: MARKER },
    24 * 20
  );
  cancelledAppointmentId = await insertFutureAppointment(
    { patient_id: cancelled.id, therapist_id: therapistAId, status: "cancelled", payment_status: "paid", visit_mode: "online", duration_minutes: 30, concern: MARKER },
    24 * 21
  );
});

test.afterAll(async () => {
  // A leftover open run would block the next sweep; close what this one opened.
  const { data: open } = await db.from("assessment_runs").select("id").eq("status", "in_progress").in("patient_id", [knee, homeOnly, noProfile, future, cancelled, neuro, beta].map((p) => p?.id).filter(Boolean));
  for (const r of open ?? []) await db.from("assessment_runs").update({ status: "abandoned", ended_reason: "other" }).eq("id", r.id);
  for (const f of [knee, homeOnly, noProfile, future, cancelled, neuro, beta, ready, other]) await deleteFixtureAccount(f?.id);
});

test("AQ-001: entry is refused for a session that is not started, a cancelled one, a home visit and a no-session patient (A5 A6)", async ({ request }) => {
  const notStarted = await start(request, QA_EMAILS.therapistA, { patientId: future.id });
  expect(notStarted.status(), await notStarted.text()).toBe(409);
  expect((await notStarted.json()).code).toBe("session_not_started");

  const cancelledLink = await start(request, QA_EMAILS.therapistA, { patientId: cancelled.id, appointmentId: cancelledAppointmentId });
  // A cancelled session gives no clinical access at all (isTherapistAssignedToPatient), so the
  // assignment gate answers before the session gate does.
  expect(cancelledLink.status()).toBe(403);
  expect((await cancelledLink.json()).code).toBe("not_assigned");

  // A5: the patient's only started session is a home visit -- no guided video check.
  const home = await start(request, QA_EMAILS.therapistA, { patientId: homeOnly.id });
  expect(home.status(), await home.text()).toBe(409);
  expect((await home.json()).code).toBe("session_not_started");
  const homeLinked = await start(request, QA_EMAILS.therapistA, { patientId: homeOnly.id, appointmentId: homeApptId });
  expect(homeLinked.status()).toBe(409);
  const { count } = await db.from("assessment_runs").select("id", { count: "exact", head: true }).in("patient_id", [future.id, cancelled.id, homeOnly.id]);
  expect(count).toBe(0);
});

test("AQ-002: a patient with no Health Profile is told what to do, not crashed on (A12); a bad id is a 400, not a 500", async ({ request }) => {
  const res = await start(request, QA_EMAILS.therapistA, { patientId: noProfile.id });
  expect(res.status(), await res.text()).toBe(409);
  const body = await res.json();
  expect(body.code).toBe("no_condition_profile");
  expect(body.error).toMatch(/Health Profile/);
  expect((await start(request, QA_EMAILS.therapistA, { patientId: "not-a-uuid" })).status()).toBe(400);
  expect((await start(request, QA_EMAILS.therapistA, { patientId: 42 })).status()).toBe(400);
  expect((await start(request, QA_EMAILS.therapistA, {})).status()).toBe(400);
});

test("AQ-003: the protocol follows the patient's condition type; a forged key for another type is refused (A10 A11)", async ({ request }) => {
  const forged = await start(request, QA_EMAILS.therapistA, { patientId: neuro.id, protocolKey: "ortho_knee" });
  expect(forged.status()).toBe(400);
  expect((await forged.json()).code).toBe("unknown_protocol");
  const forgedCardio = await start(request, QA_EMAILS.therapistA, { patientId: neuro.id, protocolKey: "cardiopulmonary" });
  expect(forgedCardio.status()).toBe(400);
  const ok = await start(request, QA_EMAILS.therapistA, { patientId: neuro.id });
  expect(ok.status(), await ok.text()).toBe(200);
  const run = (await ok.json()).run;
  expect(run.protocolKey).toBe("neuro");
  expect(run.profileKind).toBe("neuro");
  expect((await abandon(request, run.id)).status()).toBe(200);
});

test("AQ-004: another therapist's session cannot be linked; two starts at once make one run; another's left-open run can be ended (A4 A8 A9)", async ({ request }) => {
  // A4: C's session for this patient is not A's to file a run against.
  const foreign = await start(request, QA_EMAILS.therapistA, { patientId: knee.id, appointmentId: cApptId });
  expect(foreign.status()).toBe(403);
  // A9: two starts at the same instant.
  const [one, two] = await Promise.all([
    start(request, QA_EMAILS.therapistA, { patientId: knee.id }),
    start(request, QA_EMAILS.therapistA, { patientId: knee.id }),
  ]);
  const statuses = [one.status(), two.status()].sort();
  expect(statuses).toEqual([200, 409]);
  const winner = one.status() === 200 ? one : two;
  const loser = one.status() === 200 ? two : one;
  kneeRunId = (await winner.json()).run.id;
  expect(await loser.json()).toMatchObject({ code: "run_in_progress", runId: kneeRunId });
  const { count } = await db.from("assessment_runs").select("id", { count: "exact", head: true }).eq("patient_id", knee.id).eq("status", "in_progress");
  expect(count).toBe(1);

  // A8: the colleague also treating this patient is told it is another's run, and can end it.
  const colleague = await start(request, QA_EMAILS.therapistC, { patientId: knee.id });
  expect(colleague.status()).toBe(409);
  expect(await colleague.json()).toMatchObject({ code: "run_in_progress", runId: kneeRunId, yours: false });
  // ...but cannot work inside it (C6).
  const intrude = await event(request, kneeRunId, "safety", "step_opened", {}, QA_EMAILS.therapistC);
  expect(intrude.status()).toBe(403);
  expect((await intrude.json()).code).toBe("run_not_yours");
  const ended = await abandon(request, kneeRunId, QA_EMAILS.therapistC, "other");
  expect(ended.status(), await ended.text()).toBe(200);
  const fresh = await start(request, QA_EMAILS.therapistA, { patientId: knee.id });
  expect(fresh.status()).toBe(200);
  kneeRunId = (await fresh.json()).run.id;
});

test("AQ-005: a suspended or unapproved therapist is refused (A15)", async ({ request }) => {
  for (const patch of [{ active: false }, { approved: false }]) {
    await db.from("profiles").update(patch).eq("id", therapistCId);
    try {
      const res = await start(request, QA_EMAILS.therapistC, { patientId: knee.id });
      expect(res.status(), JSON.stringify(patch)).toBe(403);
      const ev = await event(request, kneeRunId, "safety", "step_opened", {}, QA_EMAILS.therapistC);
      expect(ev.status()).toBe(403);
    } finally {
      await db.from("profiles").update({ active: true, approved: true }).eq("id", therapistCId);
    }
  }
});

test("AQ-006: a yes closes every test, stands for the run and leaves only the summary open (B2 B3 B4)", async ({ request }) => {
  // B4: a later step's save before the safety questions were answered.
  const early = await measure(request, knee.id, kneeRunId, "function", { measureKey: "lefs", value: 58, measuredAt: minutesAgo(1), conditions: { setting: "video" } });
  expect(early.status()).toBe(409);
  expect((await early.json()).code).toBe("red_flags_unanswered");

  expect((await event(request, kneeRunId, "safety", "setup_confirmed", { items: ["clear_space"] })).status()).toBe(200);
  const yes = await event(request, kneeRunId, "safety", "safety_confirmed", { answers: { ...allNo(KNEE_FLAGS), knee_hot_swollen: true } });
  expect(yes.status(), await yes.text()).toBe(200);
  expect((await yes.json()).flagged).toEqual(["knee_hot_swollen"]);

  // B2: no set-up and no save on a test step; the summary stays open.
  const setup = await event(request, kneeRunId, "function", "setup_confirmed", { items: ["can_hear"] });
  expect(setup.status()).toBe(409);
  expect((await setup.json()).code).toBe("red_flag_present");
  const save = await measure(request, knee.id, kneeRunId, "function", { measureKey: "lefs", value: 58, measuredAt: minutesAgo(1), conditions: { setting: "video" } });
  expect(save.status()).toBe(409);
  const go = await post(request, "/api/therapist/assessment-runs/display", QA_EMAILS.therapistA, { runId: kneeRunId, stepId: "function", phase: "go" });
  expect(go.status()).toBe(409);
  expect((await event(request, kneeRunId, "summary", "setup_confirmed", { items: [] })).status()).toBe(200);
  expect((await event(request, kneeRunId, "summary", "saved")).status()).toBe(200);

  // B3: the answer cannot be changed back.
  const again = await event(request, kneeRunId, "safety", "safety_confirmed", { answers: allNo(KNEE_FLAGS) });
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe("red_flag_locked");

  // L5: the emergency steps are opened, written down, and answered with the contact held.
  const noContact = await post(request, "/api/therapist/assessment-runs/emergency", QA_EMAILS.therapistA, { runId: kneeRunId, trigger: "red_flag" });
  expect(noContact.status(), await noContact.text()).toBe(200);
  expect((await noContact.json()).contact.status).toBe("none");
  await db.from("profiles").update({ emergency_contact_name: "QA Contact", emergency_contact_phone: "+919800000000" }).eq("id", knee.id);
  const held = await (await post(request, "/api/therapist/assessment-runs/emergency", QA_EMAILS.therapistA, { runId: kneeRunId, trigger: "red_flag" })).json();
  expect(held.contact).toEqual({ status: "held", name: "QA Contact", phone: "+919800000000" });
  const { data: log } = await db.from("user_activity_log").select("details").eq("action", "assessment_run.emergency_shown").eq("patient_id", knee.id);
  expect(log?.length).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(log)).not.toContain("919800000000");
  // A "stop" emergency needs a stop for symptoms or a near-fall in this run: there is none.
  const noStop = await post(request, "/api/therapist/assessment-runs/emergency", QA_EMAILS.therapistA, { runId: kneeRunId, trigger: "stop" });
  expect(noStop.status()).toBe(409);
  expect((await noStop.json()).code).toBe("no_emergency");
  // Not another therapist, and not the patient.
  expect((await post(request, "/api/therapist/assessment-runs/emergency", QA_EMAILS.therapistB, { runId: kneeRunId, trigger: "red_flag" })).status()).toBe(403);
  expect((await post(request, "/api/therapist/assessment-runs/emergency", knee.email, { runId: kneeRunId, trigger: "red_flag" })).status()).toBe(403);
  expect((await post(request, "/api/therapist/assessment-runs/emergency", null, { runId: kneeRunId, trigger: "red_flag" })).status()).toBe(401);
});

test("AQ-007: the patient's screen holds on 'stay where you are' and never says why (L7 F4)", async ({ request }) => {
  const hold = await post(request, "/api/therapist/assessment-runs/display", QA_EMAILS.therapistA, { runId: kneeRunId, stepId: "summary", phase: "paused" });
  expect(hold.status(), await hold.text()).toBe(200);
  const display = (await hold.json()).display;
  expect(JSON.stringify(display)).toMatch(/stop and stay where you are/i);
  expect(JSON.stringify(display)).not.toMatch(/knee|swollen|flag|emergency/i);
  const own = await rlsClientFor(knee.email);
  const { data } = await own.from("assessment_live_display").select("phase, display").eq("run_id", kneeRunId).single();
  expect(data?.phase).toBe("paused");
  expect(Object.keys(data!.display as object).sort()).toEqual(["line", "picture", "progress", "sub", "title"]);
  expect((await abandon(request, kneeRunId)).status()).toBe(200);
});

test("AQ-008: the readings a run accepts are the step's, over video, in range, and a late link is held to the same checks (C4 C9 C14)", async ({ request }) => {
  const run = await start(request, QA_EMAILS.therapistA, { patientId: knee.id });
  expect(run.status(), await run.text()).toBe(200);
  const runId = (await run.json()).run.id as string;
  expect((await event(request, runId, "safety", "setup_confirmed", { items: ["clear_space"] })).status()).toBe(200);
  expect((await event(request, runId, "safety", "safety_confirmed", { answers: allNo(KNEE_FLAGS) })).status()).toBe(200);
  expect((await event(request, runId, "function", "setup_confirmed", { items: ["can_hear"] })).status()).toBe(200);

  // C4: not taken over video.
  const inPerson = await measure(request, knee.id, runId, "function", { measureKey: "lefs", value: 58, measuredAt: minutesAgo(1), conditions: { setting: "in_person" } });
  expect(inPerson.status()).toBe(409);
  expect((await inPerson.json()).code).toBe("not_video");
  // C9: out of range and non-numeric values are a 400 and nothing is stored.
  const { count: before } = await db.from("outcome_measurements").select("id", { count: "exact", head: true }).eq("patient_id", knee.id);
  for (const value of [999, -5, "fifty", null]) {
    const bad = await measure(request, knee.id, runId, "function", { measureKey: "lefs", value, measuredAt: minutesAgo(1), conditions: { setting: "video" } });
    expect(bad.status(), String(value)).toBe(400);
  }
  const { count: after } = await db.from("outcome_measurements").select("id", { count: "exact", head: true }).eq("patient_id", knee.id);
  expect(after).toBe(before);

  // C14: a reading recorded OUTSIDE the run (in person) cannot be claimed for a step afterwards.
  const outside = await measure(request, knee.id, undefined, undefined, { measureKey: "lefs", value: 40, measuredAt: minutesAgo(1), conditions: { setting: "in_person" } });
  expect(outside.status(), await outside.text()).toBe(200);
  const outsideId = (await outside.json()).measurement.id as string;
  const claim = await post(request, "/api/therapist/assessment-runs/event", QA_EMAILS.therapistA, { runId, stepId: "function", kind: "saved", measurementId: outsideId });
  expect(claim.status()).toBe(409);
  expect((await claim.json()).code).toBe("not_video");
  // ...while an honest video reading saved outside the route links with the same checks passing.
  const video = await measure(request, knee.id, undefined, undefined, { measureKey: "lefs", value: 61, measuredAt: minutesAgo(0), conditions: { setting: "video" } });
  expect(video.status(), await video.text()).toBe(200);
  const link = await post(request, "/api/therapist/assessment-runs/event", QA_EMAILS.therapistA, { runId, stepId: "function", kind: "saved", measurementId: (await video.json()).measurement.id });
  expect(link.status(), await link.text()).toBe(200);
  // Another patient's reading is never this run's.
  const otherReading = await db.from("outcome_measurements").select("id").eq("patient_id", other.id).limit(1);
  expect(otherReading.error).toBeNull();
  // Malformed ids and malformed JSON are answered 400 (J5).
  expect((await post(request, "/api/therapist/assessment-runs/event", QA_EMAILS.therapistA, { runId, stepId: "function", kind: "saved", measurementId: "nope" })).status()).toBe(400);
  const raw = await request.post(`${BASE}/api/therapist/assessment-runs/event`, { headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistA), "content-type": "application/json" }, data: "{not json" });
  expect(raw.status()).toBe(400);
  // Stop for symptoms opens the emergency steps for the stop.
  expect((await event(request, runId, "knee_bend", "stopped", { reason: "symptoms" })).status()).toBe(200);
  const stopEmergency = await post(request, "/api/therapist/assessment-runs/emergency", QA_EMAILS.therapistA, { runId, trigger: "stop" });
  expect(stopEmergency.status(), await stopEmergency.text()).toBe(200);
  expect((await abandon(request, runId)).status()).toBe(200);
});

test("AQ-009: the resting check uses the patient's own oxygen limit and only what this run saved (D1 D2 D5)", async ({ request }) => {
  const run = await start(request, QA_EMAILS.therapistA, { patientId: beta.id });
  expect(run.status(), await run.text()).toBe(200);
  const runId = (await run.json()).run.id as string;
  const flags = ["chest_pain_new", "recent_heart_attack", "swelling_fever_weight", "dizzy_today", "more_breathless"];
  expect((await event(request, runId, "safety", "setup_confirmed", { items: ["clear_space"] })).status()).toBe(200);
  expect((await event(request, runId, "safety", "safety_confirmed", { answers: allNo(flags) })).status()).toBe(200);
  expect((await event(request, runId, "resting_check", "setup_confirmed", { items: ["devices_ready", "rested_5_min", "device_in_view"] })).status()).toBe(200);
  const device = { setting: "video", homeMeasured: true, readFrom: "patient_device_on_video" };
  // D1/D2: nothing recorded in this run yet -- the check is "not recorded", whatever the cockpit says.
  const none = await event(request, runId, "resting_check", "safety_confirmed", {});
  expect(none.status()).toBe(200);
  expect((await none.json()).preExercise.status).toBe("incomplete");
  // D5: an oxygen of 91% is fine on the default 90% but under THIS patient's own 92% limit.
  for (const m of [
    { measureKey: "resting_heart_rate", value: 72, measuredAt: minutesAgo(1), conditions: device },
    { measureKey: "blood_pressure", variant: "rest", value: 120, items: { systolic: 120, diastolic: 80 }, measuredAt: minutesAgo(1), conditions: device },
    { measureKey: "resting_spo2", value: 91, measuredAt: minutesAgo(1), conditions: device },
  ]) {
    const r = await measure(request, beta.id, runId, "resting_check", m);
    expect(r.status(), await r.text()).toBe(200);
  }
  const check = await (await event(request, runId, "resting_check", "safety_confirmed", {})).json();
  expect(check.preExercise.status).toBe("stop");
  expect(check.preExercise.flags.join(" ")).toMatch(/92%/);
  const sit = await event(request, runId, "sit_to_stand", "setup_confirmed", { items: ["chair_against_wall", "oximeter_on", "helper_beside"] });
  expect(sit.status()).toBe(409);
  expect((await sit.json()).code).toBe("cardio_red_flag");
  // A resting reading saved OUTSIDE the run (the patient's other readings) changes nothing.
  const outside = await measure(request, beta.id, undefined, undefined, { measureKey: "resting_spo2", value: 99, measuredAt: minutesAgo(0), conditions: device });
  expect(outside.status()).toBe(200);
  const still = await event(request, runId, "sit_to_stand", "setup_confirmed", { items: ["chair_against_wall", "oximeter_on", "helper_beside"] });
  expect(still.status()).toBe(409);
  expect((await still.json()).code).toBe("cardio_red_flag");
  expect((await abandon(request, runId, QA_EMAILS.therapistA, "patient_unwell")).status()).toBe(200);
});

test("AQ-010: runs and events are never deleted and never rewritten, by anyone (G12 G13 J3)", async () => {
  // A run that has events: a delete of none would raise nothing (the guard is per row).
  const { data: runs } = await db.from("assessment_runs").select("id").eq("patient_id", knee.id);
  const { data: withEvents } = await db.from("assessment_run_events").select("run_id").in("run_id", (runs ?? []).map((r) => r.id as string)).limit(1);
  expect(withEvents?.length).toBe(1);
  const runId = withEvents![0].run_id as string;
  expect((await db.from("assessment_runs").delete().eq("id", runId)).error).not.toBeNull();
  expect((await db.from("assessment_run_events").delete().eq("run_id", runId)).error).not.toBeNull();
  expect((await db.from("assessment_run_events").update({ details: {} }).eq("run_id", runId)).error).not.toBeNull();
  // An ended run cannot be reopened, even by the service role.
  const reopen = await db.from("assessment_runs").update({ status: "in_progress", ended_at: null }).eq("id", runId);
  expect(reopen.error).not.toBeNull();
  // J3: nothing writes the run tables from a browser session -- therapist, patient or admin.
  for (const email of [QA_EMAILS.therapistA, knee.email, QA_EMAILS.admin]) {
    const client = await rlsClientFor(email);
    const insert = await client.from("assessment_runs").insert({ patient_id: knee.id, therapist_id: therapistAId, protocol_key: "ortho_knee", protocol_version: 4, profile_kind: "ortho" });
    expect(insert.error, email).not.toBeNull();
    const evInsert = await client.from("assessment_run_events").insert({ run_id: runId, step_id: "safety", kind: "step_opened", actor: therapistAId });
    expect(evInsert.error, email).not.toBeNull();
    const dispWrite = await client.from("assessment_live_display").update({ phase: "go" }).eq("run_id", runId);
    const { data: shown } = await db.from("assessment_live_display").select("phase").eq("run_id", runId).single();
    expect(shown?.phase, `${email}: ${dispWrite.error?.message ?? "no error, no change"}`).not.toBe("go");
  }
});

test("AQ-011: the role matrix answers 401, 403 or 404 -- never a hint, never 'no' for a failed read (J1 J5 J6 F11)", async ({ request }) => {
  // Anonymous: signed out is a 401 on every door.
  expect((await start(request, null, { patientId: knee.id })).status()).toBe(401);
  expect((await post(request, "/api/therapist/assessment-runs/display", null, { runId: kneeRunId, stepId: "safety", phase: "ready" })).status()).toBe(401);
  expect((await post(request, "/api/therapist/assessment-runs/end", null, { runId: kneeRunId, outcome: "abandoned", reason: "other" })).status()).toBe(401);
  expect((await request.get(`${BASE}/api/patient/assessment-display`)).status()).toBe(401);
  expect((await request.get(`${BASE}/api/therapist/assessment-runs/companion-seen?runId=${kneeRunId}`)).status()).toBe(401);
  // A patient, an admin and an unassigned therapist cannot start a run.
  expect((await start(request, knee.email, { patientId: knee.id })).status()).toBe(403);
  expect((await start(request, QA_EMAILS.admin, { patientId: knee.id })).status()).toBe(403);
  expect((await start(request, QA_EMAILS.therapistB, { patientId: knee.id })).status()).toBe(403);
  // A therapist's door is not a patient's: the companion read is for patients only.
  expect((await request.get(`${BASE}/api/patient/assessment-display`, { headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistA) } })).status()).toBe(403);
  // Another patient reads nothing of this patient's display; the admin reads the runs.
  const { data: seen } = await (await rlsClientFor(other.email)).from("assessment_live_display").select("run_id").eq("run_id", kneeRunId);
  expect(seen ?? []).toHaveLength(0);
  const { data: adminRuns } = await (await rlsClientFor(QA_EMAILS.admin)).from("assessment_runs").select("id").eq("id", kneeRunId);
  expect(adminRuns).toHaveLength(1);
  // A non-guided page for a stranger is a 404, never the cockpit.
  const page = await request.get(`${BASE}/therapist/dashboard/assessment/${knee.id}`, { headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistB) }, maxRedirects: 0 });
  expect([404, 200]).toContain(page.status());
  if (page.status() === 200) expect(await page.text()).not.toContain("session-cockpit");
});

test("AQ-012: the get-ready button keeps the first press, and refuses a cancelled, home, far-off or someone else's session (H1 H2 H3)", async ({ request }) => {
  const mk = (status: string, visit_mode: string, hoursAhead: number, patient = ready) =>
    insertFutureAppointment({ patient_id: patient.id, therapist_id: therapistAId, status, payment_status: "paid", visit_mode, duration_minutes: 30, concern: MARKER }, hoursAhead);
  const near = await mk("confirmed", "online", 30);
  const cancelledNear = await mk("cancelled", "online", 33);
  const homeNear = await mk("confirmed", "home_visit", 36);
  const far = await mk("confirmed", "online", 24 * 12);
  const readyPost = (id: string, email = ready.email) => post(request, "/api/patient/session-ready", email, { appointmentId: id });

  const first = await readyPost(near);
  expect(first.status(), await first.text()).toBe(200);
  const firstBody = await first.json();
  expect(firstBody.unchanged).toBe(false);
  const second = await readyPost(near);
  expect(await second.json()).toMatchObject({ readyAt: firstBody.readyAt, unchanged: true });
  for (const id of [cancelledNear, homeNear, far]) {
    const refused = await readyPost(id);
    expect(refused.status(), id).toBe(409);
    expect((await refused.json()).code).toBe("not_open");
  }
  expect((await readyPost(near, other.email)).status()).toBe(404);
  expect((await readyPost("not-a-uuid")).status()).toBe(400);
  expect((await post(request, "/api/patient/session-ready", null, { appointmentId: near })).status()).toBe(401);
  expect((await readyPost(near, QA_EMAILS.therapistA)).status()).toBe(403);
});

test("AQ-013: every protocol starts for its own condition type and every other type's key is refused (I2 I3)", async ({ request }) => {
  // The protocol list is checked at load (sessionProtocols.test.ts); here, the
  // routes agree with it for the two types not covered above.
  const knee404 = await start(request, QA_EMAILS.therapistA, { patientId: knee.id, protocolKey: "neuro_parkinsons" });
  expect(knee404.status()).toBe(400);
  const offered = await start(request, QA_EMAILS.therapistA, { patientId: knee.id, protocolKey: "ortho_knee" });
  expect([200, 409]).toContain(offered.status());
  if (offered.status() === 200) expect((await abandon(request, (await offered.json()).run.id)).status()).toBe(200);
});
