// The guided video assessment's two screens (Health Profile redesign, phase
// 7b): the therapist's session cockpit at /therapist/dashboard/assessment/
// [patientId] and the patient's display-only companion at
// /patient/dashboard/session. The routes under them were phase 7a's
// (assessment-run.spec.ts); this drives the screens.
//
// Fixtures: one throwaway orthopaedic patient of its own with one completed
// video session with QA Therapist A (a session that has been delivered counts
// as started). QA Therapist B has no relationship to the patient.
//
// What is asserted: the chart offers the door and the cockpit opens on the
// safety step with the step bar, the card (script, set-up, helper rule) and
// exactly three actions; Save and next stays disabled until the set-up is
// ticked and every safety question answered, and says what is missing; a step
// after the safety check is shut until it is answered; Stop test writes a
// stopped event and saves nothing; the patient's screen is a calm waiting
// state with no run, then shows only the step counter, the step name and one
// patient-safe line with nothing to press; neither screen scrolls sideways at
// 390 px and the three actions stay on screen; an unassigned therapist gets a
// 404, never the screen.
//
// Run events are append-only and a run is never deleted (triggers), so the
// rows this writes stay -- disposable projects only. The cleanup ends the run
// so the patient is not left with one in progress.
//
// WRITTEN, NOT RUN in the phase that added it (no test project was reachable).
import { test, expect, type Page } from "@playwright/test";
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
  waitForSplashToClear,
} from "./helpers";

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only run events; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const db = adminClient();
const SEEN = { timeout: 60_000 };
const MARKER = "E2E assessment cockpit";
let patient: { id: string; email: string; name: string } | undefined;
let runId = "";

async function asTherapist(page: Page) {
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
}

async function cockpit(page: Page) {
  await asTherapist(page);
  await page.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
}

test.beforeAll(async () => {
  const therapistAId = await profileIdFor(db, QA_EMAILS.therapistA);
  patient = await createFixtureAccount("Assessment Cockpit");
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
});

test.afterAll(async ({ request }) => {
  if (runId) {
    await request.post(`${BASE}/api/therapist/assessment-runs/end`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistA), "content-type": "application/json" },
      data: { runId, outcome: "abandoned", reason: "other" },
    });
  }
  await deleteFixtureAccount(patient?.id);
});

test("AC-001: with no run the patient's screen waits calmly and has nothing but a way back", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies(await browserCookiesFor(patient!.email));
  const page = await context.newPage();
  await page.goto(`${BASE}/patient/dashboard/session`);
  const waiting = page.getByTestId("companion-waiting");
  await expect(waiting).toBeVisible(SEEN);
  // Two lines (P4): who will start, and keep the call open.
  await expect(waiting).toContainText("Your physiotherapist will start soon");
  // For the patient whose video call is on their phone: do not close it.
  await expect(page.getByTestId("companion-keep-call")).toHaveText("Keep your video call open.");
  // No result, no clinic word, nothing to press but the language and the way
  // back to the dashboard.
  await expect(page.getByTestId("companion").getByRole("button")).toHaveCount(1);
  await page.getByTestId("companion-language").click();
  await expect(waiting.locator("[lang=hi]").first()).toBeVisible();
  await expect(waiting).toContainText("Your physiotherapist will start soon"); // the English stays under it
  await expect(page.getByTestId("companion").getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Back to your dashboard" })).toBeVisible();
  await context.close();
});

