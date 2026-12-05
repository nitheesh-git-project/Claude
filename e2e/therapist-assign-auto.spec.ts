// Therapist assign and change -- section F: auto-assign (rows F1-F13).
//
// Drives the real payment-confirmation paths -- the checkout verify route and
// the signed Razorpay webhook -- against the fake gateway, so this file skips
// (with the reason) where the fake is not configured, exactly as the money
// specs do. Writes append-only payment rows: disposable project only.
//
// "Exactly one eligible therapist" is a statement about the whole clinic, so
// each case puts every other therapist on leave for its duration
// (isolateTherapists) and builds the therapists it needs; the leave flag is put
// back in afterEach. F10, F11 and F12 are unit-covered (autoAssignTherapist.test.ts
// "never throws", autoAssignReadiness.test.ts, sessionAssignQueue.test.ts) and
// are reported as such in the results PDF.
import { test, expect, type APIRequestContext } from "@playwright/test";
import { clinicSlot } from "./helpers";
import { capturedEvent, fakeGatewaySkipReason, gateway, postWebhook } from "./fakeGateway";
import { apiAs, createSessionOrder, insertBooking, verifySession } from "./moneyFixtures";
import {
  appt,
  db,
  isolateTherapists,
  logRows,
  makePatient,
  makeTherapist,
  removeAccounts,
  setSetting,
  type Fixture,
} from "./therapistAssignFixtures";

test.describe.configure({ mode: "serial" });
test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only payment rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let skipReason: string | null = null;
let patient: Fixture;
let patientCtx: APIRequestContext;
const accounts: string[] = [];
const cleanups: Array<() => Promise<void>> = [];
let day = 80 + Math.floor(Math.random() * 60);

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason({ webhook: true });
  if (skipReason) return;
  patient = await makePatient("tap-auto-patient");
  patientCtx = await apiAs(patient.email);
});
test.beforeEach(() => test.skip(!!skipReason, skipReason ?? ""));
test.afterEach(async () => {
  if (undoIsolation) await undoIsolation();
  undoIsolation = null;
  for (const undo of cleanups.splice(0).reverse()) await undo();
});
test.afterAll(async () => {
  test.setTimeout(180_000); // many fixture accounts to remove
  await patientCtx?.dispose();
  await db.from("appointments").delete().eq("patient_id", patient?.id ?? "");
  await removeAccounts([...accounts, patient?.id]);
});

async function therapist(label: string, opts: Parameters<typeof makeTherapist>[1] = {}) {
  const t = await makeTherapist(label, opts);
  accounts.push(t.id);
  return t;
}

