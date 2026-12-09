import { test, expect, type Page } from "@playwright/test";
import { BASE, adminClient, chooseAnyServiceOnStepOne, settleNetwork, tickBookingAgreements, waitForSplashToClear } from "./helpers";

/**
 * A new patient's typo is never permanent (docs/rules/booking.md, "Your
 * details on Step 2").
 *
 * The wizard makes the account the moment Step 2 is left, so the Pay tap
 * does not wait on it. Before this, a mistyped name or email then read
 * "Booking as <typo>" with nothing to change -- after Back and after a
 * refresh alike. Now:
 *   - a refresh before Continue keeps what was typed (never the password);
 *   - until the booking is paid, Back (or a refresh) shows the details as
 *     ordinary fields, and Continue saves the correction to the account;
 *   - "Start over" removes the unpaid account so the email is free again.
 */
test.describe("Booking wizard: a new patient's details stay theirs to fix", () => {
  test.describe.configure({ mode: "serial" });
  const stamp = Date.now();
  const typoEmail = `e2e.bde-typo.${stamp}@example.test`;
  const fixedEmail = `e2e.bde-fixed.${stamp}@example.test`;

  async function toStepTwo(page: Page) {
    await settleNetwork(page);
    await chooseAnyServiceOnStepOne(page);
    const times = page.getByRole("radiogroup", { name: /^(Time|Available times)$/ });
    await expect(times).toBeVisible({ timeout: 60_000 });
    if ((await times.getByRole("radio", { checked: true }).count()) === 0) {
      await times.getByRole("radio").first().click();
    }
    await page.getByRole("button", { name: /Continue to your details/i }).click();
    await expect(page.getByLabel("Your name")).toBeVisible({ timeout: 30_000 });
  }

  async function profileFor(email: string) {
    const { data } = await adminClient()
      .from("profiles")
      .select("id, full_name, email, approved")
      .eq("email", email)
      .maybeSingle();
    return data as { id: string; full_name: string; email: string; approved: boolean } | null;
  }

  test.afterAll(async () => {
    const admin = adminClient();
    for (const email of [typoEmail, fixedEmail]) {
      const row = await profileFor(email);
      if (!row) continue;
      await admin.from("payment_failure_log").delete().eq("patient_id", row.id);
      await admin.auth.admin.deleteUser(row.id);
    }
  });

  test("BDE-001: typed, refreshed, made, corrected, refreshed again, started over", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(`${BASE}/book`);
    await waitForSplashToClear(page).catch(() => {});
    await toStepTwo(page);
    await page.getByLabel("Your name").fill("Prya Typo");
    await page.getByLabel("Email").fill(typoEmail);

    // A refresh before Continue keeps what was typed.
    await page.reload();
    await toStepTwo(page);
    await expect(page.getByLabel("Your name")).toHaveValue("Prya Typo");
    await expect(page.getByLabel("Email")).toHaveValue(typoEmail);
    await expect(page.getByLabel(/Create a password/)).toHaveValue("");

    await page.getByLabel(/Create a password/).fill("e2e-Password-1");
    await tickBookingAgreements(page);
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect.poll(async () => (await profileFor(typoEmail))?.approved, { timeout: 30_000 }).toBe(false);

    // Back: the details are fields again, not "Booking as".
    await page.getByRole("button", { name: /^Back$/ }).click();
    await expect(page.getByTestId("bw-details-editable")).toBeVisible();
    await expect(page.getByText(/Booking as/i)).toHaveCount(0);
    await page.getByLabel("Your name").fill("Priya Fixed");
    await page.getByLabel("Email").fill(fixedEmail);
    await tickBookingAgreements(page);
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect.poll(async () => (await profileFor(fixedEmail))?.full_name, { timeout: 30_000 }).toBe("Priya Fixed");
    expect(await profileFor(typoEmail)).toBeNull();

    // A refresh while signed in: still editable, filled from the account.
    await page.goto(`${BASE}/book`);
    await toStepTwo(page);
    await expect(page.getByTestId("bw-details-editable")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(fixedEmail);

    // Start over: the unpaid account goes, and the form is empty.
    await page.getByTestId("bw-start-over").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Start over" }).click();
    await expect(page.getByLabel("Email")).toHaveValue("", { timeout: 30_000 });
    await expect.poll(async () => await profileFor(fixedEmail), { timeout: 30_000 }).toBeNull();
  });
});