test("AC-002: the chart offers Start guided check, and the cockpit opens on the safety step with three actions", async ({ page }) => {
  await asTherapist(page);
  await page.goto(`${BASE}/therapist/dashboard/health-profile/${patient!.id}`);
  await page.getByTestId("chart-start-guided-assessment").click(SEEN);
  await expect(page).toHaveURL(new RegExp(`/therapist/dashboard/assessment/${patient!.id}`));

  // The start panel (T6): the assessment chosen for the condition, the
  // optional patient screen folded under the one big button.
  await expect(page.getByTestId("start-protocol")).toContainText("Knee pain", SEEN);
  await expect(page.getByTestId("share-screen-step")).not.toHaveAttribute("open", /.*/);
  await page.getByRole("button", { name: "Start guided check" }).click(SEEN);
  await expect(page.getByTestId("session-cockpit")).toBeVisible(SEEN);

  // One safety strip (T3), and one line about the patient's screen (T4) with
  // its manual controls folded away: the screen follows the test by itself (T2).
  await expect(page.getByTestId("safety-strip")).toContainText("Safety questions not asked yet");
  await expect(page.getByTestId("safety-strip")).toContainText("Stop at once if");
  await expect(page.getByTestId("bar-screen-status")).toBeVisible();
  await expect(page.getByTestId("patient-screen-controls")).toHaveCount(0);
  await page.getByTestId("patient-screen-toggle").click();
  await expect(page.getByTestId("patient-screen-controls").getByRole("button", { name: "Get ready" })).toBeVisible();
  await page.getByTestId("patient-screen-toggle").click();

  // The steps across the top: nine - the knee's own tests, less the walk
  // that needs a 14-metre path, plus the suggested step-down test ticked for
  // you on the start panel ("Today's tests") - the summary eighth and Home
  // exercises last (version 4: taught now or later, after the check), the
  // first the current one.
  const steps = page.getByTestId("step-bar").getByRole("button");
  await expect(steps).toHaveCount(9);
  await expect(steps.nth(6)).toContainText("Step down");
  await expect(steps.nth(7)).toContainText("Summary");
  await expect(steps.nth(8)).toContainText("Home exercises");
  await expect(steps.first()).toHaveAttribute("aria-current", "step");

  // The card: where we are, what to say, the set-up, the helper rule only where it applies.
  await expect(page.getByTestId("step-card")).toContainText("Step 1 of 9");
  await expect(page.getByTestId("step-title")).toHaveText("Safety check");
  await expect(page.getByTestId("step-script")).not.toBeEmpty();
  await expect(page.getByTestId("step-card").getByRole("checkbox").first()).toBeVisible();
  await expect(page.getByTestId("helper-warning")).toHaveCount(0);

  // Exactly three actions, always the same.
  const bar = page.getByRole("group", { name: "Step actions" });
  await expect(bar.getByRole("button")).toHaveCount(3);
  await expect(bar.getByRole("button", { name: "Stop test" })).toBeEnabled();
  await expect(bar.getByRole("button", { name: "Skip" })).toBeDisabled(); // the safety check cannot be skipped
  // ... and the reason is on the page and attached to the button, not only a hover title.
  await expect(page.getByTestId("action-skip-reason")).toHaveText("This step cannot be skipped.");
  await expect(bar.getByRole("button", { name: "Skip" })).toHaveAccessibleDescription("This step cannot be skipped.");
  await expect(bar.getByRole("button", { name: "Save and next" })).toBeDisabled();

  const run = await db.from("assessment_runs").select("id, status, protocol_key").eq("patient_id", patient!.id).eq("status", "in_progress").single();
  expect(run.data?.protocol_key).toBe("ortho_knee");
  runId = run.data!.id as string;
});

test("AC-003: Save and next stays disabled until the set-up is ticked and every safety question answered, and says what is missing", async ({ page }) => {
  await cockpit(page);
  const save = page.getByTestId("action-save");
  const note = page.getByTestId("action-note");
  await expect(save).toBeDisabled(SEEN);
  await expect(note).toContainText(/set-up/i);

  // The next step is shut until the safety questions are answered.
  await expect(page.getByTestId("step-pain")).toBeDisabled();

  // Tick by clicking: once the last item is ticked the set-up list folds away
  // to "N/N set up" with an Edit button, so a check() re-reading the state of
  // a box that is no longer there waited for ever.
  await waitForSplashToClear(page);
  const unticked = page.getByTestId("step-card").getByRole("checkbox", { checked: false });
  while ((await unticked.count()) > 0) await unticked.first().click();
  await expect(page.getByTestId("setup-edit")).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(note).toContainText(/safety question/i);

  const questions = page.locator("[data-testid^=flag-]").filter({ has: page.getByRole("button", { name: "No" }) });
  const count = await questions.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await questions.nth(i).getByRole("button", { name: "No" }).click();
  await expect(save).toBeEnabled();
  await expect(note).toContainText("Nothing is saved until you save");
});

