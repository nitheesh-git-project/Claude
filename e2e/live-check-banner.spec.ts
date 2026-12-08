// The live check banner (owner approved Dec 2026; docs/rules/dashboards.md,
// src/lib/liveCheckBanner.ts): while a guided check is live every patient
// page carries one banner to it. It goes when the physiotherapist ends the
// check, or live_check_banner_after_minutes (default 10) after the booked
// session's end time if nobody does.
//
// Fixtures: three throwaway orthopaedic patients (right knee), each with one
// video session with a QA therapist -- one running now, one that ended days
// ago, one that ended three minutes ago -- and a guided check started against
// it through the real start route.
// The admin part writes nothing: it reads the card and the route's refusals,
// and checks the stored value did not move.
//
// Run events are append-only and a run is never deleted (triggers), so the
// run part needs a disposable project; the cleanup ends each run.
import { test, expect, type APIRequestContext } from "@playwright/test";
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

test.setTimeout(240_000);

const db = adminClient();
const SEEN = { timeout: 60_000 };
const MARKER = "E2E live check banner";

async function startRun(request: APIRequestContext, therapistEmail: string, patientId: string, appointmentId: string): Promise<string> {
  const res = await request.post(`${BASE}/api/therapist/assessment-runs/start`, {
    headers: { cookie: await cookieHeaderFor(therapistEmail), "content-type": "application/json" },
    data: { patientId, protocolKey: "ortho_knee", appointmentId },
  });
  expect(res.status(), await res.text()).toBe(200);
  const run = await db.from("assessment_runs").select("id").eq("patient_id", patientId).eq("status", "in_progress").single();
  return run.data!.id as string;
}

async function endRun(request: APIRequestContext, therapistEmail: string, runId: string) {
  await request.post(`${BASE}/api/therapist/assessment-runs/end`, {
    headers: { cookie: await cookieHeaderFor(therapistEmail), "content-type": "application/json" },
    data: { runId, outcome: "abandoned", reason: "other" },
  });
}

async function kneePatient(label: string) {
  const patient = await createFixtureAccount(label);
  const { error } = await db
    .from("patient_condition_profiles")
    .insert({ patient_id: patient.id, specialty: "ortho", status: "active", data: { pain_location: "Right knee" } });
  expect(error, error?.message).toBeNull();
  return patient;
}

/** A video session an hour long with whichever QA therapist is free: by
 *  default a confirmed one running now (started five minutes ago); with
 *  `ended`, a completed one whose end time passed three minutes ago, so the
 *  banner is inside the clinic's minutes after it. */
async function sessionNow(patientId: string, ended = false): Promise<{ appointmentId: string; therapistEmail: string }> {
  for (const email of [QA_EMAILS.therapistB, QA_EMAILS.therapistA]) {
    const therapistId = await profileIdFor(db, email);
    for (const minutesAgo of ended ? [63, 65, 67] : [5, 7, 9]) {
      const { data, error } = await db
        .from("appointments")
        .insert({
          patient_id: patientId,
          therapist_id: therapistId,
          status: ended ? "completed" : "confirmed",
          payment_status: "paid",
          visit_mode: "online",
          duration_minutes: 60,
          concern: MARKER,
          slot_time: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
        })
        .select("id")
        .single();
      if (data) return { appointmentId: data.id as string, therapistEmail: email };
      if (error?.code !== "23505" && error?.code !== "23P01") throw new Error(error?.message ?? "could not create the session");
    }
  }
  throw new Error("no QA therapist is free right now for the fixture session");
}

