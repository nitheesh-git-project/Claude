// QA Payment scenarios, section E (a failed payment, tries) and section J
// (security): who may call the payment routes and what they are told, that
// the gateway's secret never leaves the server, and that a burst at checkout
// is answered "try again" rather than a bare refusal.
//
// Writes append-only failure-log rows, so it runs on a disposable project
// only. The rate-limit case spends one fixture patient's own checkout bucket.
import { test, expect, request as pwRequest, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BASE, QA_EMAILS, adminClient } from "./helpers";
import { fakeGatewaySkipReason, gateway } from "./fakeGateway";
import { apiAs, createFixtureAccount, createSessionOrder, insertBooking, type FixtureAccount } from "./moneyFixtures";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only payment rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
const liveBookings: string[] = [];

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason();
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "pqsecurity");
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

test("PQ-E2 (E1, E2, E4): a declined payment leaves the booking unpaid and payable, is logged without more than it needs, and our own 5xx counts as a try", async () => {
  test.setTimeout(90_000);
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 74 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);

  // Razorpay's payment.failed callback, as the browser reports it.
  const failure = await patientCtx.post(`${BASE}/api/razorpay/log-payment-failure`, {
    data: {
      appointmentId: id,
      amountPaise: 199900,
      razorpayOrderId: orderId,
      razorpayPaymentId: "pay_declined_1",
      errorCode: "BAD_REQUEST_ERROR",
      errorReason: "payment_failed",
      errorDescription: "x".repeat(900),
      // Nothing outside the fields the log needs is kept.
      cardNumber: "4111111111111111",
      email: "someone@example.com",
    },
  });
  expect(failure.status()).toBe(200);
  const { data: logged } = await db.from("payment_failure_log").select("*").eq("appointment_id", id);
  expect(logged).toHaveLength(1);
  const entry = logged![0] as Record<string, unknown>;
  expect(entry.patient_id, "the patient is the session's, never the body's").toBe(patient.id);
  expect((entry.error_description as string).length, "free text is bounded").toBeLessThanOrEqual(500);
  const stored = JSON.stringify(entry);
  expect(stored).not.toContain("4111111111111111");
  expect(stored).not.toContain("someone@example.com");

  // The booking is still a request, unpaid, and the patient can try again.
  const { data: row } = await db.from("appointments").select("status, payment_status").eq("id", id).single();
  expect(row).toEqual({ status: "requested", payment_status: "unpaid" });
  const retry = await createSessionOrder(patientCtx, id);
  expect(retry.orderId, "the same open order is offered again, at the same price").toBe(orderId);

  // Reporting a failure against someone else's booking is refused; a signed-out caller is 401.
  const stranger = await apiAs(QA_EMAILS.patientA);
  try {
    const res = await stranger.post(`${BASE}/api/razorpay/log-payment-failure`, { data: { appointmentId: id } });
    expect(res.status()).toBe(404);
  } finally {
    await stranger.dispose();
  }
  const anonymous = await pwRequest.newContext();
  try {
    const res = await anonymous.post(`${BASE}/api/razorpay/log-payment-failure`, { data: { appointmentId: id } });
    expect(res.status()).toBe(401);
  } finally {
    await anonymous.dispose();
  }
  const malformed = await patientCtx.post(`${BASE}/api/razorpay/log-payment-failure`, {
    headers: { "Content-Type": "application/json" },
    data: "{ nope",
  });
  expect(malformed.status()).toBe(400);

  // E4: a try that ended on our own server error is a recorded try.
  const before = await db.from("checkout_payment_tries").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  const tried = await patientCtx.post(`${BASE}/api/patient/payment-try`, {
    data: { flow: "online", outcome: "server_error", appointmentId: id },
  });
  expect(tried.status(), await tried.text()).toBe(200);
  const after = await db.from("checkout_payment_tries").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  expect((after.count ?? 0) - (before.count ?? 0)).toBe(1);
  // …and cannot be recorded against a booking that is not the caller's.
  const foreign = await patientCtx.post(`${BASE}/api/patient/payment-try`, {
    data: { flow: "online", outcome: "failed", appointmentId: "00000000-0000-4000-8000-000000000000" },
  });
  expect(foreign.status()).toBe(404);
});

