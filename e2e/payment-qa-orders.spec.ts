// QA Payment scenarios, sections A, C and E (order creation, verify and
// capture, a second payment): the rows the existing gateway specs do not
// already drive. Every case talks to the app's HTTP routes and to the
// loopback fake gateway (e2e/fake-razorpay.mjs), never a real Razorpay.
//
// Writes append-only payment and webhook rows, so it runs on a disposable
// project only (the same opt-in as gateway-payment-capture.spec.ts).
import { test, expect, request as pwRequest, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient, clinicSlot } from "./helpers";
import { capturedEvent, checkoutSignature, fakeGatewaySkipReason, gateway, postWebhook } from "./fakeGateway";
import {
  apiAs,
  createFixtureAccount,
  createSessionOrder,
  insertBooking,
  paymentsForOrder,
  verifySession,
  type FixtureAccount,
} from "./moneyFixtures";
import { SESSION_FEE_PAISE } from "../src/lib/pricing";
import { accountingProblemCount, loadAccountingHealth } from "../src/lib/accountingHealth";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only payment rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
const runTag = `pq${Date.now()}`;
const liveBookings: string[] = [];

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason({ webhook: true });
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "pqorders");
  patientCtx = await apiAs(patient.email);
});

test.beforeEach(() => {
  test.skip(!!skipReason, skipReason ?? "");
});

test.afterAll(async () => {
  // Every paid booking is refunded on the way out: more than the 30 s a hook gets.
  test.setTimeout(180_000);
  for (const id of liveBookings) {
    await patientCtx?.post(`${BASE}/api/appointments/cancel`, { data: { appointmentId: id, reason: "E2E tidy-up" } });
  }
  await patientCtx?.dispose();
});

async function appointment(id: string) {
  const { data } = await db
    .from("appointments")
    .select("status, payment_status, razorpay_order_id, razorpay_payment_id, paid_at, amount_paid_paise, therapist_id")
    .eq("id", id)
    .single();
  return data!;
}

const pastSlot = (daysAgo: number, hour: number) => clinicSlot(-daysAgo, hour);

test("PQ-A1 (A2, A13): the order is priced by the server whatever the body says, and a malformed body is a 400", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 60 });
  liveBookings.push(id);
  const since = await gateway.seq();

  // A body that tries every lever a browser has: an amount, a category, a
  // duration and a therapist. None is read.
  const res = await patientCtx.post(`${BASE}/api/razorpay/create-order`, {
    data: {
      appointmentId: id,
      amount: 100,
      amount_paise: 100,
      amountPaise: 100,
      category_id: "00000000-0000-0000-0000-000000000000",
      duration_minutes: 5,
      durationMinutes: 5,
      therapist_id: "00000000-0000-0000-0000-000000000000",
      therapistId: "00000000-0000-0000-0000-000000000000",
      payment_status: "paid",
    },
  });
  const body = await res.json();
  expect(res.status(), JSON.stringify(body)).toBe(200);
  expect(body.amount).toBe(SESSION_FEE_PAISE);
  const orders = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path === "/v1/orders");
  expect(orders).toHaveLength(1);
  expect(orders[0].body).toMatchObject({ amount: SESSION_FEE_PAISE, currency: "INR" });
  const row = await appointment(id);
  expect(row).toMatchObject({ payment_status: "unpaid", therapist_id: null, amount_paid_paise: SESSION_FEE_PAISE });

  // A malformed body is the caller's mistake, never a 500.
  const bad = await patientCtx.post(`${BASE}/api/razorpay/create-order`, {
    headers: { "Content-Type": "application/json" },
    data: "{ not json",
  });
  expect(bad.status()).toBe(400);
  const verifyBad = await patientCtx.post(`${BASE}/api/razorpay/verify`, {
    headers: { "Content-Type": "application/json" },
    data: "{ not json",
  });
  expect(verifyBad.status()).toBe(400);
  const noId = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: {} });
  expect(noId.status()).toBe(400);
});

