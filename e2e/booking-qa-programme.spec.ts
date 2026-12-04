// QA Booking Scenarios (docs/audit/BOOKING-QA.md) -- sections I to K: a
// programme's sessions, its therapist, and its expiry, driven at the routes.
//
//   BQP-001  bulk scheduling: a closed hour spends nothing, more than are left
//            or over the bulk limit refused in words, the same slot twice or
//            two requests at once claim a credit once                      (I3 I7 I8 I9)
//   BQP-002  the minimum gap and weekly cap bind every door: book-with-package,
//            a therapist's suggestion, and its acceptance                   (I4)
//   BQP-003  expiry: the notice only inside the reminder window, an expired,
//            exhausted or refunded programme refuses a booking, and nothing
//            moves a status by arithmetic                                   (K1 K3 K4)
//   BQP-004  reassigning a programme's therapist leaves completed sessions
//            with whoever ran them, and a refunded programme's session
//            cannot be completed                                            (J5 K5)
//
// Own patient, own condition and own programme, all removed after (an
// append-only credit-ledger row can keep the patient: the helper says so).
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
import { foundOrCreate, releaseAndCancel, retirePurchases, stableAccount } from "./bookingQaFixtures";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const db: SupabaseClient = adminClient();

let patient: { id: string; email: string };
let patientCookie = "";
let therapistCookie = "";
let adminCookie = "";
let therapistA = "";
let therapistB = "";
let categoryId = "";
let packageId = "";
let origSuggestions: boolean | null = null;
let templateKey: { therapist_id: string; day_of_week: number; hour: number } | null = null;
const closers: (() => Promise<void>)[] = [];
const purchaseIds: string[] = [];

async function call(method: "GET" | "POST", path: string, cookie: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

async function openHour(daysAhead: number, hour: number, therapistId = therapistA): Promise<string> {
  const slot = clinicSlot(daysAhead, hour);
  const ist = new Date(new Date(slot).getTime() + 5.5 * 3_600_000);
  const date = ist.toISOString().slice(0, 10);
  const { error } = await db
    .from("therapist_availability_override")
    .upsert({ therapist_id: therapistId, date, hour, available: true, note: "e2e" }, { onConflict: "therapist_id,date,hour" });
  expect(error?.message ?? null).toBeNull();
  closers.push(async () => {
    await db.from("therapist_availability_override").delete().eq("therapist_id", therapistId).eq("date", date).eq("hour", hour).eq("note", "e2e");
  });
  return slot;
}

async function purchase(over: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await db
    .from("patient_package_purchases")
    .insert({
      patient_id: patient.id,
      package_id: packageId,
      category_id: categoryId,
      session_count: 5,
      sessions_used: 0,
      amount_paid_paise: 500_000,
      payment_status: "paid",
      status: "active",
      paid_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 120 * 86_400_000).toISOString(),
      locked_therapist_id: therapistA,
      ...over,
    })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  purchaseIds.push(data!.id as string);
  return data!.id as string;
}

async function used(id: string) {
  const { data } = await db.from("patient_package_purchases").select("sessions_used, status").eq("id", id).single();
  return data as { sessions_used: number; status: string };
}

async function appointmentsOf(id: string) {
  const { data } = await db.from("appointments").select("id, slot_time, status, therapist_id").eq("package_purchase_id", id).neq("status", "cancelled");
  return data ?? [];
}

test.beforeAll(async () => {
  patient = await stableAccount(db, "patient", "programme");
  await releaseAndCancel(db, "patient_id", patient.id);
  await retirePurchases(db, patient.id);
  patientCookie = await cookieHeaderFor(patient.email);
  therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  therapistA = await profileIdFor(db, QA_EMAILS.therapistA);
  therapistB = await profileIdFor(db, QA_EMAILS.therapistB);

  categoryId = await foundOrCreate(
    db,
    "treatment_categories",
    { title: "QA Programme Condition" },
    { points: [], price_paise: 100_000, duration_minutes: 60 },
    { active: true }
  );
  packageId = await foundOrCreate(
    db,
    "treatment_category_packages",
    { category_id: categoryId, title: "QA programme" },
    { session_count: 5, price_paise: 500_000, validity_days: 120, recommendable: true, therapist_locked: true },
    { min_gap_hours: 48, max_sessions_per_week: 2, active: true }
  );

  origSuggestions = (await db.from("site_settings").select("therapist_suggestions_enabled").maybeSingle()).data?.therapist_suggestions_enabled ?? null;
  await db.from("site_settings").update({ therapist_suggestions_enabled: true }).not("id", "is", null);

  // A checked roster: without a single weekly-template row anywhere the
  // open-hours check is "not checked" and no hour is ever closed.
  const { count } = await db.from("therapist_availability_template").select("id", { count: "exact", head: true });
  if (!count) {
    const key = { therapist_id: therapistA, day_of_week: 3, hour: 9 };
    await db.from("therapist_availability_template").insert(key);
    templateKey = key;
  }
});

