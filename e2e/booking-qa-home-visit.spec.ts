// QA Booking Scenarios (docs/audit/BOOKING-QA.md) -- sections A to F and H:
// the home-visit entry, the service area, the address, slot picking, a
// prepaid visit and a cash visit, driven at the routes where a caller who
// skips the forms would meet each rule.
//
//   HVQ-001  check-area: served, unserved, malformed, switch off          (A8 B1 B2 B6)
//   HVQ-002  waitlist: saved, a served pincode refused, bad input          (B3 B4)
//   HVQ-003  a price is the server's: own, clinic-wide, none, tampered,
//            a programme row, an inactive row, an unserved pincode         (A5 A12 E2 E3 E4 E5)
//   HVQ-004  cash booking slot rules: lead time, window, hour, closed hour,
//            the patient's own overlap                                     (D2 D3 D4 D5 D9)
//   HVQ-005  a cash visit: unpaid for life, address snapshot, travel fee,
//            zone, a full address book                                     (C1 C2 C3 C4 D6 F1 F2)
//   HVQ-006  a prepaid visit end to end through the fake gateway           (E1 E6 E7)
//   HVQ-007  a paid programme's visits: lead time per slot, a deactivated
//            area still books at the frozen fee                            (D2 H4)
//
// Everything it creates is its own: a patient, a condition with its own
// home-visit price, two areas and a roster hour. The clinic-wide price and
// the settings it flips are put back. Append-only payment rows are written
// by HVQ-006, so the file runs on a disposable project only.
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  clinicSlot,
  cookieHeaderFor,
  profileIdFor,
} from "./helpers";
import { clearAddresses, foundOrCreate, releaseAndCancel, stableAccount } from "./bookingQaFixtures";
import { fakeGatewaySkipReason, gateway, checkoutSignature } from "./fakeGateway";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const db: SupabaseClient = adminClient();
const STAMP = Date.now();
const SERVED = "599211";
const SERVED_OFF = "599212";
const UNSERVED = "599299";
const OWN_PRICE = 120_000;
const FEE = 15_000;
const FEE_OFF = 22_500;
const ADDRESS = { line1: "12 QA Visit Lane", city: "Chennai", state: "TN", pincode: SERVED };

let patient: { id: string; email: string };
let cookie = "";
let categoryId = "";
const categoryTitle = "QA Visit Condition";
let ownPackageId = "";
let bareCategoryId = "";
let areaId = "";
let areaOffId = "";
let clinicWide: { id: string; active: boolean } | null = null;
const purchaseIds: string[] = [];
const closers: (() => Promise<void>)[] = [];
let origOutside = false;
let templateKey: { therapist_id: string; day_of_week: number; hour: number } | null = null;

async function post(path: string, body: unknown, headers: Record<string, string> = {}, who = cookie) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: who, ...headers },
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

async function setSetting(patch: Record<string, unknown>) {
  const { error } = await db.from("site_settings").update(patch).not("id", "is", null);
  expect(error?.message ?? null).toBeNull();
}

async function settings() {
  const { data } = await db
    .from("site_settings")
    .select(
      "home_visit_enabled, home_visit_cash_enabled, home_visit_lead_time_hours, booking_horizon_days, home_visit_travel_buffer_minutes"
    )
    .maybeSingle();
  return data as {
    home_visit_enabled: boolean;
    home_visit_cash_enabled: boolean;
    home_visit_lead_time_hours: number;
    booking_horizon_days: number;
    home_visit_travel_buffer_minutes: number;
  };
}

/** A clinic hour `daysAhead` out that a QA therapist's roster takes, so the
 *  open-hours check has a real answer and this slot passes it. The roster
 *  is a weekly-template row of the spec's own (removed after) plus nothing
 *  else of the clinic's. */