test("PQ-A2 (A5, A8, J1): who may open an order: signed out 401, suspended or not a patient 403, someone else's booking 404", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 61 });
  liveBookings.push(id);

  const anonymous = await pwRequest.newContext();
  try {
    const res = await anonymous.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } });
    expect(res.status()).toBe(401);
    expect(await res.text()).not.toMatch(/admin\/dashboard/);
  } finally {
    await anonymous.dispose();
  }

  // Another patient's booking is "not found", not "forbidden" -- it names nothing.
  const stranger = await apiAs(QA_EMAILS.patientA);
  try {
    const res = await stranger.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } });
    expect(res.status()).toBe(404);
  } finally {
    await stranger.dispose();
  }
  expect((await appointment(id)).razorpay_order_id, "no order was minted for the stranger's attempt").toBeNull();

  // A therapist account cannot check out.
  const therapist = await apiAs(QA_EMAILS.therapistA);
  try {
    const res = await therapist.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } });
    expect(res.status()).toBe(403);
  } finally {
    await therapist.dispose();
  }

  // A suspended patient is refused, and nothing is minted.
  const suspended = await createFixtureAccount(db, "patient", "pqsuspended");
  const { id: suspendedBooking } = await insertBooking(db, { patient_id: suspended.id }, { daysAhead: 62 });
  await db.from("profiles").update({ active: false }).eq("id", suspended.id);
  const suspendedCtx = await apiAs(suspended.email);
  try {
    const res = await suspendedCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: suspendedBooking } });
    expect(res.status()).toBe(403);
    expect((await res.json()).error).toMatch(/suspended/i);
  } finally {
    await suspendedCtx.dispose();
  }
  expect((await appointment(suspendedBooking)).razorpay_order_id).toBeNull();
});

test("PQ-A3 (A5, A6): a cancelled booking and a completed no-show are not payable; a completed, unpaid session is", async () => {
  test.setTimeout(90_000);
  // Cancelled: refused with the stable code the wizard reads.
  const cancelled = await insertBooking(db, { patient_id: patient.id, status: "cancelled" }, { daysAhead: 63 });
  const refusedCancelled = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: cancelled.id } });
  expect(refusedCancelled.status()).toBe(409);
  expect((await refusedCancelled.json()).code).toBe("not_payable");

  // Delivered and unpaid: the patient can settle it from the card (A6).
  const completed = await insertBooking(
    db,
    { patient_id: patient.id, status: "completed", completed_at: pastSlot(2, 11) },
    { slotTime: pastSlot(2, 10) }
  );
  const allowed = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: completed.id } });
  const allowedBody = await allowed.json();
  expect(allowed.status(), JSON.stringify(allowedBody)).toBe(200);
  expect(allowedBody.amount).toBe(SESSION_FEE_PAISE);

  // A completed no-show is the clinic's call: no order for the patient to pay.
  const noShow = await insertBooking(
    db,
    { patient_id: patient.id, status: "completed", no_show: true, completed_at: pastSlot(3, 11) },
    { slotTime: pastSlot(3, 10) }
  );
  const refusedNoShow = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: noShow.id } });
  expect(refusedNoShow.status(), "a no-show is not charged online").toBe(409);
  expect((await refusedNoShow.json()).code).toBe("not_payable");
  expect((await appointment(noShow.id)).razorpay_order_id).toBeNull();
});

test("PQ-C1 (C2, C3): a missing or foreign signature, or a payment from another order, confirms nothing", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 64 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);
  const other = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 65 });
  liveBookings.push(other.id);
  const otherOrder = await createSessionOrder(patientCtx, other.id);
  const payment = await gateway.pay(orderId);
  const otherPayment = await gateway.pay(otherOrder.orderId);

  // Missing pieces.
  const missing = await patientCtx.post(`${BASE}/api/razorpay/verify`, {
    data: { appointmentId: id, razorpay_order_id: orderId, razorpay_payment_id: payment.id },
  });
  expect(missing.status()).toBe(400);
  expect((await missing.json()).error).toMatch(/Missing payment details/);

  // The right payment, a signature of the wrong length and of the right length.
  expect((await verifySession(patientCtx, id, orderId, payment.id, "short")).status).toBe(400);
  expect((await verifySession(patientCtx, id, orderId, payment.id, "0".repeat(64))).status).toBe(400);

  // A payment that belongs to the other order, signed correctly for *that*
  // order, presented against this one: the order id does not match this
  // booking, and a signature over (this order | other payment) is one only
  // Razorpay's secret could have produced.
  const crossOrder = await verifySession(patientCtx, id, otherOrder.orderId, otherPayment.id);
  expect(crossOrder.status).toBe(400);
  expect(String(crossOrder.body.error)).toMatch(/Order mismatch/);
  const crossPayment = await verifySession(
    patientCtx,
    id,
    orderId,
    otherPayment.id,
    checkoutSignature(otherOrder.orderId, otherPayment.id)
  );
  expect(crossPayment.status).toBe(400);
  expect(String(crossPayment.body.error)).toMatch(/Signature verification failed/);

  for (const bookingId of [id, other.id]) {
    expect((await appointment(bookingId)).payment_status).toBe("unpaid");
  }
  expect(await paymentsForOrder(db, orderId)).toHaveLength(0);
  expect(await paymentsForOrder(db, otherOrder.orderId)).toHaveLength(0);
});

