// Edge cases across "Getting in" -- sign-up, approval, therapist hours and
// leave, hospital partners, and who reaches which dashboard. Each test pins
// a rule at the route or the database, where a caller who skips the forms
// would meet it:
//
//   GI-001  a self-signup cannot claim admin, hospital or approval
//   GI-002  a direct-API signup's name and phone are bounded (handle_new_user)
//   GI-003  every role lands on its own dashboard; the back office is never named
//   GI-004  unapproved and suspended accounts are stopped at pages and routes
//   GI-005  approval and decline: malformed, wrong role, twice, and the race
//   GI-006  weekly hours and leave refuse nonsense, including leave already over
//   GI-007  a hospital reads only its own rows; onboarding refuses bad input
//   GI-008  admin account routes answer a malformed id with 400, never 500
//
// Uses the QA accounts read-only and its own fixture accounts, removed after.
import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  BASE,
  QA_EMAILS,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  TERMS_METADATA,
  TEST_PASSWORD,
  adminClient,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  profileIdFor,
  rlsClientFor,
} from "./helpers";

const db = adminClient();
const signedUp: string[] = [];

async function post(path: string, email: string | null, body: unknown, raw = false) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (email) headers.Cookie = await cookieHeaderFor(email);
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    body: raw ? (body as string) : JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
}

