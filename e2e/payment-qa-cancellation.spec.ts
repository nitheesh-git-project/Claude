// QA Payment scenarios, section F (cancellation refunds): the rows
// gateway-cancellation-refund.spec.ts does not already drive -- the refund
// window's boundary, the no-physiotherapist rule, a forfeiture after partial
// refunds, a gateway refusal, a double-click, and a cancel racing a
// completion.
//
// Time-dependent rows use the debug bar's simulated clock (the
// x-debug-now-offset-ms header, honoured whenever the bar is on -- see
// src/lib/debugClock.ts), so a booking made weeks ahead can be judged a
// minute either side of its refund window without waiting for it.
//
// Writes append-only payment and refund-attempt rows, so it runs on a
// disposable project only.
import { test, expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient } from "./helpers";
import { fakeGatewaySkipReason, gateway } from "./fakeGateway";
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

const HOUR = 3_600_000;
const MINUTE = 60_000;

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let patientCtx: APIRequestContext;
let adminCtx: APIRequestContext;
let windowHours = CANCELLATION_FULL_REFUND_HOURS;

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason();
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "pqcancel");
  patientCtx = await apiAs(patient.email);
  adminCtx = await apiAs(QA_EMAILS.admin);
  const { data } = await db.from("site_settings").select("online_cancellation_refund_hours").maybeSingle();
  windowHours = data?.online_cancellation_refund_hours ?? CANCELLATION_FULL_REFUND_HOURS;
});

test.beforeEach(() => {
  test.skip(!!skipReason, skipReason ?? "");
});

test.afterAll(async () => {
  await patientCtx?.dispose();
  await adminCtx?.dispose();
});

/** The debug bar's header, putting the request's "now" at `simulatedNowMs`. */
function clockAt(simulatedNowMs: number): Record<string, string> {
  return { "x-debug-now-offset-ms": String(Math.round(simulatedNowMs - Date.now())) };
}

async function cancelAs(ctx: APIRequestContext, path: string, appointmentId: string, headers: Record<string, string> = {}) {
  const res = await ctx.post(`${BASE}${path}`, { headers, data: { appointmentId, reason: "Plans changed" } });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
const patientCancel = (id: string, headers?: Record<string, string>) => cancelAs(patientCtx, "/api/appointments/cancel", id, headers);

async function columns(id: string) {
  const { data } = await db
    .from("appointments")
    .select("status, refund_status, refund_id, refund_amount_paise, refunded_at, refund_reason, therapist_id, completed_at")
    .eq("id", id)
    .single();
  return data!;
}

async function paidBooking(daysAhead: number) {
  const { id, slotTime } = await insertBooking(db, { patient_id: patient.id }, { daysAhead });
  const paid = await payForSession(patientCtx, id);
  return { id, slotMs: Date.parse(slotTime), paid };
}

test("PQ-F1 (F3): a minute outside the refund window is refunded, a minute inside is not, on the same clock the screen uses", async () => {
  test.setTimeout(150_000);
  // Two sessions far ahead; the simulated clock puts each one minute either
  // side of the window's edge. (Exactly at the edge is the pure rule's
  // unit test -- cancellationWindow.test.ts -- a live request cannot land on a
  // millisecond.)
  const outside = await paidBooking(80);
  const since = await gateway.seq();
  const refunded = await patientCancel(outside.id, clockAt(outside.slotMs - windowHours * HOUR - MINUTE));
  expect(refunded.status, JSON.stringify(refunded.body)).toBe(200);
  expect(refunded.body).toMatchObject({ success: true, refunded: true });
  expect((await gateway.callsSince(since)).filter((c) => c.path.endsWith("/refund"))).toHaveLength(1);
  expect(await columns(outside.id)).toMatchObject({ status: "cancelled", refund_status: "processed", refund_amount_paise: outside.paid.amount });

  const inside = await paidBooking(81);
  const sinceInside = await gateway.seq();
  const kept = await patientCancel(inside.id, clockAt(inside.slotMs - windowHours * HOUR + MINUTE));
  expect(kept.status, JSON.stringify(kept.body)).toBe(200);
  expect(kept.body).toMatchObject({ success: true, refunded: false });
  expect((await gateway.callsSince(sinceInside)).filter((c) => c.path.endsWith("/refund")), "nothing reaches the gateway").toHaveLength(0);
  const row = await columns(inside.id);
  expect(row).toMatchObject({ status: "cancelled", refund_status: "not_eligible", refund_amount_paise: 0 });
  expect(row.refund_reason).toBe(`Cancelled within ${windowHours} hours of the slot, so no refund was due`);
});

test("PQ-F2 (F5): a session nobody was put on is refunded in full when its time is near, whoever cancels it", async () => {
  test.setTimeout(150_000);
  const booking = await paidBooking(82);
  // Paid, and the roster found nobody: back to waiting for a physiotherapist.
  await db.from("appointments").update({ therapist_id: null, status: "requested", google_event_id: null }).eq("id", booking.id);
  const since = await gateway.seq();
  // Two hours to go, with no one assigned: inside both the refund window and
  // the clinic's own rescue window. The admin cancels it.
  const res = await cancelAs(adminCtx, "/api/admin/cancel-appointment", booking.id, clockAt(booking.slotMs - 2 * HOUR));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ refunded: true });
  const refundCalls = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund"));
  expect(refundCalls).toHaveLength(1);
  expect(refundCalls[0].body).toMatchObject({ amount: booking.paid.amount });
  expect(await columns(booking.id)).toMatchObject({ status: "cancelled", refund_status: "processed", refund_amount_paise: booking.paid.amount });
});