async function openClinicHour(daysAhead: number, hour: number): Promise<string> {
  const slot = clinicSlot(daysAhead, hour);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const ist = new Date(new Date(slot).getTime() + 5.5 * 3_600_000);
  const date = ist.toISOString().slice(0, 10);
  const { error } = await db
    .from("therapist_availability_override")
    .upsert({ therapist_id: therapistId, date, hour, available: true, note: "e2e" }, { onConflict: "therapist_id,date,hour" });
  expect(error?.message ?? null).toBeNull();
  closers.push(async () => {
    await db
      .from("therapist_availability_override")
      .delete()
      .eq("therapist_id", therapistId)
      .eq("date", date)
      .eq("hour", hour)
      .eq("note", "e2e");
  });
  return slot;
}

/** Makes the open-hours check live: a weekly-template row for QA therapist A
 *  (a clinic nobody has set a roster for is "not checked", so no hour would
 *  ever be closed). Taken only if the clinic has none of its own there. */
async function ensureRosterIsChecked() {
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const { count } = await db.from("therapist_availability_template").select("id", { count: "exact", head: true });
  if (count && count > 0) return;
  const key = { therapist_id: therapistId, day_of_week: 3, hour: 9 };
  const { error } = await db.from("therapist_availability_template").insert(key);
  expect(error?.message ?? null).toBeNull();
  templateKey = key;
}

async function purchaseRow(id: string) {
  const { data } = await db.from("home_visit_package_purchases").select("*").eq("id", id).single();
  return data as Record<string, unknown>;
}

async function cashBook(slotDateTime: string, extra: Record<string, unknown> = {}, address: Record<string, unknown> = ADDRESS) {
  const res = await post("/api/home-visit/book-cash", { categoryId, address, slotDateTime, ...extra });
  const pid = res.json.homeVisitPurchaseId as string | undefined;
  if (pid) purchaseIds.push(pid);
  return res;
}

test.beforeAll(async () => {
  origOutside = (await db.from("site_settings").select("home_visit_outside_india").maybeSingle()).data?.home_visit_outside_india ?? false;
  patient = await stableAccount(db, "patient", "home-visit");
  await releaseAndCancel(db, "patient_id", patient.id);
  await clearAddresses(db, patient.id);
  cookie = await cookieHeaderFor(patient.email);

  const mk = (title: string) =>
    foundOrCreate(
      db,
      "treatment_categories",
      { title },
      { description: "A condition seeded by the booking QA spec.", points: ["Point"], price_paise: 99_900, duration_minutes: 60 },
      { active: true }
    );
  categoryId = await mk(categoryTitle);
  bareCategoryId = await mk(`${categoryTitle} (no own price)`);

  ownPackageId = await foundOrCreate(
    db,
    "home_visit_packages",
    { category_id: categoryId, visit_count: 1 },
    { title: `Home visit - ${categoryTitle}`, visit_duration_minutes: 60, care_plan_course: false },
    { price_paise: OWN_PRICE, active: true }
  );

  const { data: cw } = await db
    .from("home_visit_packages")
    .select("id, active")
    .eq("visit_count", 1)
    .eq("care_plan_course", false)
    .is("category_id", null)
    .eq("active", true)
    .maybeSingle();
  clinicWide = cw ? { id: cw.id as string, active: true } : null;

  areaId = await foundOrCreate(db, "home_visit_areas", { pincode: SERVED }, { city: "Chennai", area_name: "QA Served" }, { travel_fee_paise: FEE, active: true });
  areaOffId = await foundOrCreate(db, "home_visit_areas", { pincode: SERVED_OFF }, { city: "Chennai", area_name: "QA Off" }, { travel_fee_paise: FEE_OFF, active: true });
  await db.from("home_visit_areas").update({ active: false }).eq("pincode", UNSERVED);
  await ensureRosterIsChecked();
});

