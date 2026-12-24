// "Check, find, treat" (owner approved Dec 2026; docs/rules/clinical.md):
// the physiotherapist picks today's tests on the start panel, the run keeps
// that list, and the clinic switches tests, exercises and the sternal rule
// on Settings -> Clinical Questions.
//
// Fixtures: one throwaway orthopaedic patient (right knee) of its own with
// one completed video session with QA Therapist A. The admin part writes
// nothing: it reads the control and the route's refusals, and checks the
// stored value did not move.
//
// What is asserted: the start panel shows "Today's tests" as one line with
// the minutes, the suggested step-down test ticked for the knee; Change
// tests lists the tests in groups and unticking one updates the line and
// count, with a way back to the suggested tests; the start route refuses a
// test that is not offered (400 bad_tests) without opening a run; starting
// from the panel stores the ticked list on the run and the cockpit's step
// bar has exactly those tests; Settings -> Clinical Questions shows the
// sternal rule and the switch lists, and update-setting refuses an unknown
// key and an unknown rule.
//
// Run events are append-only and a run is never deleted (triggers), so the
// run part needs a disposable project; the cleanup ends the run.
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
} from "./helpers";
import { openFold } from "./foldHelpers";

test.setTimeout(240_000);

const db = adminClient();
const SEEN = { timeout: 60_000 };
const MARKER = "E2E check find treat";

test.describe("today's tests", () => {
  test.skip(
    process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
    "writes append-only run events; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
  );
  test.describe.configure({ mode: "serial" });

  let patient: { id: string; email: string; name: string } | undefined;
  let runId = "";

  async function startPanel(page: Page) {
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
    await page.goto(`${BASE}/therapist/dashboard/assessment/${patient!.id}`);
    await expect(page.getByTestId("todays-tests")).toBeVisible(SEEN);
  }

  test.beforeAll(async () => {
    const therapistAId = await profileIdFor(db, QA_EMAILS.therapistA);
    patient = await createFixtureAccount("Check Find Treat");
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

  test("CFT-001: the start panel shows today's tests in one line, and Change tests ticks and unticks them", async ({ page }) => {
    await startPanel(page);
    await expect(page.getByTestId("start-protocol")).toContainText("Knee pain");
    const line = page.getByTestId("todays-tests-line");
    await expect(line).toContainText("Step down from a stair");
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("5 tests");
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("min");

    await page.getByTestId("change-tests").click();
    await expect(page.getByTestId("tests-group-own")).toBeVisible();
    const stepDown = page.getByTestId("test-step_down_control");
    await expect(stepDown).toBeChecked();
    await stepDown.uncheck();
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("4 tests");
    await expect(line).not.toContainText("Step down from a stair");
    await page.getByTestId("reset-tests").click();
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("5 tests");
    await expect(page.getByTestId("test-step_down_control")).toBeChecked();
  });

  test("CFT-006: Change tests opens the whole library, folded after the check's own area, and a search finds a test from any area", async ({ page }) => {
    await startPanel(page);
    await page.getByTestId("change-tests").click();
    // The knee's own tests first, then the rest of the orthopaedic library.
    await expect(page.getByTestId("tests-more-heading")).toBeVisible();
    await expect(page.getByTestId("tests-group-neck")).toBeVisible();
    await expect(page.getByTestId("tests-group-back")).toBeVisible();

    const search = page.getByTestId("tests-search");
    await search.fill("chin tuck");
    const results = page.getByTestId("tests-search-results");
    await expect(results).toContainText("found");
    await expect(results).toContainText("Neck");
    await page.getByTestId("test-chin_tuck_hold").check();
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("6 tests");
    await search.fill("zzzz");
    await expect(results).toContainText("No test matches that");
    await search.fill("");
    await expect(page.getByTestId("tests-search-results")).toHaveCount(0);
    // The ticked neck test opens its group; back to the suggested list.
    await expect(page.getByTestId("test-chin_tuck_hold")).toBeChecked();
    await page.getByTestId("reset-tests").click();
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("5 tests");
  });

  test("CFT-002: the start route refuses a test that is not offered, and opens no run", async ({ request }) => {
    const res = await request.post(`${BASE}/api/therapist/assessment-runs/start`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.therapistA), "content-type": "application/json" },
      data: { patientId: patient!.id, protocolKey: "ortho_knee", tests: ["knee_bend", "made_up_test"] },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).code).toBe("bad_tests");
    const { data } = await db.from("assessment_runs").select("id").eq("patient_id", patient!.id);
    expect(data ?? []).toHaveLength(0);
  });

  test("CFT-003: starting from the panel stores the ticked tests, and the cockpit runs exactly those", async ({ page }) => {
    await startPanel(page);
    await page.getByTestId("change-tests").click();
    await page.getByTestId("test-step_down_control").uncheck();
    await expect(page.getByTestId("todays-tests-minutes")).toContainText("4 tests");
    await page.getByRole("button", { name: "Start guided check" }).click(SEEN);
    await expect(page.getByTestId("session-cockpit")).toBeVisible(SEEN);

    const run = await db
      .from("assessment_runs")
      .select("id, protocol_key, chosen_tests")
      .eq("patient_id", patient!.id)
      .eq("status", "in_progress")
      .single();
    expect(run.data?.protocol_key).toBe("ortho_knee");
    runId = run.data!.id as string;
    expect(run.data?.chosen_tests).toEqual(["function", "knee_bend", "knee_straightening", "chair_stand"]);

    // Safety and pain stay first, the summary and Home exercises last.
    const steps = page.getByTestId("step-bar").getByRole("button");
    await expect(steps).toHaveCount(8);
    await expect(page.getByTestId("step-bar")).not.toContainText("Step down");
  });
});

test.describe("the clinic's switches", () => {
  const settings = `${BASE}/admin/dashboard?section=settings&tab=clinical`;

  async function readSwitches() {
    const { data } = await db.from("site_settings").select("exercises_off, sternal_precautions_rule").eq("id", true).maybeSingle();
    return data as { exercises_off: string[]; sternal_precautions_rule: string } | null;
  }

  test("CFT-004: Settings -> Clinical Questions shows the sternal rule and the switch lists", async ({ page }) => {
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.admin));
    await page.goto(settings, { waitUntil: "domcontentloaded" });
    await openFold(page, "clinical-library");
    const control = page.getByTestId("check-library-settings");
    await expect(control).toBeVisible(SEEN);
    await expect(control).toContainText("After open-heart surgery");
    await expect(page.getByTestId("sternal-rule-strict")).toBeVisible();
    await expect(page.getByTestId("sternal-rule-tube")).toBeVisible();
    await expect(control).toContainText("Tests in the guided check");
    await expect(control).toContainText("Home exercises");
    // Storage keys never reach the screen.
    await expect(control).not.toContainText("exercises_off");
    await expect(control).not.toContainText("sternal_precautions_rule");
  });

  test("CFT-005: update-setting refuses an unknown exercise and an unknown rule, and nothing moves", async ({ request }) => {
    const before = await readSwitches();
    const headers = { cookie: await cookieHeaderFor(QA_EMAILS.admin), "content-type": "application/json" };
    const badList = await request.post(`${BASE}/api/admin/update-setting`, { headers, data: { key: "exercises_off", value: ["made_up_exercise"] } });
    expect(badList.status()).toBe(400);
    const badRule = await request.post(`${BASE}/api/admin/update-setting`, { headers, data: { key: "sternal_precautions_rule", value: "loose" } });
    expect(badRule.status()).toBe(400);
    expect(await readSwitches()).toEqual(before);
  });
});
