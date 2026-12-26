// Measuring with the patient's camera during a guided check
// (docs/rules/clinical.md "Measuring with the patient's camera"): the
// physiotherapist asks the patient's screen to measure one movement, the
// patient's device works it out and sends back one number, and the cockpit
// shows it for the physiotherapist to use or ignore.
//
// Driven at the API for the channel and its refusals (assessment_camera_measure,
// the two camera routes), and on the patient's screen for the panel: the
// notice shown once, "Not now", and the phone whose camera the video call
// already holds (getUserMedia is stubbed to answer NotReadableError, so no
// camera and no tracker download is needed).
//
// The cockpit's own "Measure on the call" (docs/rules/clinical.md "Measuring
// on the call") is driven up to the tracker: the browser's tab picker is
// stubbed, and the tracker's model is refused, because the gate's browser
// reaches no outside host. The lines, the held number and the patient view
// were checked by hand in a real browser on a real captured tab.
//
// Fixtures: one throwaway orthopaedic patient (knee) with one completed video
// session with QA Therapist A. Run events are append-only, so the rows stay --
// disposable projects only; the cleanup ends the run.
import { test, expect, type APIRequestContext, type Browser } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  insertPastFixtureAppointment,
  profileIdFor,
  rlsClientFor,
} from "./helpers";

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only run events; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);
test.describe.configure({ mode: "serial", timeout: 120_000 });

const db = adminClient();
const SEEN = { timeout: 60_000 };
const MARKER = "E2E camera measure";
const KNEE_RED_FLAGS = ["chest_pain_or_breathless", "unwell_or_fever", "knee_hot_swollen", "leg_numb_weak", "fall_since_last"];
let patient: { id: string; email: string; name: string } | undefined;
let runId = "";
let requestedAt = "";

async function post(request: APIRequestContext, path: string, email: string, data: unknown) {
  return request.post(`${BASE}${path}`, {
    headers: { cookie: await cookieHeaderFor(email), "content-type": "application/json" },
    data,
  });
}
async function get(request: APIRequestContext, path: string, email: string) {
  return request.get(`${BASE}${path}`, { headers: { cookie: await cookieHeaderFor(email) } });
}
const ask = (request: APIRequestContext, data: Record<string, unknown>, email: string = QA_EMAILS.therapistA) =>
  post(request, "/api/therapist/assessment-runs/camera", email, { runId, ...data });
const show = (request: APIRequestContext, stepId: string) =>
  post(request, "/api/therapist/assessment-runs/display", QA_EMAILS.therapistA, { runId, stepId, phase: "go" });
const patientAsk = async (request: APIRequestContext) => (await (await get(request, "/api/patient/assessment-display/camera", patient!.email)).json()).ask;

test.beforeAll(async ({ request }) => {
  const therapistAId = await profileIdFor(db, QA_EMAILS.therapistA);
  patient = await createFixtureAccount("Camera Measure");
  const { error } = await db
    .from("patient_condition_profiles")
    .insert({ patient_id: patient.id, specialty: "ortho", status: "active", data: { pain_location: "Right knee" } });
  expect(error, error?.message).toBeNull();
  await insertPastFixtureAppointment(db, {
    patient_id: patient.id,
    therapist_id: therapistAId,
    status: "completed",
    payment_status: "paid",
    visit_mode: "online",
    duration_minutes: 30,
    concern: MARKER,
  });
  const start = await post(request, "/api/therapist/assessment-runs/start", QA_EMAILS.therapistA, { patientId: patient.id });
  expect(start.status(), await start.text()).toBe(200);
  runId = (await start.json()).run.id;
  const event = (kind: string, details: unknown) =>
    post(request, "/api/therapist/assessment-runs/event", QA_EMAILS.therapistA, { runId, stepId: "safety", kind, details });
  expect((await event("setup_confirmed", { items: ["clear_space"] })).status()).toBe(200);
  expect((await event("safety_confirmed", { answers: Object.fromEntries(KNEE_RED_FLAGS.map((id) => [id, false])) })).status()).toBe(200);
});

test.afterAll(async ({ request }) => {
  if (runId) await post(request, "/api/therapist/assessment-runs/end", QA_EMAILS.therapistA, { runId, outcome: "abandoned", reason: "other" });
  await deleteFixtureAccount(patient?.id);
});

test("CM-001: the cockpit may ask only for what the camera can measure in that step, and only its own run", async ({ request }) => {
  // A step whose movement the camera cannot see, a movement not in the step, a missing side.
  expect((await ask(request, { stepId: "chair_stand", movement: "knee_flexion", side: "right" })).status()).toBe(400);
  expect((await ask(request, { stepId: "knee_bend", movement: "hip_flexion", side: "right" })).status()).toBe(400);
  const noSide = await ask(request, { stepId: "knee_bend", movement: "knee_flexion" });
  expect(noSide.status()).toBe(400);
  expect((await noSide.json()).error).toMatch(/side/i);
  // Another therapist has no door.
  expect((await ask(request, { stepId: "knee_bend", movement: "knee_flexion", side: "right" }, QA_EMAILS.therapistB)).status()).toBeGreaterThanOrEqual(403);

  const ok = await ask(request, { stepId: "knee_bend", movement: "knee_flexion", side: "right" });
  expect(ok.status(), await ok.text()).toBe(200);
  const body = await ok.json();
  expect(body.camera).toMatchObject({ stepId: "knee_bend", movement: "knee_flexion", side: "right", view: "side", reading: null });
  requestedAt = body.camera.requestedAt;
});

