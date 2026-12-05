// QA Payment section K (proposed improvements, built): the gateway account's
// behaviour noticed from the app's own records -- a payment held and never
// captured (K1, K2), refunds with no answer (K3, K4), a refund the Razorpay
// balance could not pay (K5, K6) -- and the price saying which country it was
// made for (K7, K8).
//
// Writes append-only webhook and refund-attempt rows, so it runs on a
// disposable project only. Every finding a case raises is cleared again by the
// case itself (a capture event for a held payment, a later successful refund),
// so the staging System Health card does not stay red.
import { test, expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient } from "./helpers";
import { fakeGatewaySkipReason, gateway } from "./fakeGateway";
import { apiAs, createFixtureAccount, insertBooking, payForSession, refundAttemptsFor, type FixtureAccount } from "./moneyFixtures";
import { loadMoneyWatch } from "../src/lib/moneyWatchServer";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only webhook and refund-attempt rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

const HOUR = 3_600_000;
const runTag = `pqk${Date.now()}`;

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
let adminCtx: APIRequestContext;
let originalLimit: number | null = null;

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason();
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "pqwatch");
  patientCtx = await apiAs(patient.email);
  adminCtx = await apiAs(QA_EMAILS.admin);
  originalLimit = ((await db.from("site_settings").select("stuck_refund_alert_minutes").maybeSingle()).data as { stuck_refund_alert_minutes: number | null } | null)?.stuck_refund_alert_minutes ?? null;
});

test.beforeEach(() => {
  test.skip(!!skipReason, skipReason ?? "");
});

test.afterAll(async () => {
  if (db) await db.from("site_settings").update({ stuck_refund_alert_minutes: originalLimit }).not("id", "is", null);
  await patientCtx?.dispose();
  await adminCtx?.dispose();
});

async function webhookEvent(type: "payment.authorized" | "payment.captured", paymentId: string, orderId: string, hoursAgo: number, tag: string) {
  const { error } = await db.from("payment_webhook_events").insert({
    razorpay_event_id: `evt_${runTag}_${tag}`,
    event_type: type,
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    received_at: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    processed_at: new Date().toISOString(),
    payload: { event: type, payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: 49900 } } } },
  });
  expect(error?.message ?? null).toBeNull();
}

async function stuckAttempt(appointmentId: string, paymentId: string, amountPaise: number, minutesAgo: number) {
  const { data, error } = await db
    .from("refund_attempts")
    .insert({
      purpose: "appointment",
      appointment_id: appointmentId,
      razorpay_payment_id: paymentId,
      amount_paise: amountPaise,
      created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  return data!.id as string;
}

test("PQ-K1/K2: a payment authorized an hour ago and never captured is listed with its id, and clears when it is captured", async () => {
  const payId = `pay_${runTag}held`;
  const orderId = `order_${runTag}held`;
  const freshId = `pay_${runTag}fresh`;
  await webhookEvent("payment.authorized", payId, orderId, 3, "heldauth");
  await webhookEvent("payment.authorized", freshId, `order_${runTag}fresh`, 0.1, "freshauth");

  let watch = await loadMoneyWatch(db);
  expect(watch.available).toBe(true);
  const held = watch.staleAuthorizations.find((s) => s.razorpayPaymentId === payId);
  expect(held, "an authorization 3 hours old is listed").toBeTruthy();
  expect(held).toMatchObject({ razorpayOrderId: orderId, amountPaise: 49900 });
  expect(held!.ageMinutes).toBeGreaterThanOrEqual(179);
  expect(watch.staleAuthorizations.map((s) => s.razorpayPaymentId), "six minutes old is still in time").not.toContain(freshId);
  expect(["manual_suspected", "some_waiting"]).toContain(watch.captureMode.status);

  // The hold is collected: a capture event for it (and for the fresh one,
  // so neither leaves a finding on a shared project).
  await webhookEvent("payment.captured", payId, orderId, 0, "heldcap");
  await webhookEvent("payment.captured", freshId, `order_${runTag}fresh`, 0, "freshcap");
  watch = await loadMoneyWatch(db);
  expect(watch.staleAuthorizations.map((s) => s.razorpayPaymentId)).not.toContain(payId);
});

test("PQ-K3/K4: a refund with no answer is queued with its age, and Check with Razorpay releases one the gateway never saw", async () => {
  test.setTimeout(120_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 90 });
  const paid = await payForSession(patientCtx, id);
  const attemptId = await stuckAttempt(id, paid.payment.id, paid.amount, 120);

  let watch = await loadMoneyWatch(db);
  const row = watch.stuckRefunds.find((r) => r.id === attemptId);
  expect(row, "listed in the queue").toBeTruthy();
  expect(row!.ageMinutes).toBeGreaterThanOrEqual(119);
  expect(row!.overLimit, "two hours is past the default hour").toBe(true);

  // K4: the limit is the clinic's own, and a refund inside it is queued but not alerting.
  const set = await adminCtx.post(`${BASE}/api/admin/update-setting`, { data: { key: "stuck_refund_alert_minutes", value: 240 } });
  expect(set.status(), await set.text()).toBe(200);
  watch = await loadMoneyWatch(db);
  expect(watch.stuckLimitMinutes).toBe(240);
  expect(watch.stuckRefunds.find((r) => r.id === attemptId)!.overLimit).toBe(false);
  for (const bad of [0, 4, 10_081, 12.5, "60"]) {
    const res = await adminCtx.post(`${BASE}/api/admin/update-setting`, { data: { key: "stuck_refund_alert_minutes", value: bad } });
    expect(res.status(), `${bad}`).toBe(400);
  }
  await adminCtx.post(`${BASE}/api/admin/update-setting`, { data: { key: "stuck_refund_alert_minutes", value: 60 } });

  // Who may resolve it.
  const asPatient = await patientCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId } });
  expect(asPatient.status()).toBe(403);
  expect((await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId: "nope" } })).status()).toBe(400);
  expect((await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId: "00000000-0000-4000-8000-000000000000" } })).status()).toBe(404);
  const young = await stuckAttempt(id, paid.payment.id, paid.amount, 2);
  expect((await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId: young } })).status(), "a refund still in flight").toBe(409);

  // The gateway has nothing for it: released, nothing sent.
  const since = await gateway.seq();
  const res = await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId } });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ success: true, outcome: "released" });
  expect((await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund")), "nothing is sent from here").toHaveLength(0);
  const [after] = (await refundAttemptsFor(db, "appointment_id", id)).filter((a) => a.id === attemptId);
  expect(after).toMatchObject({ status: "failed" });
  expect(String(after.failure_detail)).toMatch(/Released by an admin/);
  expect((await loadMoneyWatch(db)).stuckRefunds.map((r) => r.id)).not.toContain(attemptId);
  expect((await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId } })).status(), "already answered").toBe(409);
  // Leave nothing queued on a shared project: the young one ages out by being resolved as released.
  await db.from("refund_attempts").update({ status: "failed", resolved_at: new Date().toISOString(), failure_detail: "E2E tidy-up" }).eq("id", young);
});

