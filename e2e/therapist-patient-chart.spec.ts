// A patient's chart (/therapist/dashboard/health-profile/[id]) sits inside the
// dashboard shell: the sidebar keeps My Patients lit as the way back, so the
// page carries no "Back to My Patients" link of its own.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, createFixtureAccount, deleteFixtureAccount, insertPastFixtureAppointment, markDashboardTourSeen, profileIdFor, waitForSplashToClear } from "./helpers";

const db = adminClient();
const MARKER = "E2E patient-chart";

let patientId: string;

test.beforeAll(async () => {
  patientId = await profileIdFor(db, QA_EMAILS.patientA);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  await markDashboardTourSeen(QA_EMAILS.therapistA);
  await db.from("appointments").delete().eq("concern", MARKER);
  // Assignment is what opens the chart; a session three days out is enough.
  const slot = new Date(Date.now() + 3 * 86_400_000);
  slot.setMinutes(0, 0, 0);
  const { error } = await db.from("appointments").insert({
    patient_id: patientId,
    therapist_id: therapistId,
    slot_time: slot.toISOString(),
    status: "confirmed",
    payment_status: "paid",
    duration_minutes: 30,
    visit_mode: "online",
    concern: MARKER,
  });
  if (error) throw new Error(`could not seed a session: ${error.message}`);
});

test.afterAll(async () => {
  await db.from("appointments").delete().eq("concern", MARKER);
});

test("PC-001: the chart has no back link and the sidebar keeps My Patients lit", async ({ page }) => {
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await page.goto(`${BASE}/therapist/dashboard/health-profile/${patientId}`);
  await expect(page.getByText("Health profile", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Back to My Patients")).toHaveCount(0);
  const nav = page.getByRole("link", { name: "My Patients" }).first();
  await expect(nav).toHaveAttribute("aria-current", "page");
  await waitForSplashToClear(page);
  await page.screenshot({ path: "test-results/patient-chart.png" });
});

// Onboarded, one session held, nothing measured: the chart used to say
// "nothing yet" five times over, with three solid buttons and the main
// problem twice.
test("PC-002: an onboarded patient with nothing measured gets one line, one main button and the problem once", async ({ page }) => {
  test.setTimeout(120_000);
  const COMPLAINT = "Right knee pain on stairs";
  const patient = await createFixtureAccount("Chart Empty");
  try {
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const { error } = await db
      .from("patient_condition_profiles")
      .insert({ patient_id: patient.id, specialty: "ortho", status: "active", data: { chief_complaint: COMPLAINT } });
    if (error) throw new Error(`could not seed the condition profile: ${error.message}`);
    await insertPastFixtureAppointment(
      db,
      { patient_id: patient.id, therapist_id: therapistId, status: "completed", payment_status: "paid", visit_mode: "online", duration_minutes: 30, concern: MARKER },
      { daysAgo: 4 }
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
    await page.goto(`${BASE}/therapist/dashboard/health-profile/${patient.id}`);
    await waitForSplashToClear(page);
    const main = page.getByRole("main");
    await expect(main.getByTestId("record-empty")).toBeVisible({ timeout: 60_000 });
    for (const gone of ["Not enough to tell yet", "Phase not set", /Nothing written yet/, /No measurements are recorded/, /No area has been scored/]) {
      await expect(main.getByText(gone)).toHaveCount(0);
    }
    await expect(main.getByText(COMPLAINT, { exact: true })).toHaveCount(1);
    // Everything can still be recorded; only the guided check is solid.
    for (const name of ["Record an exam", "Record a test", "Goal and steps", "Phase and status"]) {
      await expect(main.getByRole("button", { name })).toBeVisible();
    }
    const solid = await main.evaluate((el) => {
      const teal = getComputedStyle(el.querySelector('[data-testid="chart-start-guided-assessment"]')!).backgroundColor;
      return [...el.querySelectorAll("a, button")]
        .filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).backgroundColor === teal)
        .map((b) => b.textContent?.trim());
    });
    expect(solid).toEqual(["Start guided check"]);
  } finally {
    await deleteFixtureAccount(patient.id);
  }
});