test.afterAll(async () => {
  if (origSuggestions !== null) await db.from("site_settings").update({ therapist_suggestions_enabled: origSuggestions }).not("id", "is", null);
  for (const close of closers) await close();
  if (templateKey) {
    await db.from("therapist_availability_template").delete().eq("therapist_id", templateKey.therapist_id).eq("day_of_week", templateKey.day_of_week).eq("hour", templateKey.hour);
  }
  // The booking routes write append-only credit-ledger rows, so the fixture
  // patient stays and the next run resets it; what it held is given back.
  if (patient) {
    await releaseAndCancel(db, "patient_id", patient.id);
    await retirePurchases(db, patient.id);
  }
  await db.from("treatment_category_packages").update({ active: false }).eq("id", packageId);
  await db.from("treatment_categories").update({ active: false }).eq("id", categoryId);
});

test("BQP-001: bulk scheduling re-checks on the server and claims a credit once", async () => {
  const id = await purchase();

  // I3 -- a closed hour is refused before a credit is claimed.
  const closed = await call("POST", "/api/appointments/book-package-sessions", patientCookie, {
    packagePurchaseId: id,
    slots: [{ slotDateTime: clinicSlot(20, 3) }],
  });
  expect(closed.status, closed.text).toBe(200);
  const closedResults = closed.json.results as { success: boolean; error?: string }[];
  expect(closedResults[0].success).toBe(false);
  expect(closedResults[0].error).toMatch(/no physiotherapist is free/i);
  expect((await used(id)).sessions_used, "a refused slot spends nothing").toBe(0);

  // I8 -- the same hour sent twice in one request claims one credit.
  const slot = await openHour(20, 11);
  const twice = await call("POST", "/api/appointments/book-package-sessions", patientCookie, {
    packagePurchaseId: id,
    slots: [{ slotDateTime: slot }, { slotDateTime: slot }],
  });
  expect(twice.status, twice.text).toBe(200);
  const wins = (twice.json.results as { success: boolean }[]).filter((r) => r.success);
  expect(wins).toHaveLength(1);
  expect((await used(id)).sessions_used).toBe(1);
  expect(await appointmentsOf(id)).toHaveLength(1);

  // I8 -- two tabs at once: one more session, not two.
  const next = await openHour(23, 11);
  const body = { packagePurchaseId: id, slots: [{ slotDateTime: next }] };
  const [a, b] = await Promise.all([
    call("POST", "/api/appointments/book-package-sessions", patientCookie, body),
    call("POST", "/api/appointments/book-package-sessions", patientCookie, body),
  ]);
  expect([a.status, b.status]).toEqual([200, 200]);
  const total = [a, b].flatMap((r) => (r.json.results as { success: boolean }[]) ?? []).filter((r) => r.success);
  expect(total, JSON.stringify([a.json, b.json])).toHaveLength(1);
  expect((await used(id)).sessions_used, "claimed once").toBe(2);

  // I9 -- the counter says claimed: both are still waiting, none completed.
  const rows = await appointmentsOf(id);
  expect(rows.every((r) => r.status === "requested")).toBe(true);
  expect((await used(id)).sessions_used).toBe(rows.length);

  // I7 -- more slots than sessions left: refused in words, nothing booked.
  const small = await purchase({ session_count: 2 });
  const over = await call("POST", "/api/appointments/book-package-sessions", patientCookie, {
    packagePurchaseId: small,
    slots: [clinicSlot(30, 11), clinicSlot(33, 11), clinicSlot(36, 11)].map((s) => ({ slotDateTime: s })),
  });
  expect(over.status).toBe(400);
  expect(String(over.json.error)).toMatch(/at most 2 session/i);
  expect(await appointmentsOf(small)).toHaveLength(0);

  // I7 -- over the bulk limit.
  const { data: s } = await db.from("site_settings").select("package_bulk_schedule_max").maybeSingle();
  const bulkMax = (s?.package_bulk_schedule_max as number) ?? 8;
  const big = await purchase({ session_count: bulkMax + 4 });
  const slots = Array.from({ length: bulkMax + 1 }, (_, i) => ({ slotDateTime: clinicSlot(40 + i * 9, 11) }));
  const limit = await call("POST", "/api/appointments/book-package-sessions", patientCookie, { packagePurchaseId: big, slots });
  expect(limit.status).toBe(400);
  expect(String(limit.json.error)).toMatch(/at most \d+ session/i);
  expect(await appointmentsOf(big)).toHaveLength(0);
});

