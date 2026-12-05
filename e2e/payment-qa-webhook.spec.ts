// QA Payment scenarios, section D (the webhook) and the races in section C
// (double-tap Pay, verify racing the webhook): the rows gateway-webhook-
// recovery.spec.ts does not already drive. Signed with the dev server's own
// RAZORPAY_WEBHOOK_SECRET; payments come from the loopback fake gateway.
//
// Writes append-only webhook and payment rows, so it runs on a disposable
// project only. Event ids start `evt_pq` so scripts/clean-e2e-residue.mjs can
// find the unattributed fixture payments they leave.
import { test, expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { BASE, adminClient } from "./helpers";
import { capturedEvent, fakeGatewaySkipReason, gateway, postWebhook } from "./fakeGateway";
import {
  apiAs,
  createFixtureAccount,
  createSessionOrder,
  insertBooking,
  paymentsForOrder,
  verifySession,
  type FixtureAccount,
} from "./moneyFixtures";
import { loadAccountingHealth } from "../src/lib/accountingHealth";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only webhook and payment rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
const runTag = `pqwh${Date.now()}`;
const liveBookings: string[] = [];

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason({ webhook: true });
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "pqwebhook");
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

async function eventRows(eventId: string) {
  const { data } = await db
    .from("payment_webhook_events")
    .select("id, event_type, processed_at, processing_error, razorpay_payment_id, received_at")
    .eq("razorpay_event_id", eventId);
  return data ?? [];
}

async function booking(id: string) {
  const { data } = await db.from("appointments").select("payment_status, razorpay_payment_id, paid_at, status").eq("id", id).single();
  return data!;
}

test("PQ-D1 (D3, D4): the signature is checked against the raw bytes, so a re-serialised body is refused and spends nothing", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 71 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);
  const payment = await gateway.pay(orderId);
  const event = capturedEvent(payment);
  const eventId = `evt_${runTag}_raw`;

  // Signed over the compact bytes, delivered pretty-printed: what a proxy
  // that re-serialises the body would do. Same JSON, different bytes.
  const compact = JSON.stringify(event);
  const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!).update(compact).digest("hex");
  const res = await fetch(`${BASE}/api/razorpay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-event-id": eventId, "x-razorpay-signature": signature },
    body: JSON.stringify(event, null, 2),
  });
  expect(res.status, "a re-serialised body is not accepted").toBe(400);
  expect(await eventRows(eventId), "and nothing is recorded as processed").toHaveLength(0);
  expect((await booking(id)).payment_status).toBe("unpaid");

  // No signature header at all.
  const bare = await fetch(`${BASE}/api/razorpay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-event-id": eventId },
    body: compact,
  });
  expect(bare.status).toBe(400);
  // A wrong secret.
  const wrong = await postWebhook(event, { eventId, secret: "whsec-not-ours" });
  expect(wrong.status).toBe(400);
  expect(await eventRows(eventId)).toHaveLength(0);
  expect(await paymentsForOrder(db, orderId)).toHaveLength(0);

  // The same bytes, signed properly, go through.
  const ok = await postWebhook(event, { eventId });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  expect((await booking(id)).payment_status).toBe("paid");
});

test("PQ-D2 (D10): an event type the app does not act on is recorded, ignored and answered 200", async () => {
  const eventId = `evt_${runTag}_unknown`;
  const res = await postWebhook(
    { entity: "event", event: "settlement.processed", payload: { settlement: { entity: { id: "setl_x" } } }, created_at: 1 },
    { eventId }
  );
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ received: true, processed: false });
  const [row] = await eventRows(eventId);
  expect(row.event_type).toBe("settlement.processed");
  expect(row.processed_at).toBeTruthy();
  expect(row.processing_error).toBeNull();
});