test.afterAll(async () => {
  await setSetting({ home_visit_enabled: true, home_visit_cash_enabled: true, home_visit_outside_india: origOutside });
  if (clinicWide) await db.from("home_visit_packages").update({ active: true }).eq("id", clinicWide.id);
  for (const close of closers) await close();
  if (templateKey) {
    await db
      .from("therapist_availability_template")
      .delete()
      .eq("therapist_id", templateKey.therapist_id)
      .eq("day_of_week", templateKey.day_of_week)
      .eq("hour", templateKey.hour);
  }
  // Book-through-a-route rows are append-only (the credit ledger), so the
  // fixture patient stays and is reset by the next run; what it held is
  // given back and cancelled, and the shared fixtures are switched off.
  if (patient?.id) await releaseAndCancel(db, "patient_id", patient.id);
  await db.from("home_visit_waitlist").delete().like("note", "qa-booking-%");
  await db.from("home_visit_areas").update({ active: false }).in("pincode", [SERVED, SERVED_OFF]);
  await db.from("home_visit_packages").update({ active: false }).eq("category_id", categoryId);
  await db.from("treatment_categories").update({ active: false }).in("id", [categoryId, bareCategoryId].filter(Boolean));
});

test("HVQ-001: check-area answers served, unserved and malformed, and says nothing while the switch is off", async () => {
  // A8 -- the public answer, no sign-in needed.
  const served = await fetch(`${BASE}/api/home-visit/check-area?pincode=${SERVED}`);
  expect(served.status).toBe(200);
  const body = await served.json();
  expect(body).toMatchObject({ serviceable: true, pincode: SERVED, travelFeePaise: FEE });

  // B2 -- unserved is an answer, not an error.
  const unserved = await fetch(`${BASE}/api/home-visit/check-area?pincode=${UNSERVED}`);
  expect(unserved.status).toBe(200);
  expect(await unserved.json()).toMatchObject({ serviceable: false });

  // B6 -- five digits, seven digits, letters, a missing value.
  for (const bad of ["59921", "5992111", "abcdef", "", "59 921"]) {
    const res = await fetch(`${BASE}/api/home-visit/check-area?pincode=${encodeURIComponent(bad)}`);
    expect(res.status, `pincode "${bad}"`).toBe(400);
    expect((await res.json()).error).toMatch(/6-digit pincode/i);
  }

  // A deactivated area is not served.
  await db.from("home_visit_areas").update({ active: false }).eq("id", areaOffId);
  const off = await fetch(`${BASE}/api/home-visit/check-area?pincode=${SERVED_OFF}`);
  expect((await off.json()).serviceable).toBe(false);
  await db.from("home_visit_areas").update({ active: true }).eq("id", areaOffId);

  // A8 -- with the switch off there is no service to check against: 403,
  // and the purchase routes agree.
  await setSetting({ home_visit_enabled: false });
  try {
    const res = await fetch(`${BASE}/api/home-visit/check-area?pincode=${SERVED}`);
    expect(res.status).toBe(403);
    const order = await post("/api/home-visit/create-order", { categoryId, address: ADDRESS });
    expect(order.status).toBe(403);
    const cash = await cashBook(clinicSlot(6, 11));
    expect(cash.status).toBe(403);
  } finally {
    await setSetting({ home_visit_enabled: true });
  }
});

test("HVQ-002: the waitlist saves an unserved pincode and refuses a served one", async () => {
  const note = `qa-booking-${STAMP}`;
  const ok = await post("/api/home-visit/join-waitlist", { name: "QA Waiter", phone: "+919876543210", pincode: UNSERVED, city: "Chennai", note }, {}, "");
  expect(ok.status, ok.text).toBe(200);
  const { data: rows } = await db.from("home_visit_waitlist").select("pincode, status, note").eq("note", note);
  expect(rows).toHaveLength(1);
  expect(rows![0]).toMatchObject({ pincode: UNSERVED, status: "new" });

  // B4 -- a pincode the clinic serves is turned away, and says so.
  const served = await post("/api/home-visit/join-waitlist", { name: "QA", phone: "+919876543210", pincode: SERVED, note }, {}, "");
  expect(served.status).toBe(409);
  expect(served.json.serviceable).toBe(true);

  // B3 -- a malformed pincode or a phone nobody can ring is a validation message.
  expect((await post("/api/home-visit/join-waitlist", { phone: "+919876543210", pincode: "12" }, {}, "")).status).toBe(400);
  expect((await post("/api/home-visit/join-waitlist", { phone: "123", pincode: UNSERVED }, {}, "")).status).toBe(400);
  const { data: after } = await db.from("home_visit_waitlist").select("id").eq("note", note);
  expect(after).toHaveLength(1);
});