test("BQP-002: the minimum gap and the weekly cap bind every door", async () => {
  const id = await purchase();
  const first = await openHour(14, 11);
  const one = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: id, slotDateTime: first });
  expect(one.status, one.text).toBe(200);

  // Inside the 48-hour gap -- refused at the single-session door...
  const tooClose = await openHour(15, 11);
  const gap = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: id, slotDateTime: tooClose });
  expect(gap.status, gap.text).toBeGreaterThanOrEqual(400);
  expect(gap.status).toBeLessThan(500);
  expect(String(gap.json.error)).toMatch(/too close|between sessions|gap|apart|hours|per week|a week/i);

  // ...at the therapist's suggestion door...
  const suggestion = await call("POST", "/api/therapist/suggest-session", therapistCookie, { purchaseId: id, slotTime: tooClose });
  expect(suggestion.status, suggestion.text).toBeGreaterThanOrEqual(400);
  expect(suggestion.status).toBeLessThan(500);
  expect(String(suggestion.json.error)).toMatch(/too close|between sessions|gap|apart|hours|per week|a week/i);

  // ...and at its acceptance: a suggestion that was fine when made is
  // checked again when answered, after another session has taken the gap.
  const suggested = await openHour(25, 11);
  const ok = await call("POST", "/api/therapist/suggest-session", therapistCookie, { purchaseId: id, slotTime: suggested });
  expect(ok.status, ok.text).toBe(200);
  const { data: pending } = await db.from("session_suggestions").select("id").eq("purchase_id", id).eq("status", "pending").maybeSingle();
  expect(pending?.id, "the suggestion is pending").toBeTruthy();
  // A session booked 24 hours after the suggested hour: far enough from the
  // first (day 14) to book, close enough to the suggestion to spoil it.
  const spoiler = await openHour(26, 11);
  const direct = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: id, slotDateTime: spoiler });
  expect(direct.status, direct.text).toBe(200);
  const before = (await appointmentsOf(id)).length;
  const accept = await call("POST", "/api/patient/respond-suggestion", patientCookie, { suggestionId: pending!.id, answer: "accept" });
  expect(accept.status, accept.text).toBeGreaterThanOrEqual(400);
  expect(accept.status).toBeLessThan(500);
  expect(String(accept.json.error)).toMatch(/too close|between sessions|gap|apart|hours|per week|a week/i);
  expect((await appointmentsOf(id)).length, "the refused acceptance books nothing").toBe(before);

  // The weekly cap, at the single-session door: Monday and Wednesday of one
  // clinic week are fine (48 hours apart); a Friday makes a third in it.
  const cap = await purchase({ session_count: 5 });
  let monday = 30;
  while (new Date(new Date(clinicSlot(monday, 11)).getTime() + 5.5 * 3_600_000).getUTCDay() !== 1) monday++;
  for (const d of [monday, monday + 2]) {
    const r = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: cap, slotDateTime: await openHour(d, 11) });
    expect(r.status, r.text).toBe(200);
  }
  const third = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: cap, slotDateTime: await openHour(monday + 4, 11) });
  expect(third.status, third.text).toBeGreaterThanOrEqual(400);
  expect(third.status).toBeLessThan(500);
  expect(String(third.json.error)).toMatch(/per week|week/i);
});

/** The detail route nests the programme under `purchase`. */
function notice(res: { json: Record<string, unknown> }): string | null {
  return ((res.json.purchase as { expiryNotice?: string | null } | undefined)?.expiryNotice ?? null) as string | null;
}

