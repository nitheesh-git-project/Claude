// Paying a hospital, from the session that earned it to the money received.
//
// A completed session puts the hospital's share on its Earnings screen; the
// hospital asks to be paid, or an admin pays without being asked; the payment
// closes the request and shows on both sides. A refund made after the payment
// comes off the next one, and nobody can pay the same money twice.
//
// Its own hospital and patient per run. The sessions are seeded as completed
// with their rate already frozen (completing one, and freezing the rate, is
// hospital-referral-revenue.spec.ts's), so no gateway is needed. Payments to a
// hospital cannot be rewritten: disposable project only.
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  insertPastFixtureAppointment,
  pageUntilVisible,
  waitForSplashToClear,
} from "./helpers";
import { apiAs, createFixtureAccount, type FixtureAccount } from "./moneyFixtures";
import { formatInr } from "../src/lib/formatMoney";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "records payments that cannot be rewritten; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

const SHARE = 10;
const FIRST_PAISE = 200_000;
const SECOND_PAISE = 150_000;
const THIRD_PAISE = 300_000;
const REFUND_PAISE = 100_000;
const cut = (paise: number) => (paise * SHARE) / 100;

let db: SupabaseClient;
let hospital: FixtureAccount;
let organization = "";
let patient: FixtureAccount;
let hospitalCtx: APIRequestContext;
let adminCtx: APIRequestContext;
let firstId = "";

function deliver(amountPaise: number, daysAgo: number) {
  return insertPastFixtureAppointment(
    db,
    {
      patient_id: patient.id,
      concern: "E2E money flows",
      duration_minutes: 45,
      visit_mode: "online",
      status: "completed",
      payment_status: "paid",
      amount_paid_paise: amountPaise,
      hospital_id_at_completion: hospital.id,
      hospital_share_percent_at_completion: SHARE,
    },
    { daysAgo }
  );
}

test.beforeAll(async () => {
  db = adminClient();
  const stamp = String(Date.now()).slice(-7);
  organization = `QA Paid Hospital ${stamp}`;
  hospital = await createFixtureAccount(db, "hospital", "paidhospital", {
    organization_name: organization,
    referral_code: `QAP${stamp}`,
    revenue_share_percent: SHARE,
  });
  patient = await createFixtureAccount(db, "patient", "sent", { referred_by_hospital_id: hospital.id });
  hospitalCtx = await apiAs(hospital.email);
  adminCtx = await apiAs(QA_EMAILS.admin);
  firstId = await deliver(FIRST_PAISE, 9);
  await deliver(SECOND_PAISE, 7);
});

test.afterAll(async () => {
  await hospitalCtx?.dispose();
  await adminCtx?.dispose();
});

async function earnings(page: Page) {
  await page.context().addCookies(await browserCookiesFor(hospital.email));
  await page.goto(`${BASE}/hospital/dashboard/revenue`);
  await waitForSplashToClear(page);
  const card = page.getByTestId("hospital-balance");
  await expect(card).toBeVisible();
  return card;
}

async function payRow(page: Page) {
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await page.goto(`${BASE}/admin/dashboard?section=money&tab=hospital-payouts`);
  await waitForSplashToClear(page);
  const pay = page.getByTestId("pay-hospitals");
  await expect(pay).toBeVisible();
  await pay.getByRole("button", { name: /^Everyone/ }).click();
  const row = pay.getByTestId("pay-hospital-row").filter({ hasText: organization });
  expect(await pageUntilVisible(page, "hospitals", row), `${organization} on Pay hospitals`).toBe(true);
  return row;
}

test("HPO-001: a completed session's share is waiting for the hospital, and it can ask for it once", async ({ page }) => {
  test.setTimeout(90_000);
  const owed = cut(FIRST_PAISE) + cut(SECOND_PAISE);
  const card = await earnings(page);
  await expect(card.getByRole("heading")).toHaveText(formatInr(owed));
  await expect(page.getByTestId("hospital-session").getByText("To be paid", { exact: true })).toHaveCount(2);

  await card.getByRole("button", { name: "Request payout" }).click();
  await expect(card.getByText(/^You asked for this on /)).toBeVisible();
  await expect(card.getByRole("button", { name: "Request payout" })).toHaveCount(0);

  const { data: request } = await db
    .from("hospital_payout_requests")
    .select("requested_amount_paise, status")
    .eq("hospital_id", hospital.id)
    .single();
  expect(request).toEqual({ requested_amount_paise: owed, status: "pending" });

  const again = await hospitalCtx.post(`${BASE}/api/hospital/request-payout`);
  expect(again.status(), "a second request while one is open").toBe(409);
});

