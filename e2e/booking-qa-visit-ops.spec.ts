// QA Booking Scenarios (docs/audit/BOOKING-QA.md) -- sections F, G, H and L:
// cash at the door, assigning a visit, the admin's gates, and the role
// matrix and malformed bodies across every booking route.
//
//   BQO-001  completing a cash visit needs the cash recorded for a therapist;
//            an admin may correct the record                                  (F3 F4)
//   BQO-002  assigning: a prepaid visit confirms, a cash visit stays requested,
//            the travel buffer binds a visit and not an online session        (G1 G2 G5)
//   BQO-003  retrying the calendar sync on a visit that already has its event
//            makes no second one                                              (G3 G4)
//   BQO-004  the admin's gates: scope on every area and price route, and the
//            audit rows a price change writes                                 (H5 H7 H8)
//   BQO-005  every booking route: signed out, wrong role, malformed body      (L2 L6)
//
// Own patients, own therapist and own price, removed after.
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient, clinicSlot, cookieHeaderFor, deleteFixtureAccount } from "./helpers";
import { foundOrCreate, stableAccount } from "./bookingQaFixtures";
import { createFixtureAccount, insertBooking, type FixtureAccount } from "./moneyFixtures";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const db: SupabaseClient = adminClient();
const PRICE = 100_000;
const FEE = 12_000;

let therapist: FixtureAccount;
const patients: FixtureAccount[] = [];
let therapistCookie = "";
let adminCookie = "";
let packageId = "";
let categoryId = "";
const purchaseIds: string[] = [];
const overrideKeys: { date: string; hour: number }[] = [];