test("HVQ-003: the price is the server's -- own, clinic-wide, none, tampered, a programme row", async () => {
  // E3 -- the body names a condition and an address; an amount in it is ignored.
  const order = await post("/api/home-visit/create-order", {
    categoryId,
    address: { ...ADDRESS, saveToAddressBook: false },
    amount: 1,
    amountPaise: 1,
    pricePaise: 1,
    travelFeePaise: 0,
  });
  expect(order.status, order.text).toBe(200);
  expect(order.json.amount).toBe(OWN_PRICE + FEE);
  expect(order.json.breakdown).toMatchObject({ packagePricePaise: OWN_PRICE, travelFeePaise: FEE, totalPaise: OWN_PRICE + FEE });
  purchaseIds.push(order.json.homeVisitPurchaseId as string);
  const row = await purchaseRow(order.json.homeVisitPurchaseId as string);
  expect(row).toMatchObject({ amount_paid_paise: OWN_PRICE, travel_fee_paise: FEE, visit_count: 1, payment_mode: "prepaid", payment_status: "unpaid" });

  // C4 -- travel is per area and never folded into the price.
  const other = await post("/api/home-visit/create-order", { categoryId, address: { ...ADDRESS, pincode: SERVED_OFF, saveToAddressBook: false } });
  expect(other.json.amount).toBe(OWN_PRICE + FEE_OFF);
  purchaseIds.push(other.json.homeVisitPurchaseId as string);
  expect((await purchaseRow(other.json.homeVisitPurchaseId as string)).amount_paid_paise).toBe(OWN_PRICE);

  // A12 -- a condition with no price of its own and no clinic-wide row is
  // not on sale; it never borrows another condition's price.
  if (clinicWide) await db.from("home_visit_packages").update({ active: false }).eq("id", clinicWide.id);
  try {
    const none = await post("/api/home-visit/create-order", { categoryId: bareCategoryId, address: { ...ADDRESS, saveToAddressBook: false } });
    expect([400, 404, 409, 422]).toContain(none.status);
    expect(none.status, none.text).not.toBe(200);
    const noneCash = await cashBook(clinicSlot(6, 11), { categoryId: bareCategoryId });
    expect(noneCash.status, noneCash.text).not.toBe(200);
  } finally {
    if (clinicWide) await db.from("home_visit_packages").update({ active: true }).eq("id", clinicWide.id);
  }

  // With the clinic-wide row on, the bare condition uses it -- not the
  // sibling condition's own price.
  if (clinicWide) {
    const { data: cw } = await db.from("home_visit_packages").select("price_paise").eq("id", clinicWide.id).single();
    const bare = await post("/api/home-visit/create-order", { categoryId: bareCategoryId, address: { ...ADDRESS, saveToAddressBook: false } });
    expect(bare.status, bare.text).toBe(200);
    expect(bare.json.amount).toBe((cw!.price_paise as number) + FEE);
    purchaseIds.push(bare.json.homeVisitPurchaseId as string);
  }

  // E4 -- a legacy ?package= id is honoured only while it is a current price.
  const legacy = await post("/api/home-visit/create-order", { packageId: ownPackageId, address: { ...ADDRESS, saveToAddressBook: false } });
  expect(legacy.status, legacy.text).toBe(200);
  expect(legacy.json.amount).toBe(OWN_PRICE + FEE);
  purchaseIds.push(legacy.json.homeVisitPurchaseId as string);
  await db.from("home_visit_packages").update({ active: false }).eq("id", ownPackageId);
  const stale = await post("/api/home-visit/create-order", { packageId: ownPackageId, address: { ...ADDRESS, saveToAddressBook: false } });
  expect(stale.status, stale.text).not.toBe(200);
  await db.from("home_visit_packages").update({ active: true }).eq("id", ownPackageId);

  // A5 / E5 -- a multi-visit row is a programme: refused with the programme
  // sentence at both purchase routes, never sold as one visit.
  const { data: course, error } = await db
    .from("home_visit_packages")
    .insert({ title: `QA four visits ${STAMP}`, visit_count: 4, price_paise: 400_000, visit_duration_minutes: 60, care_plan_course: false, category_id: categoryId, active: true })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  try {
    for (const path of ["/api/home-visit/create-order", "/api/home-visit/book-cash"]) {
      const res = await post(path, { packageId: course!.id, address: { ...ADDRESS, saveToAddressBook: false }, slotDateTime: clinicSlot(6, 11) });
      expect(res.status, `${path}: ${res.text}`).toBe(403);
      expect(String(res.json.error)).toMatch(/programme/i);
    }
  } finally {
    await db.from("home_visit_packages").delete().eq("id", course!.id);
  }

  // E2 -- an unserved pincode is refused before any money moves, and no
  // purchase row is left behind for it.
  const { count: before } = await db.from("home_visit_package_purchases").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  const unserved = await post("/api/home-visit/create-order", { categoryId, address: { ...ADDRESS, pincode: UNSERVED } });
  expect(unserved.status).toBe(400);
  const { count: afterCount } = await db.from("home_visit_package_purchases").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  expect(afterCount).toBe(before);

  // A9 -- outside India with the switch off: refused at both sale routes.
  await setSetting({ home_visit_outside_india: false });
  for (const path of ["/api/home-visit/create-order", "/api/home-visit/book-cash"]) {
    const res = await post(path, { categoryId, address: { ...ADDRESS, saveToAddressBook: false }, slotDateTime: clinicSlot(6, 11) }, { "x-vercel-ip-country": "US" });
    expect(res.status, `${path}: ${res.text}`).toBe(403);
  }

  // A10 -- with the switch on, the same visitor buys it, in rupees.
  await setSetting({ home_visit_outside_india: true });
  try {
    const abroad = await post("/api/home-visit/create-order", { categoryId, address: { ...ADDRESS, saveToAddressBook: false } }, { "x-vercel-ip-country": "US" });
    expect(abroad.status, abroad.text).toBe(200);
    expect(abroad.json.currency).toBe("INR");
    expect(abroad.json.amount).toBe(OWN_PRICE + FEE);
    purchaseIds.push(abroad.json.homeVisitPurchaseId as string);
  } finally {
    await setSetting({ home_visit_outside_india: false });
  }
});