test("PQ-C2 (C7): a capture against a cancelled booking is recorded for review and never revives it", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 66 });
  const { orderId } = await createSessionOrder(patientCtx, id);
  const payment = await gateway.pay(orderId);
  // The booking is cancelled while the sheet is open.
  await db.from("appointments").update({ status: "cancelled", cancellation_reason: "E2E cancelled mid-checkout" }).eq("id", id);

  const verified = await verifySession(patientCtx, id, orderId, payment.id);
  expect(verified.status, "the patient is told to contact us, not that it worked").toBe(409);
  expect(String(verified.body.error)).toContain(payment.id);
  const after = await appointment(id);
  expect(after.status, "a cancelled booking is not revived").toBe("cancelled");
  expect(after.payment_status, "but the money is on the record for a person to refund").toBe("paid");
  expect(after.razorpay_payment_id).toBe(payment.id);

  // The webhook for the same capture does not revive it either.
  const hook = await postWebhook(capturedEvent(payment), { eventId: `evt_${runTag}_cancelled` });
  expect(hook.status, JSON.stringify(hook.body)).toBe(200);
  expect((await appointment(id)).status).toBe("cancelled");
});

test("PQ-C3 (C8): a capture for a different amount than the order is recorded as the gateway took it, and the booking's own figure is not rewritten", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 67 });
  liveBookings.push(id);
  const { orderId, amount } = await createSessionOrder(patientCtx, id);
  const capturedAmount = amount - 100;
  const payment = await gateway.pay(orderId, { amount: capturedAmount });
  expect(payment.amount).toBe(capturedAmount);

  const hook = await postWebhook(capturedEvent(payment), { eventId: `evt_${runTag}_amount` });
  expect(hook.status, JSON.stringify(hook.body)).toBe(200);
  // What the gateway took is on the payments row, in the column made for it.
  const rows = await paymentsForOrder(db, orderId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ captured_amount_paise: capturedAmount, status: "captured" });
  // What the order asked for stays on the booking: the capture does not
  // rewrite it to agree, so the difference remains visible.
  expect((await appointment(id)).amount_paid_paise).toBe(amount);

  // The browser callback arriving afterwards changes neither figure.
  const late = await verifySession(patientCtx, id, orderId, payment.id);
  expect(late.status, JSON.stringify(late.body)).toBe(200);
  const [still] = await paymentsForOrder(db, orderId);
  expect(still).toMatchObject({ captured_amount_paise: capturedAmount, amount_paise: rows[0].amount_paise });
  expect((await appointment(id)).amount_paid_paise).toBe(amount);
});