test.describe("the banner on the patient's pages", () => {
  test.skip(
    process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
    "writes append-only run events; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
  );
  test.describe.configure({ mode: "serial" });

  const cleanups: (() => Promise<void>)[] = [];
  test.afterAll(async () => {
    for (const c of cleanups.reverse()) await c().catch(() => undefined);
  });

  test("LCB-001: during the session every page shows the banner, it stays on scroll, opens the check, and End takes it away", async ({ browser, request }) => {
    const patient = await kneePatient("Live Check Banner Now");
    cleanups.push(() => deleteFixtureAccount(patient.id));
    const { appointmentId, therapistEmail } = await sessionNow(patient.id);
    const runId = await startRun(request, therapistEmail, patient.id, appointmentId);
    cleanups.push(() => endRun(request, therapistEmail, runId));

    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    await context.addCookies(await browserCookiesFor(patient.email));
    const page = await context.newPage();
    // The sessions page can hold a hidden copy of itself while it settles
    // (patient-upcoming-rule.spec.ts reads its summary the same way), so
    // every read below is of the copy a person can see.
    const shown = (id: string) => page.getByTestId(id).filter({ visible: true });
    for (const path of ["/patient/dashboard", "/patient/dashboard/sessions"]) {
      await page.goto(`${BASE}${path}`);
      const bar = shown("guided-check-bar");
      await expect(bar, path).toHaveCount(1, SEEN);
      await expect(bar).toContainText("Your guided check is live");
      await expect(shown("guided-check-step")).toContainText("Step 1 of");
      await expect(shown("guided-check-link")).toContainText("View");
      if (path === "/patient/dashboard") {
        // Five minutes in, Overview's next step says the session has started,
        // never that it is coming up (patientNextStep.ts).
        const step = shown("patient-next-step");
        await expect(step).toContainText("Your session has started");
        await expect(step).not.toContainText("coming up");
      }
    }
    // The end time is there for wider screens; a phone shows the step only.
    await expect(shown("guided-check-ends")).toHaveCount(0);
    // Still on screen after scrolling: it sticks under the app header.
    await page.mouse.wheel(0, 2000);
    await expect(shown("guided-check-link")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    // One tap opens the check, which carries no banner of its own.
    await page.getByTestId("guided-check-link").click();
    await expect(page).toHaveURL(/\/patient\/dashboard\/session/);
    await expect(page.getByTestId("companion-live")).toBeVisible(SEEN);
    await expect(page.getByTestId("guided-check-bar")).toHaveCount(0);
    // The second-screen help lives here now, folded, on a phone.
    await expect(page.getByTestId("guided-check-help")).toBeHidden();
    await page.getByText("Use a bigger screen").click();
    await expect(page.getByTestId("guided-check-help")).toContainText("Only one device? That's fine");
    await expect(page.getByTestId("guided-check-short-link")).toHaveText(/\/screen$/);
    await expect(page.getByTestId("guided-check-qr").getByRole("img")).toHaveAttribute("aria-label", /QR code for .*\/screen/);

    // A wider screen adds the session's end time.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/patient/dashboard`);
    await expect(shown("guided-check-ends")).toContainText("Session ends", SEEN);

    // End: gone on the next load.
    await endRun(request, therapistEmail, runId);
    await page.goto(`${BASE}/patient/dashboard`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(SEEN);
    await expect(page.getByTestId("guided-check-bar")).toHaveCount(0);
    await context.close();
  });

  test("LCB-002: a check still open well after its session's end time shows no banner, and the check page still works", async ({ browser, request }) => {
    const patient = await kneePatient("Live Check Banner Past");
    cleanups.push(() => deleteFixtureAccount(patient.id));
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const appointmentId = await insertPastFixtureAppointment(db, {
      patient_id: patient.id,
      therapist_id: therapistId,
      status: "completed",
      payment_status: "paid",
      visit_mode: "online",
      duration_minutes: 30,
      concern: MARKER,
    });
    const runId = await startRun(request, QA_EMAILS.therapistA, patient.id, appointmentId);
    cleanups.push(() => endRun(request, QA_EMAILS.therapistA, runId));

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addCookies(await browserCookiesFor(patient.email));
    const page = await context.newPage();
    await page.goto(`${BASE}/patient/dashboard`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(SEEN);
    await expect(page.getByTestId("guided-check-bar")).toHaveCount(0);
    await page.goto(`${BASE}/patient/dashboard/session`);
    await expect(page.getByTestId("companion-live")).toBeVisible(SEEN);
    await context.close();
  });

  test("LCB-004: inside the minutes after the session's end time, the banner says the session ended", async ({ browser, request }) => {
    const patient = await kneePatient("Live Check Banner Ended");
    cleanups.push(() => deleteFixtureAccount(patient.id));
    const { appointmentId, therapistEmail } = await sessionNow(patient.id, true);
    const runId = await startRun(request, therapistEmail, patient.id, appointmentId);
    cleanups.push(() => endRun(request, therapistEmail, runId));

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addCookies(await browserCookiesFor(patient.email));
    const page = await context.newPage();
    await page.goto(`${BASE}/patient/dashboard`);
    const ends = page.getByTestId("guided-check-ends").filter({ visible: true });
    await expect(ends).toContainText("Session ended", SEEN);
    await expect(ends).not.toContainText("Session ends");
    await context.close();
  });
});

test.describe("the clinic's setting", () => {
  const settings = `${BASE}/admin/dashboard?section=settings&tab=clinic&sub=booking`;

  async function readSetting() {
    const { data } = await db.from("site_settings").select("live_check_banner_after_minutes").eq("id", true).maybeSingle();
    return (data as { live_check_banner_after_minutes: number } | null)?.live_check_banner_after_minutes;
  }

  test("LCB-003: Settings -> Clinic -> Booking shows the minutes, and update-setting refuses a value outside 0-60", async ({ page, request }) => {
    const before = await readSetting();
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.admin));
    await page.goto(settings, { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("live-check-banner-setting");
    await expect(card).toBeVisible(SEEN);
    await expect(card).toContainText("Live Check Banner");
    await expect(card.getByRole("spinbutton")).toHaveValue(String(before));
    await expect(card).not.toContainText("live_check_banner_after_minutes");

    const headers = { cookie: await cookieHeaderFor(QA_EMAILS.admin), "content-type": "application/json" };
    for (const value of [61, -1, 2.5, "10"]) {
      const res = await request.post(`${BASE}/api/admin/update-setting`, { headers, data: { key: "live_check_banner_after_minutes", value } });
      expect(res.status(), String(value)).toBe(400);
    }
    expect(await readSetting()).toBe(before);
  });
});