test("HVQ-004: a cash visit's slot rules -- lead time, window, whole hour, closed hour, overlap", async () => {
  const s = await settings();

  // D2 -- inside the home-visit lead time is refused by the route, not only
  // hidden by the picker. A forced call is the case the picker cannot stop.
  const tooSoon = new Date(Date.now() + (s.home_visit_lead_time_hours - 2) * 3_600_000);
  tooSoon.setMinutes(0, 0, 0);
  const soon = await cashBook(tooSoon.toISOString());
  expect(soon.status, soon.text).toBe(409);
  expect(String(soon.json.error)).toMatch(/at least \d+ hours/i);

  // D3 -- beyond the booking window.
  const far = await cashBook(clinicSlot(s.booking_horizon_days + 10, 11));
  expect(far.status).toBe(409);
  expect(far.json.code).toBe("beyond_booking_window");

  // D4 -- not on the hour.
  const off = new Date(clinicSlot(6, 11));
  off.setMinutes(30);
  const half = await cashBook(off.toISOString());
  expect(half.status).toBe(400);

  // D5 -- an hour nobody works: refused 409, nothing booked, no purchase.
  const { count: purchasesBefore } = await db.from("home_visit_package_purchases").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  const closed = await cashBook(clinicSlot(6, 3));
  expect(closed.status, closed.text).toBe(409);
  expect(closed.json.code).toBe("slot_not_open");
  const { count: purchasesAfter } = await db.from("home_visit_package_purchases").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  expect(purchasesAfter).toBe(purchasesBefore);

  // D9 -- the patient's own session at that hour: refused in words, and the
  // visit the purchase claimed is given back (no credit is spent for nothing).
  const slot = await openClinicHour(7, 14);
  const first = await cashBook(slot);
  expect(first.status, first.text).toBe(200);
  expect(first.json.visitBooked).toBe(true);
  const second = await cashBook(slot);
  expect(second.status).toBe(200);
  expect(second.json.visitBooked).toBe(false);
  expect(String(second.json.visitBookingError)).toMatch(/already have a session/i);
  const dup = await purchaseRow(second.json.homeVisitPurchaseId as string);
  expect(dup.visits_used, "the failed visit's claim is given back").toBe(0);
});