test("PQ-K3: a refund the gateway did make, whose answer was lost, is recorded against the session", async () => {
  test.setTimeout(120_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 91 });
  const paid = await payForSession(patientCtx, id);
  const attemptId = await stuckAttempt(id, paid.payment.id, paid.amount, 90);
  const gatewayRefund = await gateway.refundDirect(paid.payment.id);

  const res = await adminCtx.post(`${BASE}/api/admin/refunds/resolve-stuck`, { data: { attemptId } });
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ success: true, outcome: "recorded", refundId: gatewayRefund.id });
  const [after] = (await refundAttemptsFor(db, "appointment_id", id)).filter((a) => a.id === attemptId);
  expect(after).toMatchObject({ status: "succeeded", razorpay_refund_id: gatewayRefund.id });
  const { data: mirror } = await db.from("razorpay_refunds").select("status, appointment_id").eq("razorpay_refund_id", gatewayRefund.id).single();
  expect(mirror).toMatchObject({ status: "processed", appointment_id: id });
  expect((await db.from("appointments").select("refund_id").eq("id", id).single()).data).toEqual({ refund_id: gatewayRefund.id });
});

test("PQ-K5/K6: a refund refused for balance raises a warning naming the sum, and it clears once a refund goes through", async () => {
  test.setTimeout(180_000);
  const short = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 92 });
  const shortPaid = await payForSession(patientCtx, short.id);
  await gateway.failNextRefund({ description: "Your account does not have enough balance to carry out the refund operation." });
  const cancel = await patientCtx.post(`${BASE}/api/appointments/cancel`, { data: { appointmentId: short.id, reason: "Plans changed" } });
  expect(cancel.status(), await cancel.text()).toBe(200);
  const [failed] = await refundAttemptsFor(db, "appointment_id", short.id);
  expect(failed).toMatchObject({ status: "failed" });

  let watch = await loadMoneyWatch(db);
  expect(watch.balance.short).toBe(true);
  const waiting = watch.balance.waiting.find((w) => w.attemptId === failed.id);
  expect(waiting, "named in the warning").toBeTruthy();
  expect(waiting!.amountPaise).toBe(shortPaid.amount);
  expect(watch.balance.neededPaise).toBeGreaterThanOrEqual(shortPaid.amount);

  // The balance is topped up: the next refund goes through, and the warning is gone.
  const fine = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 93 });
  await payForSession(patientCtx, fine.id);
  const ok = await patientCtx.post(`${BASE}/api/appointments/cancel`, { data: { appointmentId: fine.id, reason: "Plans changed" } });
  expect(ok.status(), await ok.text()).toBe(200);
  watch = await loadMoneyWatch(db);
  expect(watch.balance.waiting.map((w) => w.attemptId)).not.toContain(failed.id);
});

test("PQ-K7/K8: the quote names the country and currency it priced, and a wrong account country is corrected through the reviewed phone change", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 94 });
  const quote = await patientCtx.post(`${BASE}/api/appointments/quote`, { data: { appointmentId: id } });
  expect(quote.status(), await quote.text()).toBe(200);
  const home = await quote.json();
  expect(home.country, "an Indian number is priced for India").toBe("IN");
  expect(home.pricing ?? null).toBeNull();

  // The same patient with a US number is priced for the US, whatever the IP says.
  await db.from("profiles").update({ phone: "+14155550123" }).eq("id", patient.id);
  const abroad = await (await patientCtx.post(`${BASE}/api/appointments/quote`, { data: { appointmentId: id } })).json();
  expect(abroad.country).toBe("US");
  await db.from("profiles").update({ phone: "+919876543210" }).eq("id", patient.id);

  // K8: the correction is a phone change a person reviews -- gated, and a
  // patient cannot write the profile's phone directly.
  const { GATED_PROFILE_FIELDS } = await import("../src/lib/gatedProfileFields");
  expect(GATED_PROFILE_FIELDS.patient).toContain("phone");
});