test("PQ-D3 (D6, D7, D8): a delivery mid-flight is 409, a retryable failure is reprocessed on the same row, and the row can be neither deleted nor re-identified", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 72 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);
  const payment = await gateway.pay(orderId);
  const event = capturedEvent(payment);
  const eventId = `evt_${runTag}_retry`;

  // D6: another delivery of this event is still working on it (no outcome
  // yet, received a moment ago). Not a 2xx: if that one dies, this retry is
  // the only way the capture lands.
  const { data: inserted, error: insertError } = await db
    .from("payment_webhook_events")
    .insert({
      razorpay_event_id: eventId,
      event_type: "payment.captured",
      razorpay_order_id: orderId,
      razorpay_payment_id: payment.id,
      payload: event,
    })
    .select("id")
    .single();
  expect(insertError?.message ?? null).toBeNull();
  const inFlight = await postWebhook(event, { eventId });
  expect(inFlight.status).toBe(409);
  expect((await booking(id)).payment_status).toBe("unpaid");

  // D7: the first attempt failed retryably -- the outcome is written on the row.
  const failed = await db
    .from("payment_webhook_events")
    .update({ processed_at: new Date().toISOString(), processing_error: "retryable: record_payment_capture failed" })
    .eq("id", inserted!.id);
  expect(failed.error?.message ?? null).toBeNull();
  const retry = await postWebhook(event, { eventId });
  expect(retry.status, JSON.stringify(retry.body)).toBe(200);
  expect(retry.body).toMatchObject({ processed: true, applied: true });
  const rows = await eventRows(eventId);
  expect(rows, "reprocessed on the same row, not a second one").toHaveLength(1);
  expect(rows[0].id).toBe(inserted!.id);
  expect(rows[0].processing_error).toBeNull();
  expect((await booking(id)).payment_status).toBe("paid");

  // …and now it is a plain duplicate.
  const again = await postWebhook(event, { eventId });
  expect(again.body).toMatchObject({ received: true, duplicate: true });

  // D8: the row is the dedup, so it is never deleted and its identity is frozen.
  const del = await db.from("payment_webhook_events").delete().eq("id", inserted!.id);
  expect(del.error, "a webhook event cannot be deleted").toBeTruthy();
  const rename = await db.from("payment_webhook_events").update({ razorpay_event_id: `${eventId}_x` }).eq("id", inserted!.id);
  expect(rename.error, "its event id is frozen").toBeTruthy();
  const retype = await db.from("payment_webhook_events").update({ event_type: "payment.failed" }).eq("id", inserted!.id);
  expect(retype.error, "its type is frozen").toBeTruthy();
  expect(await eventRows(eventId)).toHaveLength(1);
});

test("PQ-D4 (D9): a capture that matches no booking or purchase is recorded, and System Health lists it", async () => {
  test.setTimeout(90_000);
  const order = await gateway.createOrder(54300, `pq-orphan-${runTag}`);
  const payment = await gateway.pay(order.id);
  const res = await postWebhook(capturedEvent(payment), { eventId: `evt_${runTag}_orphan` });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const { data: rows } = await db
    .from("payments")
    .select("purpose, status, razorpay_payment_id, target_appointment_id, target_package_purchase_id")
    .eq("razorpay_order_id", order.id);
  expect(rows).toHaveLength(1);
  expect(rows![0]).toMatchObject({ purpose: "other", status: "captured", razorpay_payment_id: payment.id });
  expect(rows![0].target_appointment_id).toBeNull();
  const health = await loadAccountingHealth(db);
  expect(health.available).toBe(true);
  expect(health.unmatchedPayments.map((p) => p.razorpayPaymentId)).toContain(payment.id);
});

test("PQ-C6 (C5, C6): a double-tapped Pay makes one order, and verify racing the webhook captures exactly once", async () => {
  test.setTimeout(120_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 73 });
  liveBookings.push(id);
  const since = await gateway.seq();

  // C5: two Pay taps at once.
  const [a, b] = await Promise.all([
    patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } }),
    patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } }),
  ]);
  const statuses = [a.status(), b.status()].sort();
  expect(statuses.every((s) => s === 200 || s === 409), `tap statuses ${statuses}`).toBe(true);
  expect(statuses).toContain(200);
  const bodies = [await a.json(), await b.json()];
  const orderIds = new Set(bodies.map((x) => x.orderId).filter(Boolean));
  expect(orderIds.size, "both taps resolve to one order").toBe(1);
  // The booking points at the one order both taps were handed. (The loser's
  // own gateway order, made before the swap, is never offered to anyone: it is
  // an unpaid order Razorpay expires, not a second way to pay.)
  const created = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path === "/v1/orders");
  expect(created.length, "one or two orders created, never more").toBeLessThanOrEqual(2);
  expect((await db.from("appointments").select("razorpay_order_id").eq("id", id).single()).data).toEqual({
    razorpay_order_id: [...orderIds][0],
  });

  // C6: the browser callback and the webhook land together.
  const orderId = [...orderIds][0] as string;
  const payment = await gateway.pay(orderId);
  const [verified, hook] = await Promise.all([
    verifySession(patientCtx, id, orderId, payment.id),
    postWebhook(capturedEvent(payment), { eventId: `evt_${runTag}_race` }),
  ]);
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);
  expect(hook.status, JSON.stringify(hook.body)).toBe(200);
  const recorded = await paymentsForOrder(db, orderId);
  expect(recorded, "exactly one capture").toHaveLength(1);
  const row = await booking(id);
  expect(row).toMatchObject({ payment_status: "paid", razorpay_payment_id: payment.id });
  const stamp = row.paid_at;
  await verifySession(patientCtx, id, orderId, payment.id);
  expect((await booking(id)).paid_at, "paid once, stamped once").toBe(stamp);
});
