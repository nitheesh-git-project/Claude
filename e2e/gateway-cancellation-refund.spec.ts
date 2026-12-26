// A patient cancelling a session they paid for. Outside the refund window the
// money goes back on its own: the refund reaches the gateway for exactly what
// was charged, against the payment that charged it, and the session records
// the gateway's refund id. Inside the window nothing is refunded, nothing is
// sent to the gateway, and the session says why.
//
// The rule (src/lib/cancelAppointment.ts) reads the window from
// site_settings.online_cancellation_refund_hours, so this file reads it too
// rather than quoting the 24-hour fallback. The gateway is the loopback fake
// (e2e/fake-razorpay.mjs); this file skips, with the reason, where it is not
// configured, and never reaches a real Razorpay.
//
// A home visit bought on its own follows the same rule, though its money sits
// on the purchase and includes travel (src/lib/homeVisitRefundServer.ts); a
// visit from a pack goes back on the pack and moves no money.
//
// Writes append-only payment and refund-attempt rows, so it runs on a
// disposable project only.
import { test, expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, profileIdFor, wholeHourFromNow } from "./helpers";
import { checkoutSignature, fakeGatewaySkipReason, gateway } from "./fakeGateway";
import {
  apiAs,
  createFixtureAccount,
  insertBooking,
  payForSession,
  refundAttemptsFor,
  type FixtureAccount,
} from "./moneyFixtures";
import { CANCELLATION_FULL_REFUND_HOURS } from "../src/lib/pricing";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only payment and refund-attempt rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
let windowHours = CANCELLATION_FULL_REFUND_HOURS;

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason();
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "cancelrefund");
  patientCtx = await apiAs(patient.email);
  const { data } = await db.from("site_settings").select("online_cancellation_refund_hours").maybeSingle();
  windowHours = data?.online_cancellation_refund_hours ?? CANCELLATION_FULL_REFUND_HOURS;
});

test.beforeEach(() => {
  test.skip(!!skipReason, skipReason ?? "");
});

test.afterAll(async () => {
  await patientCtx?.dispose();
});

async function cancel(appointmentId: string) {
  const res = await patientCtx.post(`${BASE}/api/appointments/cancel`, {
    data: { appointmentId, reason: "Plans changed" },
  });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function refundColumns(appointmentId: string) {
  const { data } = await db
    .from("appointments")
    .select("status, refund_status, refund_id, refund_amount_paise, refunded_at, refund_reason")
    .eq("id", appointmentId)
    .single();
  return data!;
}

test("CR-001: cancelled outside the window, the whole charge is refunded at the gateway and recorded", async () => {
  test.setTimeout(90_000);
  const { id: appointmentId } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 40 });
  const paid = await payForSession(patientCtx, appointmentId);
  const since = await gateway.seq();

  const res = await cancel(appointmentId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, refunded: true });

  // What reached the gateway: one refund, for what was charged, on the payment that charged it.
  const refundCalls = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund"));
  expect(refundCalls).toHaveLength(1);
  expect(refundCalls[0].path).toBe(`/v1/payments/${paid.payment.id}/refund`);
  expect(refundCalls[0].body).toMatchObject({ amount: paid.amount });
  const refunds = await gateway.refundsFor(paid.payment.id);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ amount: paid.amount, status: "processed" });

  // What the clinic recorded: the gateway's own refund id, against this session.
  const row = await refundColumns(appointmentId);
  expect(row).toMatchObject({
    status: "cancelled",
    refund_status: "processed",
    refund_id: refunds[0].id,
    refund_amount_paise: paid.amount,
    refund_reason: "Plans changed",
  });
  expect(row.refunded_at).toBeTruthy();
  const attempts = await refundAttemptsFor(db, "appointment_id", appointmentId);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({
    status: "succeeded",
    amount_paise: paid.amount,
    razorpay_payment_id: paid.payment.id,
    razorpay_refund_id: refunds[0].id,
  });

  // A second cancel is refused and sends nothing.
  const sinceAgain = await gateway.seq();
  const again = await cancel(appointmentId);
  expect(again.status).toBeGreaterThanOrEqual(400);
  expect((await gateway.callsSince(sinceAgain)).filter((c) => c.path.endsWith("/refund"))).toHaveLength(0);
  expect(await gateway.refundsFor(paid.payment.id)).toHaveLength(1);

  // The patient's emails (appointmentEmailServer.ts), sent after the
  // response: one booking email at payment and one cancellation, each
  // claimed once in appointment_emails. The QA patient is @example.test, so
  // each is logged as never sent -- a test address is never mailed.
  const emailEvents = async () => {
    const { data } = await db.from("appointment_emails").select("event").eq("appointment_id", appointmentId);
    return (data ?? []).map((r) => r.event as string);
  };
  await expect.poll(emailEvents, { timeout: 30_000 }).toContain("cancelled");
  const events = await emailEvents();
  expect(events).toHaveLength(2);
  expect(events.filter((e) => e === "received" || e === "confirmed")).toHaveLength(1);
  const { data: logged } = await db
    .from("email_log")
    .select("kind, status, reason, subject")
    .eq("kind", "cancellation")
    .ilike("subject", "Cancelled:%")
    .order("created_at", { ascending: false })
    .limit(1);
  expect(logged?.[0]).toMatchObject({ status: "skipped", reason: "test_address" });
});