test("AC-004: Stop test saves nothing and writes only a stopped event", async ({ page }) => {
  await cockpit(page);
  const questions = page.locator("[data-testid^=flag-]").filter({ has: page.getByRole("button", { name: "No" }) });
  for (let i = 0; i < (await questions.count()); i++) await questions.nth(i).getByRole("button", { name: "No" }).click();

  await page.getByTestId("action-stop").click();
  // A false start is the timer's Redo (T5), so Stop test does not offer it.
  await expect(page.getByRole("dialog").getByRole("button", { name: "Started again" })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "The patient asked to stop" }).click();
  await expect(page.getByTestId("cockpit-notice")).toContainText("Nothing from that attempt was kept", SEEN);
  // The answers are thrown away with it.
  await expect(page.getByTestId("action-save")).toBeDisabled();

  // Stop test is an emergency stop: the notice shows at once and the stopped
  // event is written after the reason dialog, so wait for the row.
  const kindsNow = async () =>
    ((await db.from("assessment_run_events").select("kind").eq("run_id", runId)).data ?? []).map((e) => e.kind as string);
  await expect.poll(kindsNow, SEEN).toContain("stopped");
  const kinds = await kindsNow();
  expect(kinds).not.toContain("saved");
  expect(kinds).not.toContain("safety_confirmed");
  const readings = await db.from("outcome_measurements").select("id").eq("patient_id", patient!.id);
  expect(readings.data ?? []).toHaveLength(0);
});

test("AC-005: the patient's screen shows only the step counter, its name and one patient-safe line, nothing to press, and a way back above it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies(await browserCookiesFor(patient!.email));
  const page = await context.newPage();
  await page.goto(`${BASE}/patient/dashboard/session`);
  const live = page.getByRole("main").getByTestId("companion-live");
  await expect(live).toBeVisible(SEEN);
  await expect(page.getByTestId("companion-step")).toContainText("Step 1 of 9");
  await expect(page.getByTestId("companion-step")).toContainText("Safety check");
  await expect(page.getByTestId("companion-line")).not.toBeEmpty();

  // Display only: no button, link, field or form on the live screen.
  await expect(live.getByRole("button")).toHaveCount(0);
  await expect(live.getByRole("link")).toHaveCount(0);
  await expect(live.locator("input, select, textarea, form")).toHaveCount(0);
  // The way back sits above the live area, so the patient is never stuck here.
  const back = page.getByTestId("companion-back");
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute("href", "/patient/dashboard");
  await expect(page.getByTestId("companion").getByRole("link")).toHaveCount(1);

  // In Hindi the same line is read in Hindi, with its English under it.
  const english = await page.getByTestId("companion-line").innerText();
  await page.getByTestId("companion-language").click();
  await expect(page.getByTestId("companion-line").locator("[lang=hi]")).toBeVisible();
  await expect(page.getByTestId("companion-line")).toContainText(english);
  await page.getByTestId("companion-language").click();
  await expect(page.getByTestId("companion-line")).toHaveText(english);

  // Between steps the picture rests with them; it is still, so there is nothing to pause.
  await expect(live.getByRole("img", { name: "Sitting back on a chair, hands on the lap, resting" })).toBeVisible();
  await expect(page.getByTestId("companion-pause")).toHaveCount(0);

  // Patient-safe words only: no result, no clinic word, no back-office path.
  const text = (await page.getByTestId("companion").innerText()).toLowerCase();
  for (const word of ["triage", "specialty", "red flag", "lefs", "score", "admin", "protocol", "ortho"]) expect(text).not.toContain(word);
  await context.close();
});