test("PQ-J1 (J1, J2): every payment route answers a signed-out caller 401, and a payment that is not yours is not found", async () => {
  test.setTimeout(90_000);
  const anonymous = await pwRequest.newContext();
  try {
    for (const path of ["/api/razorpay/create-order", "/api/razorpay/verify", "/api/patient/payment-try"]) {
      const res = await anonymous.post(`${BASE}${path}`, { data: {} });
      expect(res.status(), path).toBe(401);
      expect(await res.text(), `${path} names nothing about the back office`).not.toMatch(/admin\/(dashboard|login)/);
    }
    // The webhook has no session: its signature is its door.
    const hook = await anonymous.post(`${BASE}/api/razorpay/webhook`, { data: { event: "payment.captured" } });
    expect(hook.status()).toBe(400);
    // An admin refund route, signed out.
    for (const path of ["/api/admin/refund-session-partial", "/api/admin/refund-package", "/api/admin/refund-home-visit-package"]) {
      const res = await anonymous.post(`${BASE}${path}`, { data: {} });
      expect([401, 403], path).toContain(res.status());
    }
  } finally {
    await anonymous.dispose();
  }

  // A patient cannot drive the admin refund routes.
  for (const path of ["/api/admin/refund-session-partial", "/api/admin/refund-package", "/api/admin/refund-home-visit-package"]) {
    const res = await patientCtx.post(`${BASE}${path}`, { data: {} });
    expect(res.status(), path).toBe(403);
    expect(await res.text(), `${path} does not name the dashboard to a patient`).not.toMatch(/admin\/dashboard/);
  }

  // Another patient's booking: verify and create-order both answer "not found".
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 75 });
  liveBookings.push(id);
  const { orderId } = await createSessionOrder(patientCtx, id);
  const payment = await gateway.pay(orderId);
  const stranger = await apiAs(QA_EMAILS.patientA);
  try {
    const res = await stranger.post(`${BASE}/api/razorpay/verify`, {
      data: { appointmentId: id, razorpay_order_id: orderId, razorpay_payment_id: payment.id, razorpay_signature: "x" },
    });
    expect(res.status()).toBe(404);
  } finally {
    await stranger.dispose();
  }
});

test("PQ-J2 (J3): the gateway's secret and the service key are in no client file or response", async () => {
  test.setTimeout(120_000);
  const secrets = {
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  for (const [name, value] of Object.entries(secrets)) {
    expect(value, `${name} is configured for this run`).toBeTruthy();
  }

  // The rule in the source: no NEXT_PUBLIC_ variable is named for a secret.
  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return /\.(ts|tsx|mjs)$/.test(entry.name) ? [path] : [];
    });
  }
  const offenders = walk("src").filter((file) =>
    /NEXT_PUBLIC_[A-Z0-9_]*(SECRET|SERVICE_ROLE|WEBHOOK|PRIVATE)/.test(readFileSync(file, "utf8"))
  );
  expect(offenders, "no NEXT_PUBLIC_ name is a secret").toEqual([]);
  expect(readFileSync(".env.example", "utf8")).not.toMatch(/^NEXT_PUBLIC_[A-Z0-9_]*(SECRET|SERVICE_ROLE)/m);

  // What a browser is actually sent: the pages a patient pays from, and every
  // script they load.
  const anonymous = await pwRequest.newContext();
  const seen = new Set<string>();
  const bodies: { url: string; text: string }[] = [];
  try {
    for (const page of ["/", "/book", "/login", "/get-started"]) {
      const res = await anonymous.get(`${BASE}${page}`, { failOnStatusCode: false });
      const html = await res.text();
      bodies.push({ url: page, text: html });
      for (const match of html.matchAll(/(?:src|href)="(\/_next\/[^"]+\.js[^"]*)"/g)) {
        if (seen.has(match[1]) || seen.size > 60) continue;
        seen.add(match[1]);
        const js = await anonymous.get(`${BASE}${match[1]}`, { failOnStatusCode: false });
        bodies.push({ url: match[1], text: await js.text() });
      }
    }
  } finally {
    await anonymous.dispose();
  }
  expect(bodies.length).toBeGreaterThan(4);
  for (const { url, text } of bodies) {
    for (const [name, value] of Object.entries(secrets)) {
      expect(text.includes(value!), `${name} must not appear in ${url}`).toBe(false);
    }
  }

  // And not in what the payment routes answer.
  const { id } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 76 });
  liveBookings.push(id);
  const res = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: { appointmentId: id } });
  const text = await res.text();
  for (const [name, value] of Object.entries(secrets)) {
    expect(text.includes(value!), `${name} must not appear in create-order's answer`).toBe(false);
  }
});

test("PQ-J3 (J6): a burst at checkout is answered 429 with a way forward, from the account's own bucket", async () => {
  test.setTimeout(180_000);
  // A fixture of its own: the limit is per account, and this spends it.
  const burster = await createFixtureAccount(db, "patient", "pqburst");
  const ctx = await apiAs(burster.email);
  try {
    let limited: { status: number; body: Record<string, unknown>; retryAfter: string | null } | null = null;
    for (let i = 0; i < 60 && !limited; i++) {
      const res = await ctx.post(`${BASE}/api/razorpay/create-order`, { data: {} });
      if (res.status() === 429) {
        limited = { status: 429, body: await res.json(), retryAfter: res.headers()["retry-after"] ?? null };
      }
    }
    expect(limited, "the 41st request inside ten minutes is refused").toBeTruthy();
    expect(Number(limited!.retryAfter)).toBeGreaterThan(0);
    expect(String(limited!.body.error)).toMatch(/try again/i);
    expect(Number(limited!.body.retryAfterSeconds)).toBeGreaterThan(0);

    // The patient who was not bursting is untouched: the bucket is the account's.
    const calm = await patientCtx.post(`${BASE}/api/razorpay/create-order`, { data: {} });
    expect(calm.status()).toBe(400);
  } finally {
    await ctx.dispose();
  }
});