test("CR-002: cancelled inside the window, nothing reaches the gateway and the session says why", async () => {
  test.setTimeout(90_000);
  // Comfortably inside the window and outside the patient's own cancel
  // cut-off (minutes before the slot), on a whole hour.
  const hoursAhead = Math.max(3, windowHours - 3);
  test.skip(hoursAhead >= windowHours, `the refund window is only ${windowHours}h here; no slot fits inside it`);
  const { id: appointmentId } = await insertBooking(
    db,
    { patient_id: patient.id },
    { slotTime: new Date(wholeHourFromNow(hoursAhead)).toISOString() }
  );
  const paid = await payForSession(patientCtx, appointmentId);
  const since = await gateway.seq();

  const res = await cancel(appointmentId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, refunded: false });

  expect((await gateway.callsSince(since)).filter((c) => c.path.endsWith("/refund")), "no refund call").toHaveLength(0);
  expect(await gateway.refundsFor(paid.payment.id)).toHaveLength(0);
  const row = await refundColumns(appointmentId);
  expect(row).toMatchObject({
    status: "cancelled",
    refund_status: "not_eligible",
    refund_id: null,
    refund_amount_paise: 0,
  });
  // The window that withheld it, never the patient's own reason.
  expect(row.refund_reason).toBe(`Cancelled within ${windowHours} hours of the slot, so no refund was due`);
  expect(await refundAttemptsFor(db, "appointment_id", appointmentId)).toHaveLength(0);
});

test("CR-003: after partial refunds, cancelling refunds only what is left", async () => {
  // QA F-22: a ₹1,999 session refunded ₹200 and ₹100 asked the gateway for
  // the whole ₹1,999 on cancellation -- more than was left on the payment --
  // so it was refused and recorded as a failed refund.
  test.setTimeout(90_000);
  const adminCtx = await apiAs(QA_EMAILS.admin);
  try {
    const { id: appointmentId } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 42 });
    const paid = await payForSession(patientCtx, appointmentId);
    expect(paid.amount).toBeGreaterThan(30_000);
    for (const amountPaise of [20_000, 10_000]) {
      const res = await adminCtx.post(`${BASE}/api/admin/refund-session-partial`, {
        data: { appointmentId, amountPaise, reason: "E2E partial before cancelling" },
      });
      expect(res.status(), await res.text()).toBe(200);
    }
    const since = await gateway.seq();

    const res = await cancel(appointmentId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ success: true, refunded: true });

    const refundCalls = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund"));
    expect(refundCalls).toHaveLength(1);
    expect(refundCalls[0].body).toMatchObject({ amount: paid.amount - 30_000 });
    const row = await refundColumns(appointmentId);
    // The running total: both partials plus the remainder, i.e. all of it.
    expect(row).toMatchObject({ status: "cancelled", refund_status: "processed", refund_amount_paise: paid.amount });
    const attempts = await refundAttemptsFor(db, "appointment_id", appointmentId);
    expect(attempts.map((a) => a.amount_paise).sort((x, y) => x - y)).toEqual(
      [10_000, 20_000, paid.amount - 30_000].sort((x, y) => x - y)
    );
    expect(attempts.every((a) => a.status === "succeeded")).toBe(true);
  } finally {
    await adminCtx.dispose();
  }
});

// --- Home visits -------------------------------------------------------------

const VISIT_PAISE = 200_000;
const TRAVEL_PAISE = 49_900;

/** A home visit paid for and booked through the app's own verify route. The
 *  purchase row is the one create-order writes; making it here keeps the
 *  case off the clinic's service areas and price list. */