async function call(method: "GET" | "POST", path: string, cookie: string, body?: unknown, raw?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

async function newPatient(label: string) {
  const p = await createFixtureAccount(db, "patient", label);
  patients.push(p);
  return p;
}

async function visitPurchase(patientId: string, mode: "prepaid" | "cash_on_visit") {
  const { data, error } = await db
    .from("home_visit_package_purchases")
    .insert({
      patient_id: patientId,
      package_id: packageId,
      visit_count: 1,
      visits_used: 1,
      amount_paid_paise: PRICE,
      travel_fee_paise: FEE,
      payment_mode: mode,
      payment_status: mode === "prepaid" ? "paid" : "unpaid",
      status: "active",
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  purchaseIds.push(data!.id as string);
  return data!.id as string;
}

async function visit(patientId: string, mode: "prepaid" | "cash_on_visit", slotTime: string, over: Record<string, unknown> = {}) {
  const purchaseId = await visitPurchase(patientId, mode);
  return insertBooking(
    db,
    {
      patient_id: patientId,
      concern: "QA home visit",
      duration_minutes: 60,
      visit_mode: "home_visit",
      status: "requested",
      payment_status: mode === "prepaid" ? "paid" : "unpaid",
      payment_method: mode === "prepaid" ? null : "cash",
      amount_paid_paise: mode === "prepaid" ? PRICE : null,
      travel_fee_paise: FEE,
      home_visit_purchase_id: purchaseId,
      visit_address_line1: "QA Ops Road",
      visit_pincode: "600017",
      ...over,
    },
    { slotTime }
  );
}

async function openFor(slot: string) {
  const ist = new Date(new Date(slot).getTime() + 5.5 * 3_600_000);
  const date = ist.toISOString().slice(0, 10);
  const hour = ist.getUTCHours();
  await db
    .from("therapist_availability_override")
    .upsert({ therapist_id: therapist.id, date, hour, available: true, note: "e2e" }, { onConflict: "therapist_id,date,hour" });
  overrideKeys.push({ date, hour });
}

test.beforeAll(async () => {
  // The therapist is a stable account: BQO-001 has an admin complete a
  // visit, and a completed session writes an append-only settlement that
  // pins the therapist (and the patient) for good.
  therapist = await stableAccount(db, "therapist", "visit-ops", { revenue_share_percent: 60, home_visit_revenue_share_percent: 60 });
  therapistCookie = await cookieHeaderFor(therapist.email);
  adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  categoryId = await foundOrCreate(
    db,
    "treatment_categories",
    { title: "QA Ops Condition" },
    { points: [], price_paise: 90_000, duration_minutes: 60 },
    { active: true }
  );
  packageId = await foundOrCreate(
    db,
    "home_visit_packages",
    { category_id: categoryId, visit_count: 1 },
    { title: "QA Ops visit", visit_duration_minutes: 60, care_plan_course: false },
    { price_paise: PRICE, active: true }
  );
});

test.afterAll(async () => {
  for (const k of overrideKeys) {
    await db.from("therapist_availability_override").delete().eq("therapist_id", therapist.id).eq("date", k.date).eq("hour", k.hour);
  }
  const open = ["requested", "confirmed"];
  for (const p of patients) await db.from("appointments").update({ status: "cancelled" }).eq("patient_id", p.id).in("status", open);
  for (const p of patients) await deleteFixtureAccount(p.id);
  if (therapist) await db.from("appointments").update({ status: "cancelled" }).eq("therapist_id", therapist.id).in("status", open);
  await db.from("home_visit_packages").update({ active: false }).eq("category_id", categoryId);
  await db.from("treatment_categories").update({ active: false }).eq("id", categoryId);
});

test("BQO-001: a therapist cannot close a cash visit before recording the cash; an admin may correct the record", async () => {
  const patient = await newPatient("bqo-cash");
  const istHour = new Date(Date.now() + 5.5 * 3_600_000).getUTCHours();
  const v = await visit(patient.id, "cash_on_visit", clinicSlot(0, istHour), { therapist_id: therapist.id, status: "confirmed" });

  // F4 -- nothing recorded: refused, in words that say what to do.
  const early = await call("POST", "/api/appointments/complete-session", therapistCookie, { appointmentId: v.id });
  expect(early.status, early.text).toBe(409);
  expect(String(early.json.error)).toMatch(/cash|paid/i);
  const { data: still } = await db.from("appointments").select("status, payment_status").eq("id", v.id).single();
  expect(still).toMatchObject({ status: "confirmed", payment_status: "unpaid" });

  // F3 -- recording it is the step the refusal names; after it the payment
  // check no longer stands in the way.
  const rec = await call("POST", "/api/therapist/record-cash-collection", therapistCookie, { appointmentId: v.id });
  expect(rec.status, rec.text).toBe(200);
  const after = await call("POST", "/api/appointments/complete-session", therapistCookie, { appointmentId: v.id });
  if (after.status === 409 || after.status === 400) {
    expect(String(after.json.error), "the cash is recorded, so only the clinical record can still stop it").not.toMatch(/hasn't been paid for/i);
  }

  // F4 -- an admin correcting the record is not stopped by the payment rule.
  // A stable patient and a slot of its own each run: a completed visit
  // keeps its settlement for good, so it can neither be deleted nor reused.
  const other = await stableAccount(db, "patient", "visit-ops-admin");
  const uniqueSlot = new Date(new Date(clinicSlot(-1, 10)).getTime() + (Date.now() % 3_000_000)).toISOString();
  const v2 = await visit(other.id, "cash_on_visit", uniqueSlot, { therapist_id: therapist.id, status: "confirmed" });
  const adminDone = await call("POST", "/api/appointments/complete-session", adminCookie, { appointmentId: v2.id });
  expect(adminDone.status, adminDone.text).toBe(200);
  const { data: settled } = await db.from("appointments").select("status").eq("id", v2.id).single();
  expect(settled!.status).toBe("completed");
});

test("BQO-002: assigning confirms a prepaid visit, leaves a cash visit requested, and pads a visit with travel", async () => {
  const p1 = await newPatient("bqo-assign-a");
  const p2 = await newPatient("bqo-assign-b");
  const p3 = await newPatient("bqo-assign-c");
  const p4 = await newPatient("bqo-assign-d");

  const prepaidSlot = clinicSlot(12, 11);
  const cashSlot = clinicSlot(12, 16);
  await openFor(prepaidSlot);
  await openFor(cashSlot);
  const prepaid = await visit(p1.id, "prepaid", prepaidSlot);
  const cash = await visit(p2.id, "cash_on_visit", cashSlot);

  // G1 -- a paid visit is confirmed by the assign.
  const a1 = await call("POST", "/api/admin/assign-appointment", adminCookie, { appointmentId: prepaid.id, therapistId: therapist.id });
  expect(a1.status, a1.text).toBe(200);
  expect((await db.from("appointments").select("status, therapist_id").eq("id", prepaid.id).single()).data).toMatchObject({ status: "confirmed", therapist_id: therapist.id });

  // G2 -- an unpaid cash visit is assigned and stays requested.
  const a2 = await call("POST", "/api/admin/assign-appointment", adminCookie, { appointmentId: cash.id, therapistId: therapist.id });
  expect(a2.status, a2.text).toBe(200);
  expect((await db.from("appointments").select("status, therapist_id").eq("id", cash.id).single()).data).toMatchObject({ status: "requested", therapist_id: therapist.id });

  // G5 -- a visit starting an hour after another ends 15 minutes inside the
  // 45-minute travel buffer: refused as no longer free. The roster is open.
  const { data: settings } = await db.from("site_settings").select("home_visit_travel_buffer_minutes").maybeSingle();
  expect((settings?.home_visit_travel_buffer_minutes as number) ?? 45).toBeGreaterThan(0);
  const nextSlot = clinicSlot(12, 12);
  await openFor(nextSlot);
  const tight = await visit(p3.id, "prepaid", nextSlot);
  const refused = await call("POST", "/api/admin/assign-appointment", adminCookie, { appointmentId: tight.id, therapistId: therapist.id });
  expect(refused.status, refused.text).toBe(409);
  expect(JSON.stringify(refused.json)).toMatch(/free|booked|travel|clash|conflict/i);
  expect((await db.from("appointments").select("therapist_id").eq("id", tight.id).single()).data!.therapist_id).toBeNull();

  // The same back-to-back hour for an online session is allowed: the buffer
  // is a home-visit rule.
  const online = await insertBooking(db, { patient_id: p4.id, visit_mode: "online", duration_minutes: 60, payment_status: "paid", amount_paid_paise: 90_000 }, { slotTime: nextSlot });
  const ok = await call("POST", "/api/admin/assign-appointment", adminCookie, { appointmentId: online.id, therapistId: therapist.id });
  expect(ok.status, ok.text).toBe(200);
});

test("BQO-003: a visit that already has its calendar event is synced, and a retry makes no second one", async () => {
  const p = await newPatient("bqo-sync");
  const slot = clinicSlot(14, 11);
  const v = await visit(p.id, "prepaid", slot, { therapist_id: therapist.id, status: "confirmed", google_event_id: "evt_qa_existing" });

  // G3/G4 -- no Meet link by design; the event id is the proof of sync.
  const retry = await call("POST", "/api/admin/retry-meet-sync", adminCookie, { appointmentId: v.id });
  expect(retry.status, retry.text).toBe(200);
  const { data } = await db.from("appointments").select("google_event_id, meet_link").eq("id", v.id).single();
  expect(data).toMatchObject({ google_event_id: "evt_qa_existing", meet_link: null });
});

test("BQO-004: area and price controls answer only the catalog scopes, and a price change is audited", async () => {
  const finance = await cookieHeaderFor("qa.admin.finance@example.test");
  const ops = await cookieHeaderFor("qa.admin.ops@example.test");
  const clinical = await cookieHeaderFor("qa.admin.clinical@example.test");
  const routes: [string, Record<string, unknown>][] = [
    ["/api/admin/set-home-visit-price", { pricePaise: 150_000 }],
    ["/api/admin/update-home-visit-area", { id: "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11", active: false }],
    ["/api/admin/delete-home-visit-area", { id: "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11" }],
    ["/api/admin/update-home-visit-waitlist-status", { id: "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11", status: "contacted" }],
  ];
  for (const [path, body] of routes) {
    for (const [who, cookie] of [["finance", finance], ["clinical", clinical], ["patient", await cookieHeaderFor(QA_EMAILS.patientA)], ["signed out", ""]] as [string, string][]) {
      const res = await call("POST", path, cookie, body);
      expect([401, 403], `${path} as ${who}: ${res.text}`).toContain(res.status);
    }
  }

  // The operations scope owns the catalog ("Bookings, people and catalog"):
  // it is let through the door. A row that does not exist answers 404-ish, not
  // 401/403, so nothing is changed by asking.
  for (const [path, body] of routes.slice(1)) {
    const res = await call("POST", path, ops, body);
    expect([401, 403], `${path} as ops: ${res.text}`).not.toContain(res.status);
  }

  // H5/H8 -- a price changes in place; the audit log records create then update.
  const before = new Date().toISOString();
  const set = await call("POST", "/api/admin/set-home-visit-price", adminCookie, { categoryId, pricePaise: PRICE + 5_000 });
  expect(set.status, set.text).toBe(200);
  const { data: rows } = await db.from("home_visit_packages").select("id, price_paise, active").eq("category_id", categoryId).eq("active", true).eq("visit_count", 1);
  expect(rows).toHaveLength(1);
  expect(rows![0].price_paise).toBe(PRICE + 5_000);
  const { data: log } = await db.from("admin_activity_log").select("action, created_at").gte("created_at", before).in("action", ["catalog.update", "catalog.create"]);
  expect((log ?? []).length, "the change is in the audit log").toBeGreaterThan(0);
});

test("BQO-005: every booking route refuses a stranger and a wrong role, and a malformed body is a 400", async () => {
  const patient = await cookieHeaderFor(QA_EMAILS.patientA);
  const patientRoutes = [
    "/api/home-visit/create-order",
    "/api/home-visit/book-cash",
    "/api/home-visit/book-visits",
    "/api/home-visit/verify",
    "/api/appointments/book-package-sessions",
    "/api/appointments/book-with-package",
    "/api/appointments/home-visit-time-request",
  ];
  const adminRoutes = [
    "/api/admin/assign-appointment",
    "/api/admin/reassign-package-therapist",
    "/api/admin/set-home-visit-price",
    "/api/admin/update-home-visit-area",
    "/api/admin/retry-meet-sync",
  ];
  for (const path of [...patientRoutes, ...adminRoutes]) {
    // L2 -- a signed-out caller is never told what the route wanted.
    const anon = await call("POST", path, "", {});
    expect([401, 403], `${path} signed out: ${anon.text}`).toContain(anon.status);
  }
  for (const path of adminRoutes) {
    const asPatient = await call("POST", path, patient, {});
    expect(asPatient.status, `${path} as a patient: ${asPatient.text}`).toBe(403);
    expect(asPatient.text, "a patient is never pointed at the back office").not.toMatch(/\/admin\/dashboard/);
  }
  for (const path of ["/api/home-visit/create-order", "/api/home-visit/book-cash", "/api/home-visit/book-visits", "/api/appointments/book-package-sessions", "/api/appointments/home-visit-time-request"]) {
    // L6 -- a body that is not JSON is the caller's mistake.
    const bad = await call("POST", path, patient, undefined, "{not json");
    expect(bad.status, `${path} malformed: ${bad.text}`).toBe(400);
  }
  for (const path of adminRoutes) {
    const bad = await call("POST", path, adminCookie, undefined, "{not json");
    expect(bad.status, `${path} malformed: ${bad.text}`).toBe(400);
  }
});