test("CM-002: the patient's screen is asked only on that step, and sends one number for that very ask", async ({ request }) => {
  // On another step the screen is asked nothing.
  expect((await show(request, "pain")).status()).toBe(200);
  expect(await patientAsk(request)).toBeNull();

  expect((await show(request, "knee_bend")).status()).toBe(200);
  const asked = await patientAsk(request);
  expect(asked).toMatchObject({ stepId: "knee_bend", movement: "knee_flexion", side: "right", view: "side", requestedAt });
  expect(asked).not.toHaveProperty("reading");

  const send = (data: Record<string, unknown>) => post(request, "/api/patient/assessment-display/camera", patient!.email, { runId, requestedAt, ...data });
  // An older ask, an out-of-range or fractional number, and text are refused.
  expect((await send({ value: 100, requestedAt: "2020-01-01T00:00:00Z" })).status()).toBe(409);
  expect((await send({ value: 500 })).status()).toBe(400);
  expect((await send({ value: 98.5 })).status()).toBe(400);
  expect((await send({ value: "112" })).status()).toBe(400);
  const sent = await send({ value: 112 });
  expect(sent.status(), await sent.text()).toBe(200);

  const read = await (await get(request, `/api/therapist/assessment-runs/camera?runId=${runId}`, QA_EMAILS.therapistA)).json();
  expect(read.known).toBe(true);
  expect(read.camera.reading).toMatchObject({ value: 112 });
  // Another therapist reads nothing for this run.
  const other = await (await get(request, `/api/therapist/assessment-runs/camera?runId=${runId}`, QA_EMAILS.therapistB)).json();
  if (other.known) expect(other.camera).toBeNull();

  // The patient cannot read or write the table from a browser session.
  const own = await rlsClientFor(patient!.email);
  const { data: rows } = await own.from("assessment_camera_measure").select("run_id").eq("run_id", runId);
  expect(rows ?? []).toHaveLength(0);
  // An update is refused or touches nothing; either way the number stands.
  await own.from("assessment_camera_measure").update({ reading_value: 150 }).eq("run_id", runId);
  const { data: after } = await db.from("assessment_camera_measure").select("reading_value").eq("run_id", runId).single();
  expect(after?.reading_value).toBe(112);

  // A new ask clears the old reading.
  const again = await ask(request, { stepId: "knee_bend", movement: "knee_flexion", side: "left" });
  expect(again.status()).toBe(200);
  expect((await again.json()).camera.reading).toBeNull();
});