async function payForVisit(visitCount: number, daysAhead: number, slotTime?: string) {
  const { data: pack, error: packError } = await db
    .from("home_visit_packages")
    .insert({
      title: "E2E cancel refund visit",
      visit_count: visitCount,
      price_paise: VISIT_PAISE * visitCount,
      visit_duration_minutes: 60,
      validity_days: 90,
      active: false,
    })
    .select("id")
    .single();
  expect(packError, packError?.message).toBeNull();
  const { data: purchase, error } = await db
    .from("home_visit_package_purchases")
    .insert({
      patient_id: patient.id,
      package_id: pack!.id,
      visit_count: visitCount,
      amount_paid_paise: VISIT_PAISE * visitCount,
      travel_fee_paise: TRAVEL_PAISE,
      payment_mode: "prepaid",
    })
    .select("id")
    .single();
  expect(error, error?.message).toBeNull();
  const purchaseId = purchase!.id as string;
  const amount = (VISIT_PAISE + TRAVEL_PAISE) * visitCount;
  const order = await gateway.createOrder(amount, purchaseId);
  await db.from("home_visit_package_purchases").update({ razorpay_order_id: order.id }).eq("id", purchaseId);
  const payment = await gateway.pay(order.id);
  const res = await patientCtx.post(`${BASE}/api/home-visit/verify`, {
    data: {
      homeVisitPurchaseId: purchaseId,
      razorpay_order_id: order.id,
      razorpay_payment_id: payment.id,
      razorpay_signature: checkoutSignature(order.id, payment.id),
      slotDateTime: slotTime ?? new Date(wholeHourFromNow(daysAhead * 24)).toISOString(),
      timezone: "Asia/Kolkata",
      concern: "E2E money flows",
      address: { line1: "1 Test Road", city: "Puttur", state: "Karnataka", pincode: "574201" },
    },
  });
  const body = await res.json();
  expect(res.status(), JSON.stringify(body)).toBe(200);
  expect(body.visitBooked, JSON.stringify(body)).toBe(true);
  const { data: visit } = await db
    .from("appointments")
    .select("id, payment_status")
    .eq("home_visit_purchase_id", purchaseId)
    .single();
  expect(visit!.payment_status).toBe("paid");
  return { purchaseId, visitId: visit!.id as string, paymentId: payment.id, amount };
}

async function purchaseRow(purchaseId: string) {
  const { data } = await db
    .from("home_visit_package_purchases")
    .select("status, visits_used, refund_id, refund_amount_paise")
    .eq("id", purchaseId)
    .single();
  return data!;
}

test("CR-004: a home visit bought on its own is refunded in full, travel included, when cancelled in time", async () => {
  test.setTimeout(90_000);
  const { purchaseId, visitId, paymentId, amount } = await payForVisit(1, 43);

  const res = await cancel(visitId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, refunded: true, refundFailed: false });

  const refunds = await gateway.refundsFor(paymentId);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ amount, status: "processed" });
  expect(await refundColumns(visitId)).toMatchObject({
    status: "cancelled",
    refund_status: "processed",
    refund_id: refunds[0].id,
    refund_amount_paise: amount,
  });
  // Refunded, so the visit is not also there to book again.
  expect(await purchaseRow(purchaseId)).toMatchObject({
    status: "refunded",
    refund_id: refunds[0].id,
    refund_amount_paise: amount,
  });
  const attempts = await refundAttemptsFor(db, "home_visit_purchase_id", purchaseId);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ status: "succeeded", amount_paise: amount, razorpay_refund_id: refunds[0].id });
  const { data: entitlement } = await db
    .from("session_entitlements")
    .select("status, reserved_count")
    .eq("legacy_home_visit_purchase_id", purchaseId)
    .single();
  expect(entitlement).toMatchObject({ status: "refunded", reserved_count: 0 });

  // Neither a second cancel nor the clinic's own button can send it twice.
  expect((await cancel(visitId)).status).toBeGreaterThanOrEqual(400);
  const adminCtx = await apiAs(QA_EMAILS.admin);
  try {
    const again = await adminCtx.post(`${BASE}/api/admin/refund-home-visit-package`, { data: { purchaseId } });
    expect(again.status()).toBe(400);
  } finally {
    await adminCtx.dispose();
  }
  expect(await gateway.refundsFor(paymentId)).toHaveLength(1);
});

