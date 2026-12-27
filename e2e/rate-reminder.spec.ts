// Home keeps asking for a rating until one is given (rateReminder.ts), for
// the patient and the therapist. Earlier runs leave completed sessions
// behind, so the card may be about any of them -- the spec reads which one
// it names, rates that, and checks the database and the next Home.
import { test, expect, type Page } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  markDashboardTourSeen,
  profileIdFor,
  waitForSplashToClear,
} from "./helpers";

const db = adminClient();
const MARKER = `E2E rate-reminder ${Date.now()}`;
const HOUR = 60 * 60 * 1000;

test.beforeAll(async () => {
  const patientId = await profileIdFor(db, QA_EMAILS.patientA);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  await markDashboardTourSeen(QA_EMAILS.patientA);
  await markDashboardTourSeen(QA_EMAILS.therapistA);
  // A completed, unrated session in the first free hour a few hours back, so
  // there is always at least one to be asked about.
  for (let h = 3; h < 3 + 24 * 6; h += 1) {
    const slot = new Date(Date.now() - h * HOUR);
    slot.setMinutes(0, 0, 0);
    const { error } = await db.from("appointments").insert({
      patient_id: patientId,
      therapist_id: therapistId,
      slot_time: slot.toISOString(),
      status: "completed",
      payment_status: "paid",
      duration_minutes: 30,
      visit_mode: "online",
      concern: MARKER,
    });
    if (!error) return;
  }
  throw new Error("could not find a free hour to seed a completed session");
});

async function rateFromHome(page: Page, email: string, path: string, column: "patient_rating" | "therapist_rating") {
  await page.context().addCookies(await browserCookiesFor(email));
  await page.goto(`${BASE}${path}`);
  await waitForSplashToClear(page);
  const card = page.getByTestId("rate-reminder");
  await expect(card).toBeVisible({ timeout: 60_000 });
  // No way to wave it off.
  await expect(card.getByRole("button", { name: /dismiss|close|not now|later/i })).toHaveCount(0);
  const id = (await card.getAttribute("data-appointment"))!;

  const form = card.getByRole("form", { name: "Rate this session" });
  await form.getByRole("button", { name: /^5 stars/ }).click();
  await form.getByRole("button", { name: "Send feedback" }).click();
  await expect(card.getByText(/^Thank you/)).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(
      async () => {
        const { data } = await db.from("appointments").select("patient_rating, therapist_rating").eq("id", id).single();
        return data?.[column] ?? null;
      },
      { timeout: 20_000 }
    )
    .toBe(5);

  // Next visit: never the session just rated.
  await page.reload();
  await waitForSplashToClear(page);
  // The one on screen: while the page streams in, a hidden copy exists too.
  const after = page.getByTestId("rate-reminder").filter({ visible: true });
  if (await after.count()) {
    await expect(after).not.toHaveAttribute("data-appointment", id);
  }
}

test("RATE-001 a patient's Home asks until the session is rated, then moves on", async ({ page }) => {
  test.setTimeout(150_000);
  await rateFromHome(page, QA_EMAILS.patientA, "/patient/dashboard", "patient_rating");
  // A completed session is one line on Home that opens My progress.
  const progress = page.getByTestId("home-progress").filter({ visible: true });
  await expect(progress).toContainText(/\d+ sessions? done/);
  await expect(progress).toHaveAttribute("href", "/patient/dashboard/health-profile");
});

test("RATE-002 a therapist's Home asks the same, for their own rating", async ({ page }) => {
  test.setTimeout(150_000);
  await rateFromHome(page, QA_EMAILS.therapistA, "/therapist/dashboard", "therapist_rating");
});
