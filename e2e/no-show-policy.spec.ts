// The no-show policy end to end (QA-Session-Scenarios L5-L11, L13, L14;
// decision record in docs/audit/NO-SHOW-POLICY.md):
//
//   - the therapist's share on a no-show is the ordinary rate scaled by a
//     setting, frozen on the row, and past rows never move when it changes;
//   - an admin can EXCUSE a no-show with a reason: a paid session is refunded
//     through the gateway, a programme visit goes back to the balance, the
//     therapist is re-priced under the excused setting, and a row is written
//     to the activity log -- once only;
//   - the scope that may excuse is the scope the money lane needs;
//   - a settled payout is never silently made negative;
//   - a patient may dispute inside the window, once, and it lands in the
//     admin queue until somebody answers it;
//   - a rescheduled session gets its own reminders (the policy sentence on
//     Step 3, the confirmation and the emails is covered in noShowPolicy.test.ts
//     and bookingEmails.test.ts).
//
// Writes append-only refund and settlement rows and changes three settings
// (restored afterwards), so it runs on a disposable project only.
import { test, expect, type APIRequestContext } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  clinicSlot,
  deleteFixtureAccount,
  profileIdFor,
} from "./helpers";
import { fakeGatewaySkipReason, gateway } from "./fakeGateway";
import { apiAs, createFixtureAccount, insertBooking, payForSession, type FixtureAccount } from "./moneyFixtures";

test.describe.configure({ mode: "serial" });

test.skip(
  process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
  "writes append-only refund and settlement rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
);

let db: SupabaseClient;
let skipReason: string | null = null;
let patient: FixtureAccount;
let other: FixtureAccount;
let patientCtx: APIRequestContext;
let otherCtx: APIRequestContext;
let adminCtx: APIRequestContext;
let therapistCtx: APIRequestContext;
let therapistId = "";
const fixtureIds: string[] = [];
const undo: (() => Promise<void>)[] = [];
let savedSettings: Record<string, unknown> | null = null;
let savedShare: unknown = null;

const SETTING_COLUMNS = "no_show_therapist_share_percent, no_show_excused_therapist_share_percent, no_show_dispute_hours";

async function setPolicy(values: Record<string, number>) {
  const { error } = await db.from("site_settings").update(values).not("id", "is", null);
  if (error) throw new Error(`could not set the policy: ${error.message}`);
}

test.beforeAll(async () => {
  skipReason = await fakeGatewaySkipReason();
  if (skipReason) return;
  db = adminClient();
  patient = await createFixtureAccount(db, "patient", "nspol");
  other = await createFixtureAccount(db, "patient", "nspolb");
  fixtureIds.push(patient.id, other.id);
  patientCtx = await apiAs(patient.email);
  otherCtx = await apiAs(other.email);
  adminCtx = await apiAs(QA_EMAILS.admin);
  therapistCtx = await apiAs(QA_EMAILS.therapistA);
  therapistId = await profileIdFor(db, QA_EMAILS.therapistA);

  const { data: s } = await db.from("site_settings").select(SETTING_COLUMNS).limit(1).single();
  savedSettings = s as Record<string, unknown>;
  const { data: t } = await db.from("profiles").select("revenue_share_percent").eq("id", therapistId).single();
  savedShare = t?.revenue_share_percent ?? null;
  // The scaling is only visible against a known ordinary rate.
  await db.from("profiles").update({ revenue_share_percent: 60 }).eq("id", therapistId);
});

test.beforeEach(() => {
  test.skip(!!skipReason, skipReason ?? "");
});

test.afterAll(async () => {
  if (!db) return;
  for (const u of undo) await u().catch(() => {});
  if (savedSettings) await db.from("site_settings").update(savedSettings).not("id", "is", null);
  await db.from("profiles").update({ revenue_share_percent: savedShare }).eq("id", therapistId);
  for (const id of fixtureIds) await deleteFixtureAccount(id);
  await patientCtx?.dispose();
  await otherCtx?.dispose();
  await adminCtx?.dispose();
  await therapistCtx?.dispose();
});

/** The debug clock, moved to `afterMs` past a slot. */
function clockPast(slotIso: string, afterMs: number) {
  return { "x-debug-now-offset-ms": String(Date.parse(slotIso) - Date.now() + afterMs) };
}

