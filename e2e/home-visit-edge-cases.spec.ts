// Edge cases across the home visit flow (Flow C): service areas and travel
// fees, cash at the door, the address, and asking for a new time. Each test
// pins a rule at the route, where a caller who skips the forms would meet it:
//
//   HV-001  home-visit routes answer a wrong-type field or a malformed id with 400, never 500
//   HV-002  a price change aimed at a condition never lands on the clinic-wide price
//   HV-003  a travel fee is rupees or nothing: true, "1e12" and Infinity are refused
//   HV-004  an area's on/off is a real true or false, and an unknown area is a 404
//   HV-005  a patient keeps at most five saved addresses, through the app or directly
//
// Uses the QA admin, therapist and patient read-only and its own fixture
// patient and areas, removed after.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  rlsClientFor,
} from "./helpers";

const db = adminClient();
const fixtures: string[] = [];
const AREA_PINCODES = ["599101", "599102", "599103", "599104", "599105"];
const WRONG_TYPES: unknown[] = [42, { a: 1 }, ["x"], true];
const SOME_ID = "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11";

async function post(cookie: string, path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
}

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

test.afterAll(async () => {
  await db.from("home_visit_areas").delete().in("pincode", AREA_PINCODES);
  for (const id of fixtures) await deleteFixtureAccount(id);
});