test("CM-003: the patient's screen explains the camera once, and tells a phone in a call to pause its video", async ({ browser, request }) => {
  const fresh = await ask(request, { stepId: "knee_bend", movement: "knee_flexion", side: "right" });
  expect(fresh.status()).toBe(200);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addCookies(await browserCookiesFor(patient!.email));
  // The video call holds the camera: every request for it fails as a busy device does.
  await context.addInitScript(() => {
    const busy = () => Promise.reject(new DOMException("Could not start video source", "NotReadableError"));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: busy } });
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/patient/dashboard/session`);

  const panel = page.getByTestId("camera-panel");
  await expect(panel).toBeVisible(SEEN);
  await expect(page.getByTestId("camera-notice")).toContainText("The picture stays on this device");
  await expect(page.getByTestId("camera-instruction")).toContainText("Bend your right knee");

  await page.getByTestId("camera-start").click();
  const problem = page.getByTestId("camera-problem");
  await expect(problem).toHaveAttribute("data-kind", "busy");
  await expect(problem).toContainText("Turn your video off in the call");
  // The second-device way round it is offered with it.
  await expect(problem.getByRole("img", { name: /QR code/ })).toBeVisible();
  // No sideways scroll at phone width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await panel.getByRole("button", { name: "Not now" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("main").getByTestId("companion-live")).toBeVisible();

  // The next ask in the same check skips the notice and goes straight to the camera.
  const next = await ask(request, { stepId: "knee_bend", movement: "knee_flexion", side: "left" });
  expect(next.status()).toBe(200);
  await expect(page.getByTestId("camera-problem")).toHaveAttribute("data-kind", "busy", SEEN);
  await expect(page.getByTestId("camera-notice")).toHaveCount(0);
  await context.close();
});

test("CM-004: Stop asking closes the patient's camera", async ({ request }) => {
  expect(await patientAsk(request)).not.toBeNull();
  const stop = await ask(request, { cancel: true });
  expect(stop.status(), await stop.text()).toBe(200);
  expect(await patientAsk(request)).toBeNull();
  const read = await (await get(request, `/api/therapist/assessment-runs/camera?runId=${runId}`, QA_EMAILS.therapistA)).json();
  if (read.known) expect(read.camera).toBeNull();
});

/** The cockpit open on the knee bend, with the browser's tab picker replaced. */
async function kneeBend(browser: Browser, picker: "closed" | "picked" | "none") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await context.addInitScript((how) => {
    const w = window as unknown as { pickedTrack?: MediaStreamTrack };
    const pick = () => {
      if (how === "closed") return Promise.reject(new DOMException("Permission denied by user", "NotAllowedError"));
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")!.fillRect(0, 0, 10, 10);
      const stream = canvas.captureStream();
      w.pickedTrack = stream.getVideoTracks()[0];
      return Promise.resolve(stream);
    };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: how === "none" ? {} : { getDisplayMedia: pick } });
  }, picker);
  const page = await context.newPage();
  await page.route("https://storage.googleapis.com/**", (route) => route.abort());
  await page.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
  await page.getByTestId("step-bar").getByRole("button", { name: /Knee bend/ }).click(SEEN);
  return { context, page };
}

test("CM-005: on a laptop the knee bend and straightening offer one way to measure first, and closing the picker is no fault", async ({ browser }) => {
  const { context, page } = await kneeBend(browser, "closed");
  const start = page.getByTestId("call-measure-start");
  await expect(start).toBeVisible(SEEN);
  // The other two ways are there, folded away under it.
  await expect(page.getByTestId("camera-ask")).toBeHidden();
  await expect(page.getByTestId("measure-from-image")).toBeHidden();
  await page.getByTestId("step-more").locator("summary").first().click();
  await expect(page.getByTestId("camera-ask")).toBeVisible();
  await expect(page.getByTestId("measure-from-image")).toBeVisible();

  // The painful side and Active are already picked, on one line with Change.
  await expect(page.getByTestId("settled-choices")).toContainText("Right side");
  await expect(page.getByTestId("settled-choices")).toContainText("Active");
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByTestId("call-measure")).toHaveAttribute("data-phase", "off");
  await expect(start).toBeEnabled();
  await expect(page.getByTestId("call-measure").getByRole("alert")).toHaveCount(0);

  // Straightening the knee is read the same way; standing up from a chair is not.
  await page.getByTestId("step-bar").getByRole("button", { name: /Straightening/ }).click();
  await expect(start).toBeEnabled();
  await page.getByTestId("step-bar").getByRole("button", { name: /Sit to stand|Chair/ }).click();
  await expect(start).toHaveCount(0);
  await context.close();
});

test("CM-008: the patient view opens a window of its own with this step's words, in Hindi when asked, and closes from the bar", async ({ browser }) => {
  const { context, page } = await kneeBend(browser, "closed");
  const toggle = page.getByTestId("patient-view-toggle");
  await expect(toggle).toHaveText("Show it on the call", SEEN);
  const [view] = await Promise.all([context.waitForEvent("page"), toggle.click()]);
  const shown = view.getByTestId("patient-view");
  await expect(shown).toBeVisible(SEEN);
  await expect(shown).toContainText("Knee bend");
  await expect(shown.getByRole("button")).toHaveCount(0);
  // The step's own movement, moving in that window.
  await expect(shown.locator("[data-picture=heel_slide]")).toHaveAttribute("data-moving", "true");
  await expect(page.getByTestId("bar-screen-status")).toContainText("Patient view");
  // Nothing of the physiotherapist's own screen reaches the patient.
  const words = (await shown.innerText()).toLowerCase();
  for (const word of ["passive", "active", "save", "tick", "degrees", "normal"]) expect(words, word).not.toContain(word);

  await page.getByTestId("patient-view-hindi").click();
  await expect(shown.locator("[lang=hi]").first()).toBeVisible();

  // It follows the check to the next step, in the same window.
  await page.getByTestId("step-bar").getByRole("button", { name: /Sit to stand|Chair/ }).click();
  await expect(shown).not.toContainText("Knee bend");
  await toggle.click();
  await expect.poll(() => view.isClosed()).toBe(true);
  await expect(toggle).toHaveText("Show it on the call");
  await context.close();
});

test("CM-006: when the measuring tool can't load, it says so and lets go of the call's picture", async ({ browser }) => {
  const { context, page } = await kneeBend(browser, "picked");
  await page.getByTestId("call-measure-start").click(SEEN);
  await expect(page.getByTestId("call-measure").getByRole("alert")).toContainText("didn't load", SEEN);
  expect(await page.evaluate(() => (window as unknown as { pickedTrack: MediaStreamTrack }).pickedTrack.readyState)).toBe("ended");
  await context.close();
});

test("CM-007: a browser that can't share a tab offers the patient's camera instead, and no patient view", async ({ browser }) => {
  const { context, page } = await kneeBend(browser, "none");
  await expect(page.getByTestId("camera-ask")).toBeVisible(SEEN);
  await expect(page.getByTestId("call-measure")).toHaveCount(0);
  await expect(page.getByTestId("patient-view-toggle")).toHaveCount(0);
  await page.getByTestId("step-more").locator("summary").first().click();
  await expect(page.getByTestId("measure-from-image")).toBeVisible();
  await context.close();
});
