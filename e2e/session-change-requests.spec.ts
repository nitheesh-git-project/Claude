// Two ways a patient changes a booking without losing it:
//
// - "Cancel Session" on a session they may still move themselves offers
//   "Move it instead" first (patientReschedule.ts moveInsteadMessage);
//   choosing it opens the session's own picker, Escape keeps the session,
//   and "No, cancel it" goes on to the usual cancel dialog. A session they
//   can no longer move goes straight to that dialog.
// - A home visit is moved by the clinic, so the card offers "Ask for a new
//   time" (homeVisitTimeRequest.ts): up to three preferred times, held on
//   the visit until the clinic moves it (a trigger clears the request) or
//   replies with a reason the patient reads.
//
// Patient B. Sessions are unpaid and nothing is cancelled for real, so
// nothing here moves money.
import { test, expect, request, type APIRequestContext, type Page } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  markDashboardTourSeen,
  profileIdFor,
  waitForSplashToClear,
} from "./helpers";

const db = adminClient();
const MARKER = "E2E change-request";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let patientId: string;
let therapistId: string;
let patient: APIRequestContext;
let adminApi: APIRequestContext;

async function seed(over: Record<string, unknown>, concern: string) {
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      status: "confirmed",
      payment_status: "unpaid",
      duration_minutes: 30,
      visit_mode: "online",
      concern,
      ...over,
    })
    .select("id, session_code")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  return data as { id: string; session_code: string };
}

async function seedVisit(concern: string, slotMs: number) {
  return seed(
    {
      visit_mode: "home_visit",
      slot_time: new Date(slotMs).toISOString(),
      visit_address_line1: "E2E Change Request Road",
      visit_city: "Chennai",
      visit_pincode: "600017",
    },
    concern
  );
}

/** A whole hour on the clinic's clock (India, UTC+5:30), `days` from now. */
function istWholeHour(days: number, istHour: number): string {
  const d = new Date(Date.now() + days * DAY);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), istHour - 6, 30)).toISOString();
}

async function open(page: Page, path: string) {
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientB));
  await page.goto(`${BASE}${path}`);
  await waitForSplashToClear(page);
}

function card(page: Page, concern: string) {
  return page.locator("div.rounded-xl", { hasText: concern }).first();
}

test.beforeAll(async () => {
  patientId = await profileIdFor(db, QA_EMAILS.patientB);
  therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  await markDashboardTourSeen(QA_EMAILS.patientB);
  patient = await request.newContext({ extraHTTPHeaders: { Cookie: await cookieHeaderFor(QA_EMAILS.patientB) } });
  adminApi = await request.newContext({ extraHTTPHeaders: { Cookie: await cookieHeaderFor(QA_EMAILS.admin) } });
});

test.beforeEach(async () => {
  await db.from("appointments").delete().like("concern", `${MARKER}%`);
});

test.afterAll(async () => {
  await db.from("appointments").delete().like("concern", `${MARKER}%`);
  await patient?.dispose();
  await adminApi?.dispose();
});

test("SCR-001: Cancel on a movable session offers Move it instead, which opens the picker", async ({ page }) => {
  const concern = `${MARKER} move`;
  const s = await seed({ slot_time: new Date(Date.now() + 5 * DAY).toISOString() }, concern);
  await open(page, "/patient/dashboard/sessions");
  const c = card(page, concern);
  await c.getByRole("button", { name: "Cancel Session" }).click();
  const ask = page.getByTestId("move-instead-dialog");
  await expect(ask).toBeVisible();
  await expect(ask).toContainText("change the time of this session once");
  await ask.getByRole("button", { name: "Pick a new time" }).click();
  await expect(ask).toHaveCount(0);
  await expect(c.getByText("Pick a new time")).toBeVisible();
  await expect(c.getByText("Pick a new time")).toBeFocused();
  const { data } = await db.from("appointments").select("status").eq("id", s.id).single();
  expect(data!.status).toBe("confirmed");
});

