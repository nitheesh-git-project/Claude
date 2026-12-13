// RETURN: signing in takes you back to the dashboard page you were sent to.
//
//   RET-001  a signed-out request for a dashboard page carries it to sign-in
//   RET-002  signing in from there opens that page, not the front page
//   RET-003  a `next` pointing anywhere else is ignored
//
// The rule (src/lib/returnTo.ts) is that a door returns only into its own
// dashboard, so `next` can never send anyone off the site or to another
// role's dashboard. Uses the QA patient read-only.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, TEST_PASSWORD, markDashboardTourSeen } from "./helpers";

const TARGET = "/patient/dashboard/sessions?view=past";

async function signInAsPatient(page: Page) {
  await page.getByLabel("Email Address").fill(QA_EMAILS.patientA);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  // The form's own submit -- the tab above it is also a "Sign In" button.
  await page.locator("form").getByRole("button", { name: /^sign in$/i }).click();
}

test("RET-001: a signed-out request for a dashboard page carries it to sign-in", async () => {
  const res = await fetch(`${BASE}${TARGET}`, { redirect: "manual" });
  expect(res.status).toBe(307);
  const location = new URL(res.headers.get("location") ?? "", BASE);
  expect(location.pathname).toBe("/patient/login");
  expect(location.searchParams.get("next")).toBe(TARGET);
});

test.describe("signing in", () => {
  test.skip(!TEST_PASSWORD, "needs E2E_QA_PASSWORD to sign in as the QA patient");
  test.beforeAll(async () => {
    await markDashboardTourSeen(QA_EMAILS.patientA);
  });
  test.beforeEach(() => {
    test.setTimeout(120_000);
  });

  test("RET-002: signing in opens the page that was asked for", async ({ page }) => {
    await page.goto(`${BASE}${TARGET}`);
    await expect(page).toHaveURL(/\/patient\/login\?next=/);
    await signInAsPatient(page);
    await page.waitForURL((url) => url.pathname === "/patient/dashboard/sessions", { timeout: 60_000 });
    expect(new URL(page.url()).searchParams.get("view")).toBe("past");
  });

  test("RET-003: a next pointing off the site or at another dashboard is ignored", async ({ page }) => {
    for (const next of ["https://example.com/patient/dashboard", "/admin/dashboard", "//example.com"]) {
      await page.context().clearCookies();
      await page.goto(`${BASE}/patient/login?next=${encodeURIComponent(next)}`);
      await signInAsPatient(page);
      await page.waitForURL((url) => url.pathname.startsWith("/patient/dashboard"), { timeout: 60_000 });
      expect(new URL(page.url()).origin, next).toBe(new URL(BASE).origin);
      expect(new URL(page.url()).pathname, next).toMatch(/^\/patient\/dashboard(\/|$)/);
    }
  });
});