test("PQ-C4 (C9): a payment id cannot be attached to a second booking", async () => {
  test.setTimeout(90_000);
  const first = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 68 });
  liveBookings.push(first.id);
  const second = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 69 });
  liveBookings.push(second.id);
  const firstOrder = await createSessionOrder(patientCtx, first.id);
  const secondOrder = await createSessionOrder(patientCtx, second.id);
  const payment = await gateway.pay(firstOrder.orderId);
  const verified = await verifySession(patientCtx, first.id, firstOrder.orderId, payment.id);
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);

  // The money record refuses the same payment id twice, whoever writes it
  // (the unique index on payments.razorpay_payment_id).
  const direct = await db.from("payments").insert({
    patient_id: patient.id,
    purpose: "other",
    razorpay_order_id: `order_dup_${runTag}`,
    razorpay_payment_id: payment.id,
    amount_paise: 100,
    status: "captured",
  });
  expect(direct.error?.code, "unique index on payments.razorpay_payment_id").toBe("23505");

  // And through the route: a signature that is genuine for the second order and the first payment
  // (only Razorpay can sign that, so this is the worst case a bug could meet).
  await verifySession(
    patientCtx,
    second.id,
    secondOrder.orderId,
    payment.id,
    checkoutSignature(secondOrder.orderId, payment.id)
  );
  const { data: rows } = await db.from("payments").select("razorpay_order_id").eq("razorpay_payment_id", payment.id);
  expect(rows, "one payments row for the payment, on the order it was made for").toEqual([{ razorpay_order_id: firstOrder.orderId }]);
  expect(await paymentsForOrder(db, secondOrder.orderId)).toHaveLength(0);
});

test("PQ-C5 (C12): paying a completed, unpaid session marks it paid and confirms or assigns nothing", async () => {
  test.setTimeout(90_000);
  const completed = await insertBooking(
    db,
    { patient_id: patient.id, status: "completed", completed_at: pastSlot(4, 11) },
    { slotTime: pastSlot(4, 10) }
  );
  const { orderId } = await createSessionOrder(patientCtx, completed.id);
  const payment = await gateway.pay(orderId);
  const verified = await verifySession(patientCtx, completed.id, orderId, payment.id);
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);
  const row = await appointment(completed.id);
  expect(row).toMatchObject({ status: "completed", payment_status: "paid", razorpay_payment_id: payment.id, therapist_id: null });
  const stamp = row.paid_at;
  expect(stamp).toBeTruthy();

  const replay = await verifySession(patientCtx, completed.id, orderId, payment.id);
  expect(replay.status).toBe(200);
  expect((await appointment(completed.id)).paid_at, "a replay does not move the arrival time").toBe(stamp);
  expect(await paymentsForOrder(db, orderId)).toHaveLength(1);
});

test("PQ-E1 (E6): paying the same booking twice leaves the second payment visible, not silently kept", async () => {
  test.setTimeout(120_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 70 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);
  const first = await gateway.pay(orderId);
  // A second payment lands on the same order (a second tab, a stuck sheet).
  const second = await gateway.pay(orderId);
  expect(second.id).not.toBe(first.id);

  const verified = await verifySession(patientCtx, id, orderId, first.id);
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);
  const hook = await postWebhook(capturedEvent(second), { eventId: `evt_${runTag}_twice` });
  expect(hook.status, JSON.stringify(hook.body)).toBe(200);

  // The booking keeps its first payment and is not stamped again.
  const row = await appointment(id);
  expect(row.razorpay_payment_id).toBe(first.id);
  expect(row.payment_status).toBe("paid");

  // The money record holds the first payment; the second is on no row, so
  // System Health lists it as a payment taken twice, with its id, to refund.
  const recorded = await paymentsForOrder(db, orderId);
  expect(recorded.map((r) => r.razorpay_payment_id)).toEqual([first.id]);
  const health = await loadAccountingHealth(db);
  const surplus = health.duplicatePayments.find((p) => p.razorpayPaymentId === second.id);
  expect(surplus, "the second payment is surfaced").toBeTruthy();
  expect(surplus).toMatchObject({ razorpayOrderId: orderId, amountPaise: second.amount });
  expect(health.duplicatePayments.find((p) => p.razorpayPaymentId === first.id), "the recorded payment is not").toBeUndefined();
  expect(accountingProblemCount(health)).toBeGreaterThan(0);

  // Refunded in full at the gateway (the refund webhook mirrors it): resolved.
  const { error: mirrorError } = await db.from("razorpay_refunds").insert({
    razorpay_refund_id: `rfnd_${runTag}dup`,
    razorpay_payment_id: second.id,
    amount_paise: second.amount,
    status: "processed",
    source: "razorpay",
    applied: "needs_review",
  });
  expect(mirrorError?.message ?? null).toBeNull();
  const after = await loadAccountingHealth(db);
  expect(after.duplicatePayments.find((p) => p.razorpayPaymentId === second.id), "clears once refunded in full").toBeUndefined();
});