test("HV-001: home-visit routes answer a wrong-type field or a malformed id with 400, never 500", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const patient = await createFixtureAccount("hv types");
  fixtures.push(patient.id);
  const patientCookie = await cookieHeaderFor(patient.email);
  const address = { line1: "1 HV Road", city: "Chennai", state: "TN", pincode: "600017" };

  const cases: { cookie: string; path: string; base: Record<string, unknown>; keys: string[] }[] = [
    { cookie: patientCookie, path: "/api/home-visit/book-cash", base: { address, slotDateTime: clinicSlot(40, 11) }, keys: ["timezone", "notes"] },
    { cookie: patientCookie, path: "/api/patient/addresses/save", base: { label: "Home", ...address }, keys: ["line1", "city", "label", "contactPhone"] },
    { cookie: adminCookie, path: "/api/admin/correct-cash-amount", base: { appointmentId: SOME_ID, amountPaise: 100, reason: "a reason long enough" }, keys: ["appointmentId", "reason"] },
    { cookie: adminCookie, path: "/api/admin/update-home-visit-address", base: { appointmentId: SOME_ID, ...address }, keys: ["line1", "city"] },
  ];
  for (const c of cases) {
    for (const key of c.keys) {
      for (const wrong of WRONG_TYPES) {
        const res = await post(c.cookie, c.path, { ...c.base, [key]: wrong });
        expect(res.status, `${c.path} with ${key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
      }
    }
  }

  const malformed: [string, string, string][] = [
    [patientCookie, "/api/patient/addresses/remove", "id"],
    [patientCookie, "/api/appointments/home-visit-time-request", "appointmentId"],
    [therapistCookie, "/api/therapist/record-cash-collection", "appointmentId"],
    [adminCookie, "/api/admin/delete-home-visit-area", "id"],
    [adminCookie, "/api/admin/update-home-visit-waitlist-status", "id"],
    [adminCookie, "/api/admin/update-home-visit-area", "id"],
  ];
  for (const [cookie, path, key] of malformed) {
    for (const bad of ["not-a-uuid", "x".repeat(300)]) {
      const res = await post(cookie, path, { [key]: bad, action: "request", status: "contacted", city: "Chennai" });
      expect(res.status, `${path} with ${key}=${bad.slice(0, 12)}: ${res.text}`).toBe(400);
      expect(res.text).not.toMatch(/try again/i);
    }
  }
});

test("HV-002: a price change aimed at a condition never lands on the clinic-wide price", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const clinicWide = async () =>
    (
      await db
        .from("home_visit_packages")
        .select("id, price_paise")
        .is("category_id", null)
        .eq("visit_count", 1)
        .eq("active", true)
    ).data;
  const before = await clinicWide();
  for (const categoryId of [...WRONG_TYPES, "not-a-uuid"]) {
    const res = await post(adminCookie, "/api/admin/set-home-visit-price", { categoryId, pricePaise: 123_400, durationMinutes: 60 });
    expect(res.status, `categoryId=${JSON.stringify(categoryId)}: ${res.text}`).toBe(400);
  }
  expect(await clinicWide(), "the clinic-wide price is untouched").toEqual(before);
});

test("HV-003: a travel fee is rupees or nothing: true, '1e12' and Infinity are refused", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const [ok, ...refused] = AREA_PINCODES;
  for (const [i, fee] of ([true, "1e12", "Infinity", 1e15] as unknown[]).entries()) {
    const res = await post(adminCookie, "/api/admin/create-home-visit-areas", { city: "HV Edge City", pincodes: [refused[i]], travelFeeInr: fee });
    expect(res.status, `travelFeeInr=${JSON.stringify(fee)}: ${res.text}`).toBe(400);
  }
  const { count } = await db.from("home_visit_areas").select("id", { count: "exact", head: true }).in("pincode", refused);
  expect(count, "no refused area was created").toBe(0);

  const res = await post(adminCookie, "/api/admin/create-home-visit-areas", { city: "HV Edge City", pincodes: [ok], travelFeeInr: "75.5" });
  expect(res.status, res.text).toBe(200);
  const { data } = await db.from("home_visit_areas").select("travel_fee_paise").eq("pincode", ok).single();
  expect(data?.travel_fee_paise).toBe(7550);
});

test("HV-004: an area's on/off is a real true or false, and an unknown area is a 404", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const { data: area } = await db.from("home_visit_areas").select("id, active").eq("pincode", AREA_PINCODES[0]).single();
  await db.from("home_visit_areas").update({ active: false }).eq("id", area!.id);
  for (const active of ["false", "true", 1, {}]) {
    const res = await post(adminCookie, "/api/admin/update-home-visit-area", { id: area!.id, active });
    expect(res.status, `active=${JSON.stringify(active)}: ${res.text}`).toBe(400);
  }
  const { data: still } = await db.from("home_visit_areas").select("active").eq("id", area!.id).single();
  expect(still?.active, 'the text "false" did not switch the area on').toBe(false);

  const res = await post(adminCookie, "/api/admin/update-home-visit-area", { id: SOME_ID, notes: "nobody" });
  expect(res.status, res.text).toBe(404);
});

test("HV-005: a patient keeps at most five saved addresses, through the app or directly", async () => {
  const patient = await createFixtureAccount("hv address cap");
  fixtures.push(patient.id);
  const cookie = await cookieHeaderFor(patient.email);
  const address = { city: "Chennai", state: "TN", pincode: "600017" };
  for (let i = 1; i <= 5; i++) {
    const res = await post(cookie, "/api/patient/addresses/save", { label: `Place ${i}`, line1: `${i} HV Road`, ...address });
    expect(res.status, `address ${i}: ${res.text}`).toBe(200);
  }
  const sixth = await post(cookie, "/api/patient/addresses/save", { label: "Place 6", line1: "6 HV Road", ...address });
  expect(sixth.status, sixth.text).toBe(409);
  expect(JSON.parse(sixth.text).error).toBe("You can save up to 5 addresses. Remove one to add another.");

  // Straight to the table with the patient's own key: the trigger refuses it too.
  const rls = await rlsClientFor(patient.email);
  const { error } = await rls.from("patient_addresses").insert({ patient_id: patient.id, line1: "7 HV Road", ...address });
  expect(error?.message ?? "", "a direct sixth insert is refused").toMatch(/patient_addresses_limit/);
  const { count } = await db.from("patient_addresses").select("id", { count: "exact", head: true }).eq("patient_id", patient.id);
  expect(count).toBe(5);

  // Editing one of the five is still fine.
  const { data: first } = await db.from("patient_addresses").select("id").eq("patient_id", patient.id).limit(1).single();
  const edit = await post(cookie, "/api/patient/addresses/save", { id: first!.id, label: "Home", line1: "1 HV Road", ...address });
  expect(edit.status, edit.text).toBe(200);
});