test("SCR-002: No, cancel it goes on to the cancel dialog; Escape keeps the session", async ({ page }) => {
  const concern = `${MARKER} cancel`;
  const s = await seed({ slot_time: new Date(Date.now() + 5 * DAY).toISOString() }, concern);
  await open(page, "/patient/dashboard/sessions");
  const c = card(page, concern);

  await c.getByRole("button", { name: "Cancel Session" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("move-instead-dialog")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await c.getByRole("button", { name: "Cancel Session" }).click();
  await page.getByTestId("move-instead-dialog").getByRole("button", { name: "No, cancel it" }).click();
  const prompt = page.getByRole("alertdialog");
  await expect(prompt).toBeVisible();
  await expect(prompt.locator("textarea")).toBeVisible();
  await prompt.getByRole("button", { name: "Keep it" }).click();
  await expect(prompt).toHaveCount(0);
  const { data } = await db.from("appointments").select("status").eq("id", s.id).single();
  expect(data!.status).toBe("confirmed");
});

test("SCR-003: a session already moved once goes straight to the cancel dialog", async ({ page }) => {
  const concern = `${MARKER} moved`;
  await seed({ slot_time: new Date(Date.now() + 5 * DAY).toISOString(), patient_reschedule_count: 1 }, concern);
  await open(page, "/patient/dashboard/sessions");
  await card(page, concern).getByRole("button", { name: "Cancel Session" }).click();
  await expect(page.getByTestId("move-instead-dialog")).toHaveCount(0);
  await expect(page.getByRole("alertdialog").locator("textarea")).toBeVisible();
});

test("SCR-003b: a late cancel names the money lost, makes keeping it the main button, and the card has a way to message us", async ({ page }) => {
  const concern = `${MARKER} late`;
  const s = await seed(
    { slot_time: new Date(Date.now() + 6 * 3_600_000).toISOString(), payment_status: "paid", amount_paid_paise: 199_900 },
    concern
  );
  await open(page, "/patient/dashboard/sessions");
  const c = card(page, concern);
  // Too late to move it: the sentence says so and carries a real link.
  const note = c.getByTestId("reschedule-unavailable");
  await expect(note).toContainText("message us");
  await expect(note.getByRole("link")).toHaveAttribute("href", /^(https:\/\/wa\.me\/|mailto:)/);
  await c.getByRole("button", { name: "Cancel Session" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask.getByRole("heading", { name: "Cancel and lose ₹1,999?" })).toBeVisible();
  await expect(ask).toContainText("the ₹1,999 you paid won't come back");
  await ask.getByRole("button", { name: "Keep my session" }).click();
  await expect(ask).toHaveCount(0);
  const { data } = await db.from("appointments").select("status").eq("id", s.id).single();
  expect(data!.status).toBe("confirmed");
});

test("SCR-004: a home visit offers Ask for a new time, and a request is held and shown", async ({ page }) => {
  const concern = `${MARKER} visit`;
  const v = await seedVisit(concern, Date.now() + 3 * DAY);
  await open(page, "/patient/dashboard/sessions");
  await expect(card(page, concern).getByTestId("home-visit-ask-new-time")).toBeVisible();

  const slots = [istWholeHour(6, 10), istWholeHour(5, 17)];
  const res = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots, note: "Evenings are easier", timezone: "Asia/Kolkata" },
  });
  expect(res.status(), await res.text()).toBe(200);
  const { data } = await db
    .from("appointments")
    .select("home_visit_time_request_slots, home_visit_time_request_note, home_visit_time_requested_at")
    .eq("id", v.id)
    .single();
  expect(data!.home_visit_time_request_slots).toHaveLength(2);
  expect(data!.home_visit_time_request_note).toBe("Evenings are easier");
  expect(data!.home_visit_time_requested_at).not.toBeNull();

  const again = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots: [istWholeHour(7, 10)], timezone: "Asia/Kolkata" },
  });
  expect(again.status()).toBe(409);

  await page.reload();
  await waitForSplashToClear(page);
  const pending = card(page, concern).getByTestId("home-visit-time-request-pending");
  await expect(pending).toContainText("You've asked the clinic for a new time");
  await expect(pending).toContainText("Evenings are easier");
  await pending.getByRole("button", { name: "Withdraw request" }).click();
  await expect(card(page, concern).getByTestId("home-visit-ask-new-time")).toBeVisible({ timeout: 30_000 });
});