test("BQP-003: expiry is said only near the end, and a programme that is over refuses a booking", async () => {
  // K1/K3 -- inside the reminder window with sessions left: one sentence, as a date.
  const soon = await purchase({ session_count: 5, sessions_used: 2, expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString() });
  const near = await call("GET", `/api/packages/purchase-detail?id=${soon}`, patientCookie);
  expect(near.status, near.text).toBe(200);
  expect(String(notice(near))).toMatch(/3 sessions left/i);
  expect(String(notice(near))).toMatch(/book by/i);
  // K2 -- never a count of days.
  expect(JSON.stringify(near.json)).not.toMatch(/\bdays? left\b|valid \d+ days/i);

  // Outside the window: nothing said.
  const far = await purchase({ session_count: 5, sessions_used: 2, expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString() });
  const quiet = await call("GET", `/api/packages/purchase-detail?id=${far}`, patientCookie);
  expect(notice(quiet) ?? null).toBeNull();

  // Inside the window but nothing left to book: nothing said.
  const spent = await purchase({ session_count: 3, sessions_used: 3, expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString() });
  const none = await call("GET", `/api/packages/purchase-detail?id=${spent}`, patientCookie);
  expect(notice(none) ?? null).toBeNull();

  // K4 -- expired by date, exhausted, refunded: each refuses, in words, and
  // reading the programme moves no status.
  const slot = await openHour(12, 14);
  const exhausted = await purchase({ session_count: 3, sessions_used: 3 });
  const expired = await purchase({ expires_at: new Date(Date.now() - 86_400_000).toISOString() });
  const refunded = await purchase({ status: "refunded" });
  for (const [id, pattern] of [
    [expired, /expired/i],
    [exhausted, /no sessions remaining|nothing left|no sessions/i],
    [refunded, /no longer active/i],
  ] as [string, RegExp][]) {
    const res = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: id, slotDateTime: slot });
    expect(res.status, res.text).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(String(res.json.error), res.text).toMatch(pattern);
  }
  expect((await used(expired)).status, "arithmetic alone does not move a status").toBe("active");
  expect((await used(refunded)).status).toBe("refunded");
  expect(await appointmentsOf(refunded)).toHaveLength(0);
});

test("BQP-004: reassigning keeps completed sessions with whoever ran them; a refunded programme's session cannot be completed", async () => {
  const id = await purchase({ sessions_used: 2 });
  const past = new Date(Date.now() - 3 * 86_400_000);
  past.setUTCHours(5, 30, 0, 0);
  const { data: done, error } = await db
    .from("appointments")
    .insert({
      patient_id: patient.id,
      therapist_id: therapistA,
      package_purchase_id: id,
      slot_time: past.toISOString(),
      status: "completed",
      payment_status: "paid",
      amount_paid_paise: 100_000,
      duration_minutes: 60,
      category_id: categoryId,
      concern: "QA completed",
    })
    .select("id")
    .single();
  expect(error?.message ?? null).toBeNull();
  const futureSlot = await openHour(18, 11, therapistB);
  const future = await call("POST", "/api/appointments/book-with-package", patientCookie, { packagePurchaseId: id, slotDateTime: futureSlot });
  expect(future.status, future.text).toBe(200);

  // J5 -- the whole programme moves to therapist B.
  const reassign = await call("POST", "/api/admin/reassign-package-therapist", adminCookie, { purchaseId: id, therapistId: therapistB });
  expect(reassign.status, reassign.text).toBe(200);
  const { data: after } = await db.from("appointments").select("id, therapist_id, status").eq("package_purchase_id", id);
  expect(after!.find((a) => a.id === done!.id)?.therapist_id, "completed keeps the therapist who ran it").toBe(therapistA);
  const { data: p } = await db.from("patient_package_purchases").select("locked_therapist_id").eq("id", id).single();
  expect(p!.locked_therapist_id).toBe(therapistB);

  // K5 -- a refunded programme's session is not deliverable.
  const refundedId = await purchase({ status: "refunded", sessions_used: 1 });
  const { data: waiting } = await db
    .from("appointments")
    .insert({
      patient_id: patient.id,
      therapist_id: therapistA,
      package_purchase_id: refundedId,
      slot_time: past.toISOString().replace(/T\d\d/, "T06"),
      status: "confirmed",
      payment_status: "paid",
      amount_paid_paise: 100_000,
      duration_minutes: 60,
      category_id: categoryId,
      concern: "QA refunded",
    })
    .select("id")
    .single();
  const complete = await call("POST", "/api/appointments/complete-session", therapistCookie, { appointmentId: waiting!.id });
  expect(complete.status, complete.text).toBeGreaterThanOrEqual(400);
  expect(String(complete.json.error)).toMatch(/refunded/i);
  const { data: still } = await db.from("appointments").select("status").eq("id", waiting!.id).single();
  expect(still!.status).not.toBe("completed");
});