async function post(ctx: APIRequestContext, path: string, data: unknown, headers: Record<string, string> = {}) {
  const res = await ctx.post(`${BASE}${path}`, { data, headers });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function row(id: string) {
  const { data } = await db
    .from("appointments")
    .select(
      "status, no_show, no_show_reason, therapist_share_percent_at_completion, no_show_base_share_percent, no_show_excused_at, no_show_excused_by, no_show_excuse_reason, no_show_excuse_outcome, refund_amount_paise, refund_status, no_show_disputed_at, no_show_dispute_reason, no_show_dispute_resolved_at, therapist_payout_paid_at"
    )
    .eq("id", id)
    .single();
  return data!;
}

/** A paid, confirmed session whose time has passed on the moved clock, completed as a no-show. */
async function paidNoShow(daysAhead: number) {
  const { id, slotTime } = await insertBooking(db, { patient_id: patient.id }, { daysAhead });
  const paid = await payForSession(patientCtx, id);
  await db.from("appointments").update({ status: "confirmed", therapist_id: therapistId }).eq("id", id);
  const done = await post(
    therapistCtx,
    "/api/appointments/complete-session",
    { appointmentId: id, noShow: true, noShowReason: "Waited 15 minutes and called twice" },
    clockPast(slotTime, 60 * 60_000)
  );
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return { id, slotTime, paid };
}

test("NSP-1 (L8): the no-show share is the ordinary rate scaled by the setting, frozen at marking", async () => {
  test.setTimeout(150_000);
  await setPolicy({ no_show_therapist_share_percent: 50, no_show_excused_therapist_share_percent: 80, no_show_dispute_hours: 48 });
  const { id } = await paidNoShow(60);
  let r = await row(id);
  expect(r).toMatchObject({ status: "completed", no_show: true });
  expect(Number(r.no_show_base_share_percent)).toBe(60);
  expect(Number(r.therapist_share_percent_at_completion)).toBe(30);
  // The setting moves; the row does not.
  await setPolicy({ no_show_therapist_share_percent: 100 });
  r = await row(id);
  expect(Number(r.therapist_share_percent_at_completion)).toBe(30);
  // A normal completion is untouched by the no-show setting: it pays the full rate.
  const { id: okId, slotTime } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 61 });
  await payForSession(patientCtx, okId);
  await db.from("appointments").update({ status: "confirmed", therapist_id: therapistId }).eq("id", okId);
  await setPolicy({ no_show_therapist_share_percent: 0 });
  // An admin may close a session without the clinical note; the clock still binds.
  const closed = await post(adminCtx, "/api/appointments/complete-session", { appointmentId: okId }, clockPast(slotTime, 30 * 60_000));
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  const ok = await row(okId);
  expect(Number(ok.therapist_share_percent_at_completion)).toBe(60);
  expect(ok.no_show_base_share_percent).toBeNull();
  await setPolicy({ no_show_therapist_share_percent: 50 });
});