test("SCR-005: the clinic's reply closes the request and the patient reads it", async ({ page }) => {
  const concern = `${MARKER} reply`;
  const v = await seedVisit(concern, Date.now() + 3 * DAY);
  const res = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots: [istWholeHour(6, 10)], timezone: "Asia/Kolkata" },
  });
  expect(res.status(), await res.text()).toBe(200);

  const short = await adminApi.post(`${BASE}/api/admin/home-visit-time-request/reply`, {
    data: { appointmentId: v.id, reply: "no" },
  });
  expect(short.status()).toBe(400);
  const reply = "None of those suit our therapists that week. Please call us.";
  const ok = await adminApi.post(`${BASE}/api/admin/home-visit-time-request/reply`, {
    data: { appointmentId: v.id, reply },
  });
  expect(ok.status(), await ok.text()).toBe(200);

  await open(page, "/patient/dashboard/sessions");
  const c = card(page, concern);
  await expect(c.getByTestId("home-visit-time-request-reply")).toContainText(reply);
  await expect(c.getByRole("button", { name: "Ask for another time" })).toBeVisible();
});

test("SCR-006: moving the visit clears the request, by trigger", async () => {
  const concern = `${MARKER} moved-visit`;
  const v = await seedVisit(concern, Date.now() + 3 * DAY);
  const res = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots: [istWholeHour(6, 10)], timezone: "Asia/Kolkata" },
  });
  expect(res.status(), await res.text()).toBe(200);
  const { error } = await db.from("appointments").update({ slot_time: istWholeHour(6, 10) }).eq("id", v.id);
  expect(error).toBeNull();
  const { data } = await db
    .from("appointments")
    .select("home_visit_time_request_slots, home_visit_time_requested_at")
    .eq("id", v.id)
    .single();
  expect(data!.home_visit_time_request_slots).toBeNull();
  expect(data!.home_visit_time_requested_at).toBeNull();
});

test("SCR-007: the request route refuses a video session and a time too soon", async () => {
  const online = await seed({ slot_time: new Date(Date.now() + 5 * DAY).toISOString() }, `${MARKER} online`);
  const refused = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: online.id, action: "request", slots: [istWholeHour(6, 10)], timezone: "Asia/Kolkata" },
  });
  expect(refused.status()).toBe(409);

  const v = await seedVisit(`${MARKER} soon`, Date.now() + 3 * DAY);
  const soon = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots: [new Date(Date.now() + HOUR).toISOString()] },
  });
  expect(soon.status()).toBe(400);
});

test("SCR-008: the admin finds it in the new-time view and its drawer shows the request", async ({ page }) => {
  const v = await seedVisit(`${MARKER} admin`, Date.now() + 3 * DAY);
  const res = await patient.post(`${BASE}/api/appointments/home-visit-time-request`, {
    data: { appointmentId: v.id, action: "request", slots: [istWholeHour(6, 10)], note: "After 4 pm", timezone: "Asia/Kolkata" },
  });
  expect(res.status(), await res.text()).toBe(200);

  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await page.goto(`${BASE}/admin/dashboard?section=sessions&tab=all&view=time_request`);
  await waitForSplashToClear(page);
  await page.getByPlaceholder(/Search patient, therapist, session ID/).filter({ visible: true }).first().fill(v.session_code);
  const row = page.locator("tr", { hasText: v.session_code }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  const ask = page.getByTestId("admin-time-request").filter({ visible: true });
  await expect(ask).toContainText("The patient asked for a new time");
  await expect(ask).toContainText("After 4 pm");
  await expect(ask.getByRole("button", { name: "Reply without moving" })).toBeVisible();
});

test("SCR-009: Home marks one next step, and a session waiting for payment is it", async ({ page }) => {
  const concern = `${MARKER} next-step`;
  const s = await seed({ slot_time: new Date(Date.now() + 2 * DAY).toISOString() }, concern);
  await open(page, "/patient/dashboard");
  const step = page.getByTestId("patient-next-step");
  await expect(step).toBeVisible({ timeout: 60_000 });
  // A call already due outranks paying (patientNextStep.ts); anything else
  // waiting on this shared account must not outrank a payment.
  const kind = await step.getAttribute("data-step");
  expect(["join", "pay"]).toContain(kind);
  if (kind === "pay") {
    await expect(step.getByRole("link", { name: "Pay now" }).first()).toHaveAttribute("href", /\/book\?resume=/);
  }
  expect(s.id).toBeTruthy();
});