/** A booking at `hour` clinic time, paid through verify; returns the appointment row. */
async function bookAndPay(hour: number, extra: Record<string, unknown> = {}, via: "verify" | "webhook" = "verify") {
  day += 2;
  const { id } = await insertBooking(db, { patient_id: patient.id, ...extra }, { slotTime: clinicSlot(day, hour) });
  const { orderId } = await createSessionOrder(patientCtx, id);
  const payment = await gateway.pay(orderId);
  if (via === "verify") {
    const res = await verifySession(patientCtx, id, orderId, payment.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  } else {
    const res = await postWebhook(capturedEvent(payment), { eventId: `evt_tap_${Date.now()}_${id.slice(0, 6)}` });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  return appt(id);
}

let undoIsolation: (() => Promise<void>) | null = null;
const alone = async (...keep: Fixture[]) => {
  if (undoIsolation) await undoIsolation();
  undoIsolation = await isolateTherapists(keep.map((k) => k.id));
};
const autoOn = async () => cleanups.push(await setSetting({ auto_assign_therapist_enabled: true }));

test.describe("F. Auto-assign", () => {
  test("F1 with the switch off the session is never auto-assigned", async () => {
    const t = await therapist("tap-f1");
    await alone(t);
    cleanups.push(await setSetting({ auto_assign_therapist_enabled: false }));
    const row = await bookAndPay(10);
    expect(row.payment_status).toBe("paid");
    expect(row.therapist_id).toBeNull();
    expect(row.status).toBe("requested");
  });

  test("F2 exactly one eligible therapist free: assigned and confirmed after payment (verify path and webhook path)", async () => {
    const t = await therapist("tap-f2");
    await alone(t);
    await autoOn();
    for (const via of ["verify", "webhook"] as const) {
      const row = await bookAndPay(11, {}, via);
      expect(row.therapist_id, `via ${via}`).toBe(t.id);
      expect(row.status, `via ${via}`).toBe("confirmed");
    }
  });

  test("F3 two free therapists: left unassigned for an admin", async () => {
    const a = await therapist("tap-f3a");
    const b = await therapist("tap-f3b");
    await alone(a, b);
    await autoOn();
    const row = await bookAndPay(12);
    expect(row.therapist_id).toBeNull();
    expect(row.status).toBe("requested");
  });

  test("F4 nobody free (not working that hour, or already booked): left unassigned", async () => {
    const off = await therapist("tap-f4-off", { hours: [14] });
    await alone(off);
    await autoOn();
    expect((await bookAndPay(9)).therapist_id, "not working 9").toBeNull();
    // Rostered but booked at that very time by someone else.
    const busy = await therapist("tap-f4-busy", { hours: [15] });
    await alone(busy);
    day += 2;
    const clash = clinicSlot(day + 1, 15);
    const other = await makePatient("tap-f4-other");
    accounts.push(other.id);
    await db.from("appointments").insert({
      patient_id: other.id, concern: "tap-f4", status: "confirmed", payment_status: "paid",
      visit_mode: "online", duration_minutes: 60, slot_time: clash, therapist_id: busy.id,
    });
    const { id } = await insertBooking(db, { patient_id: patient.id }, { slotTime: clash });
    const { orderId } = await createSessionOrder(patientCtx, id);
    const payment = await gateway.pay(orderId);
    expect((await verifySession(patientCtx, id, orderId, payment.id)).status).toBe(200);
    expect((await appt(id)).therapist_id, "booked therapist is not free").toBeNull();
  });

  test("F5 the patient's preferred therapist among several free is chosen", async () => {
    const a = await therapist("tap-f5a");
    const b = await therapist("tap-f5b");
    await alone(a, b);
    await autoOn();
    const row = await bookAndPay(13, { preferred_therapist_id: b.id });
    expect(row.therapist_id).toBe(b.id);
  });

  test("F6 a preferred therapist who is not free falls back to the normal rule", async () => {
    const preferred = await therapist("tap-f6-pref", { hours: [15] });
    const other = await therapist("tap-f6-other");
    await alone(preferred, other);
    await autoOn();
    // Preferred does not work 16:00; the only free therapist is `other`.
    const row = await bookAndPay(16, { preferred_therapist_id: preferred.id });
    expect(row.therapist_id).toBe(other.id);
  });

  test("F7 a therapist with no revenue share is refused by the machine; the session waits", async () => {
    const noShare = await therapist("tap-f7-share", { share: null });
    await alone(noShare);
    await autoOn();
    expect((await bookAndPay(10)).therapist_id).toBeNull();
    const noHours = await therapist("tap-f7-hours", { hours: [] });
    await alone(noHours);
    expect((await bookAndPay(11)).therapist_id).toBeNull();
  });

  test("F8 a therapist with no specialisation is not refused", async () => {
    const t = await therapist("tap-f8", { specialization: null });
    await alone(t);
    await autoOn();
    expect((await bookAndPay(12)).therapist_id).toBe(t.id);
  });

  test("F9 the roster is read in clinic time: a 9:00 IST booking finds the 9 AM hour, not 3 AM", async () => {
    const t = await therapist("tap-f9", { hours: [9] });
    await alone(t);
    await autoOn();
    const row = await bookAndPay(9);
    expect(row.therapist_id).toBe(t.id);
  });

  test("F13 the audit log records that the assignment was automatic", async () => {
    const t = await therapist("tap-f13");
    await alone(t);
    await autoOn();
    const row = await bookAndPay(14);
    expect(row.therapist_id).toBe(t.id);
    const log = await logRows(row.id as string);
    expect(log.length).toBe(1);
    expect(log[0]).toMatchObject({ source: "auto", new_therapist_id: t.id, changed_by: null });
  });
});
