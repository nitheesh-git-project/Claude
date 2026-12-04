// QA Booking Scenarios, Part 2 proposals (docs/audit/BOOKING-QA.md) -- the
// pieces that touch a route or a setting:
//
//   BQF-001  a paid visit the clinic cannot serve: the admin tells the patient
//            once; an unservable-less visit is refused; a non-admin is refused  (M1 M2)
//   BQF-002  the four new settings validate their range, round trip and clear   (M3 M4 M6)
//
// Own patient and own purchase, removed after. The settings are put back.
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, QA_EMAILS, adminClient, clinicSlot, cookieHeaderFor, deleteFixtureAccount } from "./helpers";
import { foundOrCreate } from "./bookingQaFixtures";
import { createFixtureAccount, insertBooking, type FixtureAccount } from "./moneyFixtures";

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const db: SupabaseClient = adminClient();
let adminCookie = "";
let patientCookie = "";
let patient: FixtureAccount;
let packageId = "";
let categoryId = "";
const purchaseIds: string[] = [];
let originalSettings: Record<string, unknown> = {};

const SETTING_KEYS = [
  "paid_visit_response_hours",
  "programme_confirmation_hours",
  "programme_offer_after_hours",
  "therapist_cash_limit_paise",
];

async function post(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

test.beforeAll(async () => {
  adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  patient = await createFixtureAccount(db, "patient", "bqf-patient");
  patientCookie = await cookieHeaderFor(patient.email);
  categoryId = await foundOrCreate(db, "treatment_categories", { title: "QA Followup Condition" }, { points: [], price_paise: 90_000, duration_minutes: 60 }, { active: true });
  packageId = await foundOrCreate(
    db,
    "home_visit_packages",
    { category_id: categoryId, visit_count: 1 },
    { title: "QA Followup visit", visit_duration_minutes: 60, care_plan_course: false },
    { price_paise: 100_000, active: true }
  );
  const { data } = await db.from("site_settings").select(SETTING_KEYS.join(",")).maybeSingle();
  originalSettings = (data ?? {}) as unknown as Record<string, unknown>;
});

test.afterAll(async () => {
  if (patient) {
    await db.from("appointments").update({ status: "cancelled" }).eq("patient_id", patient.id).in("status", ["requested", "confirmed"]);
    await deleteFixtureAccount(patient.id);
  }
  for (const key of SETTING_KEYS) {
    if (key in originalSettings) await post("/api/admin/update-setting", adminCookie, { key, value: originalSettings[key] });
  }
  await db.from("home_visit_packages").update({ active: false }).eq("category_id", categoryId);
  await db.from("treatment_categories").update({ active: false }).eq("id", categoryId);
});

test("BQF-001: a paid visit the clinic cannot serve is told to the patient once; others are refused", async () => {
  const { data: purchase, error: pErr } = await db
    .from("home_visit_package_purchases")
    .insert({
      patient_id: patient.id,
      package_id: packageId,
      visit_count: 1,
      visits_used: 1,
      amount_paid_paise: 100_000,
      travel_fee_paise: 12_000,
      payment_mode: "prepaid",
      payment_status: "paid",
      status: "active",
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  expect(pErr?.message ?? null).toBeNull();
  purchaseIds.push(purchase!.id as string);

  // The time has passed with nobody on it: the visit cannot go ahead as booked.
  const past = await insertBooking(
    db,
    {
      patient_id: patient.id,
      concern: "QA unservable visit",
      duration_minutes: 60,
      visit_mode: "home_visit",
      status: "requested",
      payment_status: "paid",
      amount_paid_paise: 100_000,
      travel_fee_paise: 12_000,
      home_visit_purchase_id: purchase!.id,
      visit_address_line1: "QA Followup Road",
      visit_pincode: "600017",
      paid_at: new Date().toISOString(),
    },
    { slotTime: clinicSlot(-3, 10) }
  );

  // Signed out and a patient are refused; the route names nothing.
  expect((await post("/api/admin/offer-new-time", "", { appointmentId: past.id })).status).toBe(403);
  expect((await post("/api/admin/offer-new-time", patientCookie, { appointmentId: past.id })).status).toBe(403);

  // Malformed bodies are 400, not 500.
  const malformed = await fetch(`${BASE}/api/admin/offer-new-time`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: "{not json",
  });
  expect(malformed.status).toBe(400);
  expect((await post("/api/admin/offer-new-time", adminCookie, { appointmentId: 42 })).status).toBe(400);
  expect((await post("/api/admin/offer-new-time", adminCookie, {})).status).toBe(400);

  // M1 -- the admin tells the patient.
  const first = await post("/api/admin/offer-new-time", adminCookie, { appointmentId: past.id });
  expect(first.status, first.text).toBe(200);
  expect(first.json.success).toBe(true);
  const { data: stamped } = await db.from("appointments").select("new_time_offered_at, status").eq("id", past.id).single();
  expect(stamped!.new_time_offered_at).not.toBeNull();
  expect(stamped!.status).toBe("requested");

  // M2 -- telling twice does not restart the window.
  const second = await post("/api/admin/offer-new-time", adminCookie, { appointmentId: past.id });
  expect(second.status, second.text).toBe(200);
  expect(second.json.alreadyTold).toBe(true);
  const { data: again } = await db.from("appointments").select("new_time_offered_at").eq("id", past.id).single();
  expect(again!.new_time_offered_at).toBe(stamped!.new_time_offered_at);

  // The action is in the audit log, once.
  const { data: log } = await db.from("admin_activity_log").select("id").eq("action", "session.offer_new_time").eq("target_id", past.id);
  expect(log?.length ?? 0).toBe(1);

  // A visit the clinic can serve (a future slot in a served area, nobody paid
  // for yet) is not "unservable": refused, nothing stamped.
  const unrelated = await insertBooking(
    db,
    {
      patient_id: patient.id,
      concern: "QA online",
      duration_minutes: 60,
      visit_mode: "online",
      status: "requested",
      payment_status: "unpaid",
    },
    { slotTime: clinicSlot(14, 11) }
  );
  const refused = await post("/api/admin/offer-new-time", adminCookie, { appointmentId: unrelated.id });
  expect(refused.status, refused.text).toBe(409);
  const { data: untouched } = await db.from("appointments").select("new_time_offered_at").eq("id", unrelated.id).single();
  expect(untouched!.new_time_offered_at).toBeNull();
});

test("BQF-002: the wait, response and cash-limit settings validate their range and round trip", async () => {
  const set = (key: string, value: unknown) => post("/api/admin/update-setting", adminCookie, { key, value });

  for (const [key, bad] of [
    ["paid_visit_response_hours", 0],
    ["paid_visit_response_hours", 169],
    ["paid_visit_response_hours", 1.5],
    ["programme_confirmation_hours", "soon"],
    ["programme_offer_after_hours", 337],
    ["therapist_cash_limit_paise", 0],
    ["therapist_cash_limit_paise", -5],
  ] as const) {
    const res = await set(key, bad);
    expect(res.status, `${key}=${JSON.stringify(bad)}: ${res.text}`).toBe(400);
  }

  for (const [key, good] of [
    ["paid_visit_response_hours", 12],
    ["programme_confirmation_hours", 6],
    ["programme_offer_after_hours", 30],
    ["therapist_cash_limit_paise", 500_000],
  ] as const) {
    const res = await set(key, good);
    expect(res.status, `${key}=${good}: ${res.text}`).toBe(200);
  }
  const { data: saved } = await db.from("site_settings").select(SETTING_KEYS.join(",")).maybeSingle();
  expect(saved).toMatchObject({
    paid_visit_response_hours: 12,
    programme_confirmation_hours: 6,
    programme_offer_after_hours: 30,
    therapist_cash_limit_paise: 500_000,
  });

  // Blank clears the cash limit: null is "no limit", never zero.
  expect((await set("therapist_cash_limit_paise", null)).status).toBe(200);
  const { data: cleared } = await db.from("site_settings").select("therapist_cash_limit_paise").maybeSingle();
  expect(cleared!.therapist_cash_limit_paise).toBeNull();
});