test("NSP-2 (L5, L6, L7): excusing a paid no-show refunds it, re-prices the therapist, once, and only for a scope that may", async () => {
  test.setTimeout(180_000);
  await setPolicy({ no_show_therapist_share_percent: 50, no_show_excused_therapist_share_percent: 80 });
  const { id, paid } = await paidNoShow(62);
  const before = await row(id);
  expect(Number(before.therapist_share_percent_at_completion)).toBe(30);

  // L6: the patient, the therapist and an admin on the wrong scope are refused.
  expect((await post(patientCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Please excuse me" })).status).toBe(403);
  expect((await post(therapistCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Please excuse them" })).status).toBe(403);
  for (const scope of ["finance", "clinical"]) {
    const acct = await createFixtureAccount(db, "patient", `nspol${scope}`);
    fixtureIds.push(acct.id);
    await db.from("profiles").update({ role: "admin", admin_scope: scope }).eq("id", acct.id);
    const ctx = await apiAs(acct.email);
    undo.push(() => ctx.dispose());
    const res = await post(ctx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Hospital emergency" });
    // Finance cannot manage Sessions; Clinical can, but a refund needs Money.
    expect(res.status, `${scope}: ${JSON.stringify(res.body)}`).toBe(403);
    // And the panel does not offer the control to either.
    const state = await ctx.get(`${BASE}/api/admin/no-show-state?appointmentId=${id}`);
    expect((await state.json()).canExcuse).toBe(false);
  }
  expect((await row(id)).no_show_excused_at).toBeNull();

  // A reason is required.
  expect((await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "no" })).status).toBe(400);
  expect((await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id })).status).toBe(400);

  // L5: a full-scope admin excuses it.
  const since = await gateway.seq();
  const res = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Hospital emergency, confirmed by phone" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toMatchObject({ success: true, outcome: "refunded" });
  const after = await row(id);
  expect(after).toMatchObject({
    no_show_excuse_outcome: "refunded",
    no_show_excuse_reason: "Hospital emergency, confirmed by phone",
    refund_status: "processed",
    refund_amount_paise: paid.amount,
  });
  expect(after.no_show_excused_at).toBeTruthy();
  expect(after.no_show_excused_by).toBeTruthy();
  // The therapist is re-priced under the excused setting: 60 x 80% = 48.
  expect(Number(after.therapist_share_percent_at_completion)).toBe(48);
  const refunds = (await gateway.callsSince(since)).filter((c) => c.path.endsWith("/refund"));
  expect(refunds).toHaveLength(1);
  // The settlement record was superseded, not edited, and a new one written.
  const { data: settlements } = await db.from("session_settlements").select("id, superseded_at").eq("appointment_id", id);
  expect(settlements!.length).toBeGreaterThanOrEqual(2);
  expect(settlements!.filter((s) => s.superseded_at === null)).toHaveLength(1);
  // The audit row names who and why.
  const { data: log } = await db
    .from("admin_activity_log")
    .select("action, details")
    .eq("target_id", id)
    .eq("action", "session.no_show_excused");
  expect(log).toHaveLength(1);
  expect(JSON.stringify(log![0].details)).toContain("Hospital emergency");

  // L7: a second excuse is refused and moves no more money.
  const again = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Hospital emergency, again" });
  expect(again.status).toBe(409);
  expect((await gateway.callsSince(since)).filter((c) => c.path.endsWith("/refund"))).toHaveLength(1);
  // ...and a session that is not a no-show cannot be excused at all.
  const { id: plain } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 63 });
  expect((await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: plain, reason: "Not a no-show at all" })).status).toBe(409);
});

test("NSP-3 (L13, L14): a programme visit goes back once; a settled payout is never silently made negative", async () => {
  test.setTimeout(150_000);
  await setPolicy({ no_show_therapist_share_percent: 100, no_show_excused_therapist_share_percent: 50 });
  const { data: pkg } = await db.from("home_visit_packages").select("id").eq("title", "4-Visit Home Recovery Programme").single();
  const { data: area } = await db.from("home_visit_areas").select("id, travel_fee_paise").eq("pincode", "600017").single();
  const { data: addr } = await db
    .from("patient_addresses")
    .insert({ patient_id: other.id, label: "Home", line1: "1 QA Road", city: "Chennai", state: "Tamil Nadu", pincode: "600017", area_id: area!.id })
    .select("id")
    .single();
  const { data: purchase } = await db
    .from("home_visit_package_purchases")
    .insert({
      patient_id: other.id,
      package_id: pkg!.id,
      visit_count: 4,
      visits_used: 2,
      travel_fee_paise: area!.travel_fee_paise,
      payment_mode: "prepaid",
      payment_status: "paid",
      status: "active",
      default_address_id: addr!.id,
      expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  undo.push(async () => {
    await db.from("appointments").delete().eq("patient_id", other.id);
    await db.from("home_visit_package_purchases").delete().eq("id", purchase!.id);
    await db.from("patient_addresses").delete().eq("id", addr!.id);
  });
  const seed = async (offsetDays: number, extra: Record<string, unknown> = {}) => {
    const { id } = await insertBooking(
      db,
      {
        patient_id: other.id,
        therapist_id: therapistId,
        status: "completed",
        no_show: true,
        no_show_reason: "Waited and called",
        no_show_base_share_percent: 60,
        therapist_share_percent_at_completion: 60,
        completed_at: new Date().toISOString(),
        payment_status: "paid",
        visit_mode: "home_visit",
        home_visit_purchase_id: purchase!.id,
        ...extra,
      },
      { daysAhead: 70 + offsetDays }
    );
    return id;
  };

  // L13: the credit returns once; the idempotent ledger refuses a second.
  const a = await seed(0);
  const res = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: a, reason: "Patient was in hospital" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.outcome).toBe("credit_restored");
  expect((await db.from("home_visit_package_purchases").select("visits_used").eq("id", purchase!.id).single()).data!.visits_used).toBe(1);
  expect((await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: a, reason: "Patient was in hospital" })).status).toBe(409);
  const restoreAgain = await post(adminCtx, "/api/admin/restore-home-visit", { purchaseId: purchase!.id, appointmentId: a });
  expect(restoreAgain.status).toBe(409);
  expect((await db.from("home_visit_package_purchases").select("visits_used").eq("id", purchase!.id).single()).data!.visits_used).toBe(1);
  const { count: events } = await db
    .from("home_visit_purchase_events")
    .select("id", { count: "exact", head: true })
    .eq("purchase_id", purchase!.id)
    .eq("appointment_id", a)
    .eq("event_type", "visit_restored");
  expect(events).toBe(1);
  // The excuse re-priced the therapist: 60 x 50% = 30.
  expect(Number((await row(a)).therapist_share_percent_at_completion)).toBe(30);

  // L14: payout already settled, and the excused share would pay LESS: refused, nothing claimed.
  const b = await seed(1, { therapist_payout_paid_at: new Date().toISOString() });
  const refused = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: b, reason: "Patient was in hospital" });
  expect(refused.status, JSON.stringify(refused.body)).toBe(409);
  expect(refused.body.payoutSettled).toBe(true);
  const rb = await row(b);
  expect(rb.no_show_excused_at).toBeNull();
  expect(Number(rb.therapist_share_percent_at_completion)).toBe(60);
  // The same payout-settled session CAN be excused when the share does not fall.
  await setPolicy({ no_show_excused_therapist_share_percent: 100 });
  const ok = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: b, reason: "Patient was in hospital" });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  expect(Number((await row(b)).therapist_share_percent_at_completion)).toBe(60);
});

