// A refund that Money -> Payments & refunds -> Refunds says "needs a look" says what to do.
//
// The row used to carry the app's note on why it stopped and a "Mark as dealt
// with" button, which read as the fix. It now lists the steps and links to the
// screen that owns them (src/lib/refundAttention.ts). The fixture row is an
// ordinary razorpay_refunds row and is deleted afterwards.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, profileIdFor } from "./helpers";
import { adminScreenHref } from "../src/lib/adminNav";

const db = adminClient();
const refundId = `rfnd_e2esteps${Date.now()}`;
const paymentId = `pay_e2esteps${Date.now()}`;
let patientId = "";

test.beforeAll(async () => {
  patientId = await profileIdFor(db, QA_EMAILS.patientA);
  const { error } = await db.from("razorpay_refunds").insert({
    razorpay_refund_id: refundId,
    razorpay_payment_id: paymentId,
    amount_paise: 49900,
    status: "processed",
    source: "razorpay",
    patient_id: patientId,
    applied: "needs_review",
    applied_note: "Refunded on Razorpay against a payment this app has no booking for.",
  });
  if (error) throw new Error(`could not seed the refund: ${error.message}`);
});

test.afterAll(async () => {
  await db.from("razorpay_refunds").delete().eq("razorpay_refund_id", refundId);
});

test("REF-STEPS-001: a refund that needs a look lists what to do and where", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext();
  await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  const page = await ctx.newPage();
  await page.goto(`${BASE}${adminScreenHref("money", "transactions", undefined, "refunds")}`);
  const tab = page.getByTestId("refunds-tab");
  await expect(tab).toBeVisible({ timeout: 90_000 });
  await tab.getByRole("searchbox", { name: "Search refunds" }).fill(refundId);
  const row = tab.getByTestId("refund-job").filter({ hasText: refundId });
  await expect(row).toHaveCount(1);
  await expect(row.getByText(/look it up in the Razorpay dashboard/)).toBeVisible();
  await expect(row.getByRole("link", { name: /Open the patient/ })).toHaveAttribute(
    "href",
    `/admin/dashboard/patients/${patientId}`
  );
  await expect(row.getByRole("button", { name: "Mark as dealt with" })).toBeVisible();
  await ctx.close();
});