test("AC-005b: while a check is live every patient screen shows the live check banner, and the second-device help sits on the check itself", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await context.addCookies(await browserCookiesFor(patient!.email));
  const page = await context.newPage();
  await page.goto(`${BASE}/patient/dashboard`);
  // In the page itself: while it streams in, a hidden second copy sits outside <main>.
  const bar = page.getByRole("main").getByTestId("guided-check-bar");
  await expect(bar).toBeVisible(SEEN);
  // One banner: it is live, the step the physiotherapist is on, and View.
  await expect(page.getByTestId("guided-check-link")).toContainText("Your guided check is live");
  await expect(page.getByTestId("guided-check-step")).toContainText("of 9");
  // Started from the chart, not a session: no end time to show.
  await expect(page.getByTestId("guided-check-ends")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  // The banner opens the companion screen, where the help is folded on a phone.
  await page.getByTestId("guided-check-link").click();
  await expect(page).toHaveURL(/\/patient\/dashboard\/session/);
  await expect(page.getByTestId("guided-check-help")).toBeHidden();
  await page.getByText("Use a bigger screen").click();
  await expect(page.getByTestId("guided-check-help")).toHaveText(
    "Open this on a laptop, tablet or TV and keep your video call on your phone. Only one device? That's fine \u2014 your physiotherapist will talk you through it."
  );
  // A short link to type on the other device, and the same as a QR code.
  await expect(page.getByTestId("guided-check-short-link")).toHaveText(/\/screen$/);
  const qr = page.getByTestId("guided-check-qr").getByRole("img");
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("aria-label", /QR code for .*\/screen/);
  // 16px on the sentence, and the page does not scroll sideways.
  const px = await page.getByTestId("guided-check-help").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(px).toBeGreaterThanOrEqual(16);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await context.close();
});

test("AC-006: neither screen scrolls sideways at 390 px and the three actions stay on screen", async ({ browser }) => {
  const therapist = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await therapist.addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  const t = await therapist.newPage();
  await t.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
  await expect(t.getByTestId("session-cockpit")).toBeVisible(SEEN);
  const overflow = await t.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  for (const name of ["Stop test", "Skip", "Save and next"]) {
    const box = await t.getByRole("group", { name: "Step actions" }).getByRole("button", { name }).boundingBox();
    expect(box, name).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await therapist.close();

  const patientCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await patientCtx.addCookies(await browserCookiesFor(patient!.email));
  const p = await patientCtx.newPage();
  await p.goto(`${BASE}/patient/dashboard/session`);
  await expect(p.getByRole("main").getByTestId("companion-live")).toBeVisible(SEEN);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await patientCtx.close();
});

test("AC-008: on a phone, what was saved is said in the action bar, with nothing over Stop test or Save", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  const page = await context.newPage();
  await page.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
  await expect(page.getByTestId("session-cockpit")).toBeVisible(SEEN);
  await waitForSplashToClear(page);
  const unticked = page.getByTestId("step-card").getByRole("checkbox", { checked: false });
  while ((await unticked.count()) > 0) await unticked.first().click();
  const questions = page.locator("[data-testid^=flag-]").filter({ has: page.getByRole("button", { name: "No" }) });
  for (let i = 0; i < (await questions.count()); i++) await questions.nth(i).getByRole("button", { name: "No" }).click();
  await page.getByTestId("action-save").click();
  await expect(page.getByTestId("action-saved")).toContainText("Safety check saved", SEEN);
  await expect(page.getByTestId("step-title")).toHaveText("Pain score");
  // The buttons themselves are what a tap reaches, not something laid over them.
  for (const id of ["action-stop", "action-save"]) {
    const onTop = await page.getByTestId(id).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    expect(onTop, id).toBe(true);
  }
  await context.close();
});

test("AC-007: a therapist with no relationship to the patient gets a 404, never the screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies(await browserCookiesFor(QA_EMAILS.therapistB));
  const page = await context.newPage();
  const response = await page.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByTestId("session-cockpit")).toHaveCount(0);
  await context.close();
});