test("NSP-4 (L9): a patient disputes once, inside the window; it waits in the admin queue until answered", async () => {
  test.setTimeout(150_000);
  await setPolicy({ no_show_dispute_hours: 48 });
  const seed = async (daysAhead: number) =>
    (
      await insertBooking(
        db,
        {
          patient_id: patient.id,
          therapist_id: therapistId,
          status: "completed",
          no_show: true,
          no_show_reason: "Waited and called",
          completed_at: new Date().toISOString(),
          payment_status: "unpaid",
        },
        { daysAhead }
      )
    ).id;
  const id = await seed(75);

  // Not yours, too short, not a no-show: all refused.
  expect((await post(otherCtx, "/api/patient/dispute-no-show", { appointmentId: id, reason: "I was there, honest" })).status).toBe(404);
  expect((await post(patientCtx, "/api/patient/dispute-no-show", { appointmentId: id, reason: "no" })).status).toBe(400);
  const { id: plain } = await insertBooking(db, { patient_id: patient.id }, { daysAhead: 76 });
  expect((await post(patientCtx, "/api/patient/dispute-no-show", { appointmentId: plain, reason: "I was there, honest" })).status).toBe(409);

  // Inside the window it lands.
  const ok = await post(patientCtx, "/api/patient/dispute-no-show", { appointmentId: id, reason: "I was in the room but the link would not open" });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  expect((await post(patientCtx, "/api/patient/dispute-no-show", { appointmentId: id, reason: "I was in the room again" })).status).toBe(409);

  // The admin queue lists it, with the patient's words.
  const queue = await (await adminCtx.get(`${BASE}/api/admin/no-show-disputes`)).json();
  const mine = queue.disputes.find((d: { id: string }) => d.id === id);
  expect(mine.patientReason).toContain("link would not open");
  // A patient cannot read the queue.
  expect((await patientCtx.get(`${BASE}/api/admin/no-show-disputes`)).status()).toBe(403);

  // Keeping it needs a reason, takes it out of the queue and leaves the money alone.
  expect((await post(adminCtx, "/api/admin/resolve-no-show-dispute", { appointmentId: id, reason: "x" })).status).toBe(400);
  const kept = await post(adminCtx, "/api/admin/resolve-no-show-dispute", { appointmentId: id, reason: "Therapist waited and called twice" });
  expect(kept.status, JSON.stringify(kept.body)).toBe(200);
  const queue2 = await (await adminCtx.get(`${BASE}/api/admin/no-show-disputes`)).json();
  expect(queue2.disputes.find((d: { id: string }) => d.id === id)).toBeUndefined();
  const r = await row(id);
  expect(r.no_show_dispute_resolved_at).toBeTruthy();
  expect(r.no_show_excused_at).toBeNull();
  expect((await post(adminCtx, "/api/admin/resolve-no-show-dispute", { appointmentId: id, reason: "Therapist waited and called twice" })).status).toBe(409);

  // After the window the option is gone (the debug clock moves 49 hours on).
  const late = await seed(77);
  const closed = await post(
    patientCtx,
    "/api/patient/dispute-no-show",
    { appointmentId: late, reason: "I was in the room but the link would not open" },
    { "x-debug-now-offset-ms": String(49 * 3_600_000) }
  );
  expect(closed.status).toBe(409);
  expect(closed.body.code).toBe("closed");
  const state = await (
    await patientCtx.get(`${BASE}/api/patient/no-show-state?appointmentId=${late}`, { headers: { "x-debug-now-offset-ms": String(49 * 3_600_000) } })
  ).json();
  expect(state.canDispute).toBe(false);
  // With disputes switched off (0 hours) nobody can open one.
  await setPolicy({ no_show_dispute_hours: 0 });
  const off = await post(patientCtx, "/api/patient/dispute-no-show", { appointmentId: late, reason: "I was in the room but the link would not open" });
  expect(off.status).toBe(409);
  expect(off.body.code).toBe("off");
  await setPolicy({ no_show_dispute_hours: 48 });
});