test("HVQ-005: a cash visit stays unpaid, carries its own address and travel fee, and reads the booking's zone", async () => {
  const slot = await openClinicHour(8, 15);
  const res = await cashBook(slot, { timezone: "Asia/Kolkata", notes: "Ring the bell twice" }, { ...ADDRESS, line2: "Block <b>C</b> & \"annex\"", saveToAddressBook: true });
  expect(res.status, res.text).toBe(200);
  expect(res.json.visitBooked, res.text).toBe(true);
  const appointmentId = res.json.appointmentId as string;

  // F1 -- assigned by nobody, stays requested; unpaid for its whole life.
  const { data: appt } = await db.from("appointments").select("*").eq("id", appointmentId).single();
  expect(appt).toMatchObject({
    status: "requested",
    therapist_id: null,
    visit_mode: "home_visit",
    payment_status: "unpaid",
    payment_method: "cash",
    travel_fee_paise: FEE,
    visit_address_line1: ADDRESS.line1,
    visit_pincode: SERVED,
  });
  // C8 -- special characters are stored as typed, never interpreted.
  expect(appt!.visit_address_line2).toBe('Block <b>C</b> & "annex"');
  // F2 -- a real zone is stored.
  expect(appt!.timezone).toBe("Asia/Kolkata");
  const purchase = await purchaseRow(res.json.homeVisitPurchaseId as string);
  expect(purchase).toMatchObject({ payment_mode: "cash_on_visit", payment_status: "unpaid", visits_used: 1, travel_fee_paise: FEE, visit_count: 1 });

  // C1/C9 -- saved to the address book, and it is the default for the purchase.
  const { data: saved } = await db.from("patient_addresses").select("id, line1").eq("patient_id", patient.id).eq("line1", ADDRESS.line1);
  expect(saved!.length).toBeGreaterThan(0);
  expect(purchase.default_address_id).toBeTruthy();

  // C2 -- editing the saved address afterwards leaves the booked visit alone.
  await db.from("patient_addresses").update({ line1: "Moved Elsewhere Road" }).eq("id", purchase.default_address_id as string);
  const { data: again } = await db.from("appointments").select("visit_address_line1").eq("id", appointmentId).single();
  expect(again!.visit_address_line1).toBe(ADDRESS.line1);

  // F2 -- no timezone sent: the clinic's is stored, never null.
  const slot2 = await openClinicHour(9, 15);
  const noZone = await cashBook(slot2, {}, { ...ADDRESS, saveToAddressBook: false });
  expect(noZone.status, noZone.text).toBe(200);
  const { data: a2 } = await db.from("appointments").select("timezone").eq("id", noZone.json.appointmentId as string).single();
  expect(a2!.timezone).toBeTruthy();

  // D6 -- a bare wall time is read in the booking's zone: 15:00 in
  // Los Angeles is a different instant from 15:00 in Chennai.
  const day = clinicSlot(10, 15).slice(0, 10);
  const wall = `${day}T15:00:00`;
  const laSlot = new Date(Date.parse(`${wall}-08:00`)).toISOString();
  const la = await cashBook(wall, { timezone: "America/Los_Angeles" }, { ...ADDRESS, saveToAddressBook: false });
  // The instant may be refused as closed (nobody works then) but never
  // as "not on the hour" and never read in the server's zone.
  expect(la.status, la.text).not.toBe(400);
  if (la.json.appointmentId) {
    const { data: a3 } = await db.from("appointments").select("slot_time").eq("id", la.json.appointmentId as string).single();
    const dst = new Date(wall + "Z").getTime();
    expect([laSlot, new Date(Date.parse(`${wall}-07:00`)).toISOString()]).toContain(new Date(a3!.slot_time as string).toISOString());
    expect(dst).toBeGreaterThan(0);
  }

  // C3 -- a full address book cannot stop a cash booking: the visit carries
  // its own copy and the patient is told the address was not saved.
  const { count } = await db.from("patient_addresses").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  for (let i = count ?? 0; i < 5; i++) {
    const { error } = await db.from("patient_addresses").insert({ patient_id: patient.id, line1: `QA filler ${i}`, pincode: SERVED, area_id: areaId });
    expect(error?.message ?? null).toBeNull();
  }
  const slot3 = await openClinicHour(11, 15);
  const full = await cashBook(slot3, {}, { ...ADDRESS, line1: "A sixth address", saveToAddressBook: true });
  expect(full.status, full.text).toBe(200);
  expect(full.json.visitBooked).toBe(true);
  expect(full.json.addressNotSaved).toBe(true);
  const { data: a4 } = await db.from("appointments").select("visit_address_line1").eq("id", full.json.appointmentId as string).single();
  expect(a4!.visit_address_line1).toBe("A sixth address");
});