// A patient with a session on right now, whose body-map question was skipped:
// the area comes from the main problem, and a check started from the chart
// belongs to that session.
test.describe("a check started from the chart during a session", () => {
  let hip: { id: string; email: string; name: string } | undefined;
  let hipRun = "";
  let appointmentId = "";

  test.beforeAll(async () => {
    const therapistAId = await profileIdFor(db, QA_EMAILS.therapistA);
    hip = await createFixtureAccount("Cockpit Live Session");
    const { error } = await db
      .from("patient_condition_profiles")
      .insert({ patient_id: hip.id, specialty: "ortho", status: "active", data: { chief_complaint: "Left hip pain when I walk" } });
    expect(error, error?.message).toBeNull();
    const { data, error: apptError } = await db
      .from("appointments")
      .insert({
        patient_id: hip.id,
        therapist_id: therapistAId,
        status: "confirmed",
        payment_status: "paid",
        visit_mode: "online",
        duration_minutes: 30,
        concern: MARKER,
        slot_time: new Date(Date.now() - 2 * 60_000).toISOString(),
      })
      .select("id")
      .single();
    expect(apptError, apptError?.message).toBeNull();
    appointmentId = data!.id as string;
  });

  test.afterAll(async ({ request }) => {
    if (hipRun) {
      await request.post(`${BASE}/api/therapist/assessment-runs/end`, {
        headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistA), "content-type": "application/json" },
        data: { runId: hipRun, outcome: "abandoned", reason: "other" },
      });
    }
    await deleteFixtureAccount(hip?.id);
  });

  test("AC-009: it is the check for their main problem, filed to that session, and a range step takes a second reading", async ({ page }) => {
    await asTherapist(page);
    // No ?appointment= in the address: the chart's own door has none.
    await page.goto(`${BASE}/therapist/dashboard/assessment/${hip!.id}`);
    await expect(page.getByTestId("start-protocol")).toContainText("Hip pain", SEEN);
    await waitForSplashToClear(page);
    await page.getByRole("button", { name: "Start guided check" }).click(SEEN);
    await expect(page.getByTestId("session-cockpit")).toBeVisible(SEEN);
    const { data: run } = await db.from("assessment_runs").select("id, appointment_id").eq("patient_id", hip!.id).single();
    hipRun = run!.id as string;
    expect(run!.appointment_id).toBe(appointmentId);

    const card = page.getByTestId("step-card");
    const title = page.getByTestId("step-title");
    const tick = async () => {
      const open = card.getByRole("checkbox", { checked: false });
      while ((await open.count()) > 0) await open.first().click();
    };
    await tick();
    const questions = page.locator("[data-testid^=flag-]").filter({ has: page.getByRole("button", { name: "No" }) });
    for (let i = 0; i < (await questions.count()); i++) await questions.nth(i).getByRole("button", { name: "No" }).click();
    await page.getByTestId("action-save").click();
    await expect(title).toHaveText("Pain score", SEEN);
    // Straight to the range step.
    await page.getByTestId("step-bar").getByRole("button", { name: /How far/ }).click();
    await expect(title).toHaveText("How far the hip moves", SEEN);
    await tick();

    // Only this step's movements: another one's reading would be refused.
    const movement = card.getByLabel("Which movement?");
    const offered = (await movement.locator("option").allInnerTexts()).filter((o) => o !== "Choose");
    expect(offered.length).toBe(4);
    for (const o of offered) expect(o).toMatch(/hip/i);

    const enter = async (side: "Left" | "Right", degrees: string) => {
      const change = page.getByTestId("settled-choices").getByRole("button");
      if (await change.isVisible().catch(() => false)) await change.click();
      await movement.selectOption({ index: 1 });
      await card.getByText("Active", { exact: true }).first().click();
      await card.getByText(side, { exact: true }).first().click();
      await card.locator("input[type=number]").first().fill(degrees);
    };
    await enter("Left", "80");
    await expect(page.getByTestId("action-save-another")).toHaveText("Save, then another movement or side");
    await page.getByTestId("action-save-another").click();
    await expect(page.getByTestId("action-saved")).toContainText("Reading saved", SEEN);
    // Still here, cleared for the other hip.
    await expect(title).toHaveText("How far the hip moves");
    await enter("Right", "110");
    await page.getByTestId("action-save").click();
    await expect(title).not.toHaveText("How far the hip moves", SEEN);
    const { data: readings } = await db.from("outcome_measurements").select("side, value").eq("patient_id", hip!.id).order("value");
    expect(readings).toEqual([
      { side: "left", value: 80 },
      { side: "right", value: 110 },
    ]);
  });
});