test("NSP-5 (L11): a rescheduled session gets its own reminders", async () => {
  test.setTimeout(90_000);
  const { id, slotTime } = await insertBooking(db, { patient_id: patient.id, status: "confirmed", therapist_id: therapistId }, { daysAhead: 80 });
  await db.from("appointment_emails").insert([
    { appointment_id: id, event: "reminder_24h" },
    { appointment_id: id, event: "reminder_1h" },
    { appointment_id: id, event: "confirmed" },
  ]);
  const events = async () =>
    ((await db.from("appointment_emails").select("event").eq("appointment_id", id)).data ?? []).map((r) => r.event).sort();
  expect(await events()).toEqual(["confirmed", "reminder_1h", "reminder_24h"]);
  // Touching anything but the time keeps them (a reminder is once per time).
  await db.from("appointments").update({ concern: "same time" }).eq("id", id);
  expect(await events()).toEqual(["confirmed", "reminder_1h", "reminder_24h"]);
  // Moving the time clears the two reminders and nothing else.
  const newSlot = clinicSlot(81, 16);
  expect(newSlot).not.toBe(slotTime);
  const moved = await db.from("appointments").update({ slot_time: newSlot }).eq("id", id);
  expect(moved.error).toBeNull();
  expect(await events()).toEqual(["confirmed"]);
});

test("NSP-6 (L5): excusing a pay-later no-show writes the debt off as a cost, once, and reopening clears the excuse", async () => {
  test.setTimeout(120_000);
  await setPolicy({ no_show_therapist_share_percent: 100, no_show_excused_therapist_share_percent: 100 });
  const { id } = await insertBooking(
    db,
    {
      patient_id: patient.id,
      therapist_id: therapistId,
      status: "completed",
      no_show: true,
      no_show_reason: "Waited and called",
      no_show_base_share_percent: 60,
      therapist_share_percent_at_completion: 60,
      completed_at: new Date().toISOString(),
      payment_status: "unpaid",
      payment_terms: "pay_later",
      amount_due_paise: 49900,
    },
    { daysAhead: 90 }
  );
  const res = await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Patient was in hospital" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.outcome).toBe("written_off");
  const r = await row(id);
  expect(r.no_show_excuse_outcome).toBe("written_off");
  const { data: appt } = await db.from("appointments").select("pay_later_outcome").eq("id", id).single();
  expect(appt!.pay_later_outcome).toBe("written_off");
  const { data: cost } = await db.from("business_expenses").select("amount_paise").eq("source_appointment_id", id);
  expect(cost).toHaveLength(1);
  expect(cost![0].amount_paise).toBe(49900);
  expect((await post(adminCtx, "/api/admin/excuse-no-show", { appointmentId: id, reason: "Patient was in hospital" })).status).toBe(409);
  // Reopening wipes the no-show and everything about it.
  const reopened = await post(adminCtx, "/api/admin/reopen-session", { appointmentId: id });
  expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
  const after = await row(id);
  expect(after).toMatchObject({
    status: "confirmed",
    no_show: false,
    no_show_excused_at: null,
    no_show_excuse_outcome: null,
    no_show_disputed_at: null,
    no_show_base_share_percent: null,
  });
});