test("HVQ-006: a prepaid visit is paid, booked once, and a late switch-off does not strand it", async () => {
  const skip = await fakeGatewaySkipReason();
  test.skip(!!skip, skip ?? "");
  const slot = await openClinicHour(9, 16);

  const order = await post("/api/home-visit/create-order", { categoryId, address: ADDRESS });
  expect(order.status, order.text).toBe(200);
  const purchaseId = order.json.homeVisitPurchaseId as string;
  const orderId = order.json.orderId as string;
  purchaseIds.push(purchaseId);
  const payment = await gateway.pay(orderId);

  // E6 -- the switch goes off and the area is deactivated between order and
  // verify: the money has moved, so verify neither refuses nor re-checks.
  await setSetting({ home_visit_enabled: false });
  await db.from("home_visit_areas").update({ active: false }).eq("id", areaId);
  try {
    const verify = () =>
      post("/api/home-visit/verify", {
        homeVisitPurchaseId: purchaseId,
        razorpay_order_id: orderId,
        razorpay_payment_id: payment.id,
        razorpay_signature: checkoutSignature(orderId, payment.id),
        slotDateTime: slot,
        timezone: "Asia/Kolkata",
        categoryId,
        // As the wizard sends it: the id create-order wrote, or none when
        // the address book was full and nothing was saved.
        address: { ...ADDRESS, id: order.json.addressId ?? null },
      });
    // E7 -- the browser callback twice at once: one booking.
    const [a, b] = await Promise.all([verify(), verify()]);
    expect([a.status, b.status], `${a.text} / ${b.text}`).toEqual([200, 200]);
    expect(a.json.visitBooked, a.text).toBe(true);
    expect(b.json.visitBooked, b.text).toBe(true);
  } finally {
    await setSetting({ home_visit_enabled: true });
    await db.from("home_visit_areas").update({ active: true }).eq("id", areaId);
  }
  const { data: rows } = await db.from("appointments").select("id, status, therapist_id, payment_status, amount_paid_paise, travel_fee_paise").eq("home_visit_purchase_id", purchaseId);
  expect(rows, "exactly one visit however many verifies arrived").toHaveLength(1);
  // E1 -- requested and unassigned until an admin assigns it; paid from the start.
  expect(rows![0]).toMatchObject({ status: "requested", therapist_id: null, payment_status: "paid", amount_paid_paise: OWN_PRICE, travel_fee_paise: FEE });
  const purchase = await purchaseRow(purchaseId);
  expect(purchase).toMatchObject({ payment_status: "paid", visits_used: 1 });
  expect(purchase.expires_at).toBeTruthy();

  // A forged signature changes nothing.
  const order2 = await post("/api/home-visit/create-order", { categoryId, address: { ...ADDRESS, saveToAddressBook: false } });
  purchaseIds.push(order2.json.homeVisitPurchaseId as string);
  const forged = await post("/api/home-visit/verify", {
    homeVisitPurchaseId: order2.json.homeVisitPurchaseId,
    razorpay_order_id: order2.json.orderId,
    razorpay_payment_id: "pay_forged",
    razorpay_signature: "0".repeat(64),
    slotDateTime: slot,
  });
  expect(forged.status).toBe(400);
  expect((await purchaseRow(order2.json.homeVisitPurchaseId as string)).payment_status).toBe("unpaid");
});