test("PQ-F3 (F8, F12): a forfeiture keeps what earlier partial refunds already returned and sends nothing more", async () => {
  test.setTimeout(150_000);
  const booking = await paidBooking(83);
  const partial = await adminCtx.post(`${BASE}/api/admin/refund-session-partial`, {
    data: { appointmentId: booking.id, amountPaise: 20_000, reason: "E2E goodwill before a late cancel" },
  });
  expect(partial.status(), await partial.text()).toBe(200);
  const before = await columns(booking.id);
  expect(before.refund_amount_paise).toBe(20_000);

  const since = await gateway.seq();
  const late = await patientCancel(booking.id, clockAt(booking.slotMs - windowHours * HOUR + 30 * MINUTE));
  expect(late.status, JSON.stringify(late.body)).toBe(200);
  expect(late.body).toMatchObject({ success: true, refunded: false });
  expect((await gateway.callsSince(since)).filter((c) => c.path.endsWith("/refund")), "no second refund").toHaveLength(0);
  const row = await columns(booking.id);
  expect(row.status).toBe("cancelled");
  expect(row.refund_amount_paise, "the earlier partial is not overwritten with 0").toBe(20_000);
  // The forfeiture is itself a decision, stamped when it was made (the
  // partial's own time and words live on its refund_attempts row).
  expect(row.refunded_at).toBeTruthy();
  expect((await refundAttemptsFor(db, "appointment_id", booking.id)).map((a) => a.amount_paise)).toEqual([20_000]);
});

test("PQ-F4 (F9, F10): a double-clicked Cancel makes one refund, and a refusal by the gateway still frees the slot and says so", async () => {
  test.setTimeout(150_000);
  // F10: two cancels at once -- a double-click, or two tabs.
  const twice = await paidBooking(84);
  const since = await gateway.seq();
  const [a, b] = await Promise.all([patientCancel(twice.id), patientCancel(twice.id)]);
  const statuses = [a.status, b.status].sort();
  expect(statuses[0], JSON.stringify([a.body, b.body])).toBe(200);
  expect(statuses[1]).toBeGreaterThanOrEqual(400);
  const refundCalls = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund"));
  expect(refundCalls, "one refund reached the gateway").toHaveLength(1);
  expect(await gateway.refundsFor(twice.paid.payment.id)).toHaveLength(1);
  expect(await refundAttemptsFor(db, "appointment_id", twice.id)).toHaveLength(1);

  // F9: the gateway refuses (the balance cannot cover it, say).
  const refused = await paidBooking(85);
  await gateway.failNextRefund({ description: "Your account does not have enough balance to carry out the refund operation." });
  const res = await patientCancel(refused.id);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, refunded: false });
  const row = await columns(refused.id);
  expect(row.status, "the slot is freed whatever the gateway said").toBe("cancelled");
  expect(row).toMatchObject({ refund_status: "failed", refund_id: null });
  const attempts = await refundAttemptsFor(db, "appointment_id", refused.id);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ status: "failed", amount_paise: refused.paid.amount });
  expect(String(attempts[0].failure_detail)).toMatch(/enough balance/);
  // The patient is never told the gateway's reason.
  expect(JSON.stringify(res.body)).not.toMatch(/balance/i);
});

test("PQ-F5 (F11): a cancel racing a completion has one outcome, and a refunded session never comes back as completed", async () => {
  test.setTimeout(240_000);
  for (let round = 0; round < 2; round++) {
    const booking = await paidBooking(86 + round);
    // A physiotherapist of its own: a shared QA therapist keeps the completed
    // session of an earlier run, and a therapist holds one session per slot.
    const therapist = await createFixtureAccount(db, "therapist", "pqrace");
    // Confirmed, with a physiotherapist, as it is once paid and staffed.
    const claim = await db.from("appointments").update({ therapist_id: therapist.id, status: "confirmed" }).eq("id", booking.id);
    expect(claim.error?.message ?? null).toBeNull();
    const since = await gateway.seq();

    // The completion's clock is at the slot (so its gate is open); the
    // cancel's is the real one, weeks before it (so it is owed a refund).
    const [complete, cancel] = await Promise.all([
      adminCtx.post(`${BASE}/api/appointments/complete-session`, {
        headers: clockAt(booking.slotMs + 20 * MINUTE),
        data: { appointmentId: booking.id },
      }),
      patientCancel(booking.id),
    ]);
    const completeBody = await complete.json().catch(() => ({}));
    const row = await columns(booking.id);
    const refundCalls = (await gateway.callsSince(since)).filter((c) => c.method === "POST" && c.path.endsWith("/refund"));

    if (row.status === "cancelled") {
      expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
      expect(complete.status(), `completion lost: ${JSON.stringify(completeBody)}`).toBeGreaterThanOrEqual(400);
      expect(row.completed_at, "a cancelled-and-refunded session is not also completed").toBeNull();
      expect(refundCalls).toHaveLength(1);
      expect(row.refund_status).toBe("processed");
    } else {
      expect(row.status).toBe("completed");
      expect(complete.status(), JSON.stringify(completeBody)).toBe(200);
      expect(cancel.status, "cancellation lost").toBeGreaterThanOrEqual(400);
      expect(refundCalls, "a delivered session is not refunded by the cancel that lost").toHaveLength(0);
      expect(row.refund_status ?? null).not.toBe("processed");
    }
  }
});