async function open(path: string, email: string | null) {
  const headers: Record<string, string> = {};
  if (email) headers.Cookie = await cookieHeaderFor(email);
  const res = await fetch(`${BASE}${path}`, { headers, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") };
}

/** Signs up straight through the auth API with the public key, as a caller
 *  who never opened the form would. */
async function selfSignup(meta: Record<string, unknown>) {
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = `e2e.gi.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
  const { data, error } = await anon.auth.signUp({ email, password: TEST_PASSWORD, options: { data: meta } });
  expect(error, `signing up ${email}`).toBeNull();
  signedUp.push(data.user!.id);
  return data.user!.id;
}

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.afterAll(async () => {
  for (const id of signedUp) await db.auth.admin.deleteUser(id);
});

test("GI-001: a self-signup cannot claim admin, hospital or approval", async () => {
  for (const [claimed, expected] of [
    ["admin", "patient"],
    ["hospital", "patient"],
    ["therapist", "therapist"],
  ] as const) {
    const id = await selfSignup({ ...TERMS_METADATA, role: claimed, full_name: `GI ${claimed}`, approved: true });
    const { data } = await db.from("profiles").select("role, approved").eq("id", id).single();
    expect(data, claimed).toEqual({ role: expected, approved: false });
  }
});

test("GI-002: a direct-API signup's name and phone are bounded and trimmed", async () => {
  const id = await selfSignup({ ...TERMS_METADATA, full_name: `  ${"N".repeat(5000)}`, phone: "9".repeat(500), credentials: "x".repeat(50) });
  const { data } = await db.from("profiles").select("full_name, phone, credentials").eq("id", id).single();
  expect(data!.full_name).toBe("N".repeat(100));
  expect(data!.phone).toHaveLength(30);
  // Credentials belong to therapists; a patient signup carrying them is ignored.
  expect(data!.credentials).toBeNull();
});

test("GI-003: every role lands on its own dashboard, and the back office is never named", async () => {
  for (const [email, path, expected] of [
    [QA_EMAILS.patientA, "/admin/dashboard", "/get-started"],
    [QA_EMAILS.therapistA, "/admin/dashboard", "/get-started"],
    [QA_EMAILS.hospital, "/admin/dashboard", "/get-started"],
    [QA_EMAILS.patientA, "/therapist/dashboard", "/get-started"],
    [QA_EMAILS.therapistA, "/patient/dashboard", "/get-started"],
    [QA_EMAILS.hospital, "/patient/dashboard", "/get-started"],
    [QA_EMAILS.patientA, "/hospital/dashboard", "/hospital/login"],
    [null, "/admin/dashboard", "/admin/login"],
    [null, "/patient/dashboard", "/patient/login"],
    [null, "/therapist/dashboard", "/therapist/login"],
    [null, "/hospital/dashboard", "/hospital/login"],
  ] as const) {
    const r = await open(path, email);
    expect(r.status, `${email ?? "anonymous"} ${path}`).toBe(307);
    expect(new URL(r.location!, BASE).pathname, `${email ?? "anonymous"} ${path}`).toBe(expected);
  }
  for (const email of [QA_EMAILS.patientA, QA_EMAILS.therapistA, QA_EMAILS.hospital, QA_EMAILS.admin]) {
    const own = await open("/dashboard", email);
    expect(own.status, `${email} /dashboard`).toBeLessThan(400);
  }
});

test("GI-004: unapproved and suspended accounts are stopped at pages and routes", async () => {
  const pending = await createFixtureAccount("GI Pending", { approved: false });
  const suspended = await createFixtureAccount("GI Suspended", { active: false });
  try {
    expect((await open("/patient/dashboard", pending.email)).location).toContain("/pending-approval");
    expect((await open("/patient/dashboard", suspended.email)).location).toContain("/account-suspended");
    const anyId = "00000000-0000-4000-8000-000000000000";
    for (const acct of [pending, suspended]) {
      const declare = await post("/api/patient/declare-payment", acct.email, { amountPaise: 1000, method: "upi" });
      const move = await post("/api/appointments/reschedule", acct.email, { appointmentId: anyId, slotTime: new Date(Date.now() + 9e8).toISOString() });
      const ask = await post("/api/appointments/home-visit-time-request", acct.email, { appointmentId: anyId, action: "withdraw" });
      for (const [name, r] of [["declare", declare], ["reschedule", move], ["time request", ask]] as const) {
        expect([403, 409], `${acct.name} ${name}: ${r.text}`).toContain(r.status);
      }
    }
  } finally {
    await deleteFixtureAccount(pending.id);
    await deleteFixtureAccount(suspended.id);
  }
});

test("GI-005: approval and decline refuse malformed and wrong targets, and a race lands once", async () => {
  const admin = QA_EMAILS.admin;
  expect((await post("/api/admin/approve-account", admin, "{not json", true)).status).toBe(400);
  expect((await post("/api/admin/approve-account", admin, {})).status).toBe(400);
  expect((await post("/api/admin/approve-account", admin, { userId: "not-a-uuid" })).status).toBe(400);
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  expect((await post("/api/admin/approve-account", admin, { userId: hospitalId })).status).toBe(404);
  const { data: hospital } = await db.from("profiles").select("role").eq("id", hospitalId).single();
  expect(hospital!.role).toBe("hospital");

  const race = await createFixtureAccount("GI Race", { approved: false });
  try {
    const [approve, decline] = await Promise.all([
      post("/api/admin/approve-account", admin, { userId: race.id }),
      post("/api/admin/decline-account", admin, { userId: race.id, reasonCode: "other", note: "Edge case race decline" }),
    ]);
    const landed = [approve.status, decline.status].filter((s) => s === 200).length;
    expect(landed, `approve ${approve.status} ${approve.text} / decline ${decline.status} ${decline.text}`).toBe(1);
    const again = await post("/api/admin/approve-account", admin, { userId: race.id });
    if (approve.status === 200) expect(again.text).toContain("unchanged");
  } finally {
    await deleteFixtureAccount(race.id);
  }

  const pending = await createFixtureAccount("GI Decline", { approved: false });
  try {
    for (const body of [{}, { reasonCode: "made_up" }, { reasonCode: "other", note: "no" }]) {
      const r = await post("/api/admin/decline-account", admin, { userId: pending.id, ...body });
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
  } finally {
    await deleteFixtureAccount(pending.id);
  }
});

test("GI-006: weekly hours and leave refuse nonsense, including a leave already over", async () => {
  const therapist = QA_EMAILS.therapistC;
  for (const days of [
    [{ day_of_week: 1, ranges: [{ startHour: 15, endHour: 10 }] }],
    [{ day_of_week: 1, ranges: [{ startHour: 9, endHour: 13 }, { startHour: 12, endHour: 15 }] }],
    [{ day_of_week: 1, ranges: [{ startHour: 9, endHour: 25 }] }],
    [{ day_of_week: 9, ranges: [{ startHour: 9, endHour: 12 }] }],
    [{ day_of_week: 2, ranges: [] }, { day_of_week: 2, ranges: [] }],
    [{ day_of_week: 1, ranges: [{ startHour: 9.5, endHour: 12 }] }],
    "monday",
    Array.from({ length: 5000 }, () => ({ day_of_week: 1, ranges: [] })),
  ]) {
    const r = await post("/api/therapist/save-availability", therapist, { days });
    expect(r.status, `${JSON.stringify(days).slice(0, 80)}: ${r.text}`).toBe(400);
  }
  expect((await post("/api/therapist/save-availability", QA_EMAILS.patientA, { days: [] })).status).toBe(403);
  expect((await post("/api/therapist/set-on-leave", QA_EMAILS.hospital, { onLeave: false })).status).toBe(403);

  for (const [body, error] of [
    [{ onLeave: true, from: "2027-01-10", to: "2027-01-05" }, "Leave can't end before it starts."],
    [{ onLeave: true, from: "2027-02-30" }, "Invalid leave date."],
    [{ onLeave: true, from: "2020-01-01", to: "2020-01-02" }, "That leave has already ended."],
    [{ onLeave: "true" }, "Missing onLeave"],
  ] as const) {
    const r = await post("/api/therapist/set-on-leave", therapist, body);
    expect(r.status, JSON.stringify(body)).toBe(400);
    expect(r.text).toContain(error);
  }
  const { data: still } = await db
    .from("profiles")
    .select("on_leave_to")
    .eq("id", await profileIdFor(db, therapist))
    .single();
  expect(still!.on_leave_to ?? "").not.toBe("2020-01-02");
});

test("GI-007: a hospital reads only its own rows, and onboarding refuses bad input", async () => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const hospital = await rlsClientFor(QA_EMAILS.hospital);
  const { data: referrals } = await hospital.from("patient_referrals").select("hospital_id");
  expect((referrals ?? []).filter((r) => r.hospital_id !== hospitalId)).toEqual([]);
  expect((await hospital.from("appointments").select("id").limit(1)).data ?? []).toEqual([]);
  expect((await hospital.from("payments").select("id").limit(1)).data ?? []).toEqual([]);
  expect((await hospital.from("profiles").select("id").neq("id", hospitalId).limit(1)).data ?? []).toEqual([]);

  const stamp = Date.now();
  const base = { organizationName: "GI Probe Org", fullName: "GI Probe Person", revenueSharePercent: 10 };
  for (const [name, body] of Object.entries({
    emptyShare: { ...base, email: `e2e.gi.h${stamp}a@example.test`, revenueSharePercent: "" },
    booleanShare: { ...base, email: `e2e.gi.h${stamp}b@example.test`, revenueSharePercent: true },
    badEmail: { ...base, email: "not-an-email" },
    objectName: { ...base, email: `e2e.gi.h${stamp}c@example.test`, organizationName: { a: 1 } },
  })) {
    const r = await post("/api/admin/onboard-hospital", QA_EMAILS.admin, body);
    expect(r.status, `${name}: ${r.text}`).toBe(400);
  }
  const { data: created } = await db.from("profiles").select("id").like("email", `e2e.gi.h${stamp}%`);
  expect(created ?? []).toEqual([]);
});

test("GI-008: admin account routes answer a malformed id with 400, never 500", async () => {
  const bad = "not-a-uuid";
  for (const [path, body] of [
    ["/api/admin/approve-account", { userId: bad }],
    ["/api/admin/decline-account", { userId: bad, reasonCode: "other", note: "Malformed id check" }],
    ["/api/admin/set-patient-active", { patientId: bad, active: false }],
    ["/api/admin/set-therapist-active", { therapistId: bad, active: false }],
    ["/api/admin/set-hospital-active", { hospitalId: bad, active: false }],
    ["/api/admin/set-admin-active", { userId: bad, active: false }],
    ["/api/admin/reset-hospital-password", { hospitalId: bad }],
    ["/api/admin/update-hospital-revenue-share", { hospitalId: bad, revenueSharePercent: 10 }],
    ["/api/admin/approve-profile-change", { requestId: bad }],
    ["/api/admin/decline-profile-change", { requestId: bad, notes: "Malformed id check" }],
    ["/api/admin/set-therapist-on-leave", { therapistId: bad, onLeave: false }],
  ] as const) {
    const r = await post(path, QA_EMAILS.admin, body);
    expect(r.status, `${path}: ${r.text}`).toBeGreaterThanOrEqual(400);
    expect(r.status, `${path}: ${r.text}`).toBeLessThan(500);
    expect(r.text, path).not.toContain("invalid input syntax");
  }
});