test("HVQ-007: a paid programme's visits keep the lead time per slot, and a deactivated area still books at the frozen fee", async () => {
  const s = await settings();
  const { data: address } = await db
    .from("patient_addresses")
    .insert({ patient_id: patient.id, line1: "Programme Road", pincode: SERVED_OFF, area_id: areaOffId, city: "Chennai" })
    .select("id")
    .single()
    .then((r) => r, () => ({ data: null }));
  // The patient already holds five saved addresses from HVQ-005: reuse one.
  const addressId = address?.id ?? (await db.from("patient_addresses").select("id").eq("patient_id", patient.id).limit(1).single()).data!.id;
  const { data: purchase, error } = await db
    .from("home_visit_package_purchases")
    .insert({
      patient_id: patient.id,
      package_id: ownPackageId,
      visit_count: 4,
      visits_used: 0,
      amount_paid_paise: 400_000,
      travel_fee_paise: FEE_OFF,
      payment_mode: "prepaid",
      payment_status: "paid",
      status: "active",
      default_address_id: addressId,
      expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  purchaseIds.push(purchase!.id as string);

  // The area the purchase was made in is withdrawn.
  await db.from("home_visit_areas").update({ active: false }).eq("id", areaOffId);
  try {
    const tooSoon = new Date(Date.now() + (s.home_visit_lead_time_hours - 2) * 3_600_000);
    tooSoon.setMinutes(0, 0, 0);
    const good = await openClinicHour(9, 17);
    const res = await post("/api/home-visit/book-visits", {
      homeVisitPurchaseId: purchase!.id,
      slots: [{ slotDateTime: tooSoon.toISOString() }, { slotDateTime: good }],
    });
    expect(res.status, res.text).toBe(200);
    const results = res.json.results as { success: boolean; error?: string }[];
    // D2 -- one too-soon pick does not throw the good one away.
    const byTime = results.map((r) => r.success);
    expect(byTime.filter(Boolean)).toHaveLength(1);
    expect(results.find((r) => !r.success)?.error).toMatch(/at least \d+ hours/i);
    // H4 -- booked with the frozen fee, no area re-check.
    const { data: appts } = await db.from("appointments").select("travel_fee_paise, status, therapist_id").eq("home_visit_purchase_id", purchase!.id);
    expect(appts).toHaveLength(1);
    expect(appts![0]).toMatchObject({ travel_fee_paise: FEE_OFF, status: "requested", therapist_id: null });
    // I9 analogue -- the counter is visits claimed, not completed.
    expect((await purchaseRow(purchase!.id as string)).visits_used).toBe(1);
  } finally {
    await db.from("home_visit_areas").update({ active: true }).eq("id", areaOffId);
  }
});