test("HPO-002: the admin pays it from Pay hospitals, and both sides say so", async ({ browser }) => {
  test.setTimeout(120_000);
  const owed = cut(FIRST_PAISE) + cut(SECOND_PAISE);
  const adminPage = await browser.newPage();
  const hospitalPage = await browser.newPage();
  try {
    const row = await payRow(adminPage);
    await expect(row.getByTestId("hospital-asked")).toContainText(`Asked for ${formatInr(owed)}`);
    await row.getByRole("button", { name: `Pay ${formatInr(owed)}` }).click();
    await row.getByRole("button", { name: "I sent it online" }).click();
    await row.getByRole("textbox").fill("UTR 424242");
    await row.getByRole("button", { name: "Yes, I have paid them" }).click();
    await adminPage.getByRole("alertdialog").getByRole("button", { name: "Yes", exact: true }).click();
    await expect(adminPage.getByText(`Recorded: ${formatInr(owed)} paid by an online transfer.`)).toBeVisible();
    await expect(row.getByTestId("hospital-figures")).toContainText("Paid up");
    await expect(row).toContainText(`Last paid ${formatInr(owed)}`);

    const card = await earnings(hospitalPage);
    await expect(card.getByRole("heading")).toHaveText(formatInr(0));
    await expect(card).toContainText(formatInr(owed));
    await expect(hospitalPage.getByTestId("hospital-payments")).toContainText("UTR 424242");
    await expect(hospitalPage.getByTestId("hospital-session").getByText("Paid", { exact: true })).toHaveCount(2);
  } finally {
    await adminPage.close();
    await hospitalPage.close();
  }

  const { data: batch } = await db
    .from("hospital_payout_batches")
    .select("id, amount_paise, method")
    .eq("hospital_id", hospital.id)
    .single();
  expect(batch).toMatchObject({ amount_paise: owed, method: "online" });
  const { data: request } = await db
    .from("hospital_payout_requests")
    .select("status, payout_batch_id")
    .eq("hospital_id", hospital.id)
    .single();
  expect(request, "the payment answers the request").toEqual({ status: "completed", payout_batch_id: batch!.id });
});

test("HPO-003: a refund after the payment comes off the next one, which needs no request, and is paid once", async () => {
  test.setTimeout(60_000);
  const settle = () =>
    adminCtx.post(`${BASE}/api/admin/settle-hospital-payout`, { data: { hospitalId: hospital.id, method: "cash" } });

  expect((await settle()).status(), "nothing is owed yet").toBe(400);

  const { error } = await db
    .from("appointments")
    .update({ refund_status: "processed", refund_amount_paise: REFUND_PAISE })
    .eq("id", firstId);
  expect(error, error?.message).toBeNull();
  // Paid more than earned: there is nothing to ask for, and nothing to pay.
  expect((await hospitalCtx.post(`${BASE}/api/hospital/request-payout`)).status()).toBe(400);
  expect((await settle()).status()).toBe(400);

  await deliver(THIRD_PAISE, 2);
  const results = await Promise.all([settle(), settle()]);
  const statuses = results.map((r) => r.status()).sort();
  expect(statuses[0], "one of the two pays").toBe(200);
  expect([400, 409], "the other is told it is already paid").toContain(statuses[1]);

  const { data: batches } = await db.from("hospital_payout_batches").select("amount_paise").eq("hospital_id", hospital.id);
  const paid = (batches ?? []).map((b) => b.amount_paise as number).sort((a, b) => a - b);
  const next = cut(THIRD_PAISE) - cut(REFUND_PAISE);
  expect(paid).toEqual([next, cut(FIRST_PAISE) + cut(SECOND_PAISE)].sort((a, b) => a - b));
});

test("HPO-004: only a money admin can record a payment, and only a hospital can ask", async () => {
  const pay = (ctx: APIRequestContext) =>
    ctx.post(`${BASE}/api/admin/settle-hospital-payout`, { data: { hospitalId: hospital.id, method: "cash" } });
  expect((await pay(hospitalCtx)).status()).toBe(403);
  const patientCtx = await apiAs(patient.email);
  try {
    expect((await patientCtx.post(`${BASE}/api/hospital/request-payout`)).status()).toBe(403);
    expect((await pay(patientCtx)).status()).toBe(403);
  } finally {
    await patientCtx.dispose();
  }
});