test("CR-005: a refund Razorpay refuses is Finance's job, sent again from the session", async ({ browser }) => {
  test.setTimeout(150_000);
  const { purchaseId, visitId, paymentId, amount } = await payForVisit(1, 44);
  await gateway.failNextRefund({ description: "Your account does not have enough balance" });

  const res = await cancel(visitId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  // Cancelled either way; the patient gets the figure, never Razorpay's reason.
  expect(res.body).toMatchObject({ success: true, refunded: false, refundFailed: true, refundPaise: amount });
  expect(JSON.stringify(res.body)).not.toContain("balance");
  expect(await gateway.refundsFor(paymentId)).toHaveLength(0);
  expect(await refundColumns(visitId)).toMatchObject({ status: "cancelled", refund_status: "failed", refund_id: null });
  // Still refundable, and not bookable while the money is on its way back.
  expect(await purchaseRow(purchaseId)).toMatchObject({ status: "active", visits_used: 1, refund_id: null });

  // Finance, because every refund route is `money`: the desk that may send it
  // is told about it, and finds the button on the session the job opens.
  const adminId = await profileIdFor(db, QA_EMAILS.admin);
  const { data: visit } = await db.from("appointments").select("session_code").eq("id", visitId).single();
  const ctx = await browser.newContext();
  try {
    const { error: scopeError } = await db.from("profiles").update({ admin_scope: "finance" }).eq("id", adminId);
    expect(scopeError, scopeError?.message).toBeNull();
    await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Refunds that need you").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });

    await page.goto(`${BASE}/admin/dashboard?section=sessions&tab=all&view=refund_failed`, { waitUntil: "domcontentloaded" });
    await page.getByPlaceholder(/Search patient, therapist, session ID/).filter({ visible: true }).fill(visit!.session_code);
    await page.getByRole("row").filter({ hasText: visit!.session_code }).filter({ visible: true }).first().click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Session Details" });
    await expect(drawer).toContainText("refund it from this session");
    // Reads the session, changes nothing on it: no control that answers 403.
    await expect(drawer.getByRole("button", { name: "Edit address" })).toHaveCount(0);
    await expect(drawer.getByText("Session history")).toHaveCount(0);

    await drawer.getByRole("button", { name: "Send the refund again" }).click();
    await page.getByRole("button", { name: "Send refund", exact: true }).click();
    await expect(drawer).toContainText("Nothing is left to send", { timeout: 45_000 });
    await expect(drawer.getByRole("button", { name: "Send the refund again" })).toHaveCount(0);
  } finally {
    await ctx.close();
    await db.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
  }
  const refunds = await gateway.refundsFor(paymentId);
  expect(refunds).toHaveLength(1);
  expect(refunds[0].amount).toBe(amount);
  // The visit leaves "Refunds that need you" with the money.
  expect(await refundColumns(visitId)).toMatchObject({
    refund_status: "processed",
    refund_id: refunds[0].id,
    refund_amount_paise: amount,
  });
});

test("CR-006: a home visit cancelled late is not refunded, and a pack keeps its visit", async () => {
  test.setTimeout(120_000);
  const { data: settings } = await db.from("site_settings").select("home_visit_cancellation_refund_hours").maybeSingle();
  const visitWindow = settings?.home_visit_cancellation_refund_hours ?? CANCELLATION_FULL_REFUND_HOURS;

  const pack = await payForVisit(3, 45);
  const kept = await cancel(pack.visitId);
  expect(kept.status, JSON.stringify(kept.body)).toBe(200);
  expect(kept.body).toMatchObject({ success: true, refunded: false });
  expect(await gateway.refundsFor(pack.paymentId)).toHaveLength(0);
  expect(await purchaseRow(pack.purchaseId)).toMatchObject({ status: "active", visits_used: 0 });
  expect((await refundColumns(pack.visitId)).refund_status).toBeNull();

  // Inside the window, but with a physiotherapist on it: with nobody
  // confirmed this close, the clinic's own rule refunds it.
  const hoursAhead = Math.max(3, visitWindow - 3);
  test.skip(hoursAhead >= visitWindow, `the home-visit window is only ${visitWindow}h here; no slot fits inside it`);
  const late = await payForVisit(1, 0, new Date(wholeHourFromNow(hoursAhead)).toISOString());
  const { data: therapist } = await db.from("profiles").select("id").eq("email", QA_EMAILS.therapistA).single();
  const { error } = await db.from("appointments").update({ therapist_id: therapist!.id }).eq("id", late.visitId);
  expect(error, error?.message).toBeNull();
  const res = await cancel(late.visitId);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, refunded: false });
  expect(await gateway.refundsFor(late.paymentId)).toHaveLength(0);
  expect(await refundColumns(late.visitId)).toMatchObject({ refund_status: "not_eligible", refund_amount_paise: 0 });
  expect(await purchaseRow(late.purchaseId)).toMatchObject({ status: "active", visits_used: 1 });
});
