// Edge cases across the video session flow (Flow B): booking, paying,
// cancelling, moving and completing one online session. Each test pins a
// rule at the route, where a caller who skips the wizard would meet it:
//
//   VS-001  booking and payment routes answer a wrong-type field with 400, never 500
//   VS-002  a malformed session id is a 400, not "try again"
//   VS-003  a booking stores a real timezone, never whatever it was sent
//   VS-004  no-show takes a real true or false; the text "false" marks nothing
//   VS-005  cancelling a session already held or cancelled says why
//   VS-006  the admin's booking and cancel routes refuse wrong-type fields with 400
//   VS-007  a patient books and moves only inside the booking window, which the admin sets
//
// Uses the QA therapist and admin read-only and its own fixture patients
// (one per route group, so the checkout rate limit never answers first),
// removed after.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  openTherapistHour,
  profileIdFor,
} from "./helpers";

const db = adminClient();
const fixtures: string[] = [];
const cleanups: (() => Promise<void>)[] = [];
const WRONG_TYPES: unknown[] = [42, { a: 1 }, ["x"], true];
let slotIndex = 0;

async function patient(label: string) {
  const p = await createFixtureAccount(`vs ${label}`);
  fixtures.push(p.id);
  return { ...p, cookie: await cookieHeaderFor(p.email) };
}

/** A session for `patientId` at its own hour, far enough ahead for every rule. */
async function session(patientId: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      slot_time: new Date(Date.parse(clinicSlot(45, 0)) + slotIndex++ * 2 * 3_600_000).toISOString(),
      timezone: "Asia/Kolkata",
      concern: "VS fixture",
      duration_minutes: 60,
      status: "requested",
      payment_status: "unpaid",
      visit_mode: "online",
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  return data!.id as string;
}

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
  for (const undo of cleanups) await undo();
  for (const id of fixtures) await deleteFixtureAccount(id);
});

test("VS-001: booking and payment routes answer a wrong-type field with 400, never 500", async () => {
  const cases: { path: string; keys: string[]; base: (id: string) => Record<string, unknown> }[] = [
    {
      path: "/api/appointments/create",
      keys: ["slotTime", "categoryId", "timezone", "preferredTherapistId", "preferredLanguage"],
      base: () => ({ slotTime: clinicSlot(30, 16), timezone: "Asia/Kolkata", bookingFor: { who: "me" } }),
    },
    { path: "/api/appointments/quote", keys: ["appointmentId", "categoryId"], base: (id) => ({ appointmentId: id }) },
    { path: "/api/appointments/confirm-free", keys: ["appointmentId"], base: (id) => ({ appointmentId: id }) },
    { path: "/api/appointments/confirm-pay-later", keys: ["appointmentId"], base: (id) => ({ appointmentId: id }) },
    { path: "/api/appointments/resume", keys: ["appointmentId"], base: (id) => ({ appointmentId: id }) },
    {
      path: "/api/patient/promo-code/preview",
      keys: ["appointmentId", "categoryId", "code"],
      base: (id) => ({ appointmentId: id, code: "NOPE" }),
    },
    { path: "/api/appointments/cancel", keys: ["reason"], base: (id) => ({ appointmentId: id, reason: "x" }) },
  ];
  for (const c of cases) {
    for (const key of c.keys) {
      // A fresh patient per field keeps every request under the checkout limit.
      const p = await patient(`${c.path.split("/").pop()} ${key}`);
      for (const wrong of WRONG_TYPES) {
        const id = await session(p.id);
        const res = await post(p.cookie, c.path, { ...c.base(id), [key]: wrong });
        expect(res.status, `${c.path} with ${key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
      }
      // Nothing was cancelled by a request that could not be read.
      const { count } = await db
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", p.id)
        .eq("status", "cancelled");
      expect(count, `${c.path} ${key}: no session cancelled`).toBe(0);
    }
  }
});

test("VS-002: a malformed session id is a 400, not 'try again'", async () => {
  const p = await patient("malformed id");
  for (const path of ["/api/appointments/reschedule", "/api/appointments/resume", "/api/patient/session-ready"]) {
    for (const id of ["not-a-uuid", "x".repeat(300), "123"]) {
      const res = await post(p.cookie, path, { appointmentId: id, slotTime: clinicSlot(30, 17) });
      expect(res.status, `${path} with ${id.slice(0, 20)}: ${res.text}`).toBe(400);
      expect(res.text).not.toMatch(/try again/i);
    }
  }
});

test("VS-003: a booking stores a real timezone, never whatever it was sent", async () => {
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  for (const [i, [label, zone]] of ([
    ["made-up zone", "Mars/Olympus_Mons"],
    ["abbreviation", "IST"],
    ["very long text", `Asia/${"x".repeat(500)}`],
  ] as const).entries()) {
    const p = await patient(`zone ${label}`);
    // Inside the 15-day booking window (bookingHorizon.ts).
    const slot = clinicSlot(4 + i, 15);
    cleanups.push(await openTherapistHour(db, therapistId, slot));
    const res = await post(p.cookie, "/api/appointments/create", { slotTime: slot, timezone: zone, bookingFor: { who: "me" } });
    expect(res.status, `${label}: ${res.text}`).toBe(200);
    const { appointmentId } = JSON.parse(res.text) as { appointmentId: string };
    const { data } = await db.from("appointments").select("timezone").eq("id", appointmentId).single();
    expect(data?.timezone, label).toBe("Asia/Kolkata");
  }
});

test("VS-004: no-show takes a real true or false; the text 'false' marks nothing", async () => {
  const p = await patient("no-show");
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  // Held an hour ago, so only the flag stands between it and completion.
  const held = new Date(Date.now() - 3_600_000);
  held.setUTCMinutes(held.getUTCMinutes() >= 30 ? 30 : 0, 0, 0);
  for (const flag of ["false", "true", 1, 0, {}]) {
    const id = await session(p.id, {
      status: "confirmed",
      payment_status: "paid",
      therapist_id: therapistId,
      slot_time: new Date(held.getTime() - slotIndex++ * 7 * 86_400_000).toISOString(),
    });
    const res = await post(therapistCookie, "/api/appointments/complete-session", { appointmentId: id, noShow: flag });
    expect(res.status, `noShow=${JSON.stringify(flag)}: ${res.text}`).toBe(400);
    const { data } = await db.from("appointments").select("status, no_show").eq("id", id).single();
    expect(data, `noShow=${JSON.stringify(flag)} leaves the session as it was`).toMatchObject({ status: "confirmed", no_show: false });
  }
});

test("VS-005: cancelling a session already held or cancelled says why", async () => {
  const p = await patient("cancel state");
  const past = new Date(Date.parse(clinicSlot(-20, 11)));
  for (const status of ["completed", "cancelled"]) {
    const id = await session(p.id, { status, slot_time: new Date(past.getTime() - slotIndex++ * 86_400_000).toISOString() });
    const res = await post(p.cookie, "/api/appointments/cancel", { appointmentId: id });
    expect(res.status, `${status}: ${res.text}`).toBe(400);
    expect(JSON.parse(res.text).error).toBe("Only upcoming sessions can be cancelled.");
  }
});

test("VS-006: the admin's booking and cancel routes refuse wrong-type fields with 400", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const p = await patient("admin routes");
  for (const key of ["patientId", "slotTime", "categoryId", "therapistId", "timezone", "notes"]) {
    for (const wrong of WRONG_TYPES) {
      const res = await post(adminCookie, "/api/admin/create-booking", {
        patientId: p.id,
        slotTime: clinicSlot(40, 15),
        timezone: "Asia/Kolkata",
        [key]: wrong,
      });
      expect(res.status, `create-booking ${key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
    }
  }
  for (const wrong of WRONG_TYPES) {
    const id = await session(p.id);
    const res = await post(adminCookie, "/api/admin/cancel-appointment", { appointmentId: id, reason: wrong });
    expect(res.status, `cancel-appointment reason=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
    const { data } = await db.from("appointments").select("status").eq("id", id).single();
    expect(data?.status).toBe("requested");
  }
});

test("VS-007: a patient books and moves only inside the booking window, which the admin sets", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const { data: before } = await db.from("site_settings").select("booking_horizon_days").single();
  try {
    // The setting is a whole number of days from 1 to 365.
    for (const bad of [0, 366, 2.5, "15", null]) {
      const res = await post(adminCookie, "/api/admin/update-setting", { key: "booking_horizon_days", value: bad });
      expect(res.status, `booking_horizon_days=${JSON.stringify(bad)}: ${res.text}`).toBe(400);
    }
    const set = await post(adminCookie, "/api/admin/update-setting", { key: "booking_horizon_days", value: 10 });
    expect(set.status, set.text).toBe(200);

    const p = await patient("window");
    const inside = clinicSlot(9, 14);
    const outside = clinicSlot(12, 14);
    for (const slot of [inside, outside]) cleanups.push(await openTherapistHour(db, therapistId, slot));

    const far = await post(p.cookie, "/api/appointments/create", { slotTime: outside, timezone: "Asia/Kolkata", bookingFor: { who: "me" } });
    expect(far.status, far.text).toBe(409);
    expect(JSON.parse(far.text)).toMatchObject({ code: "beyond_booking_window", error: "You can book up to 10 days ahead. Please pick an earlier date." });

    const near = await post(p.cookie, "/api/appointments/create", { slotTime: inside, timezone: "Asia/Kolkata", bookingFor: { who: "me" } });
    expect(near.status, near.text).toBe(200);

    // A move is bound by the same window.
    const booked = await session(p.id, { status: "confirmed", payment_status: "paid", slot_time: clinicSlot(5, 11) });
    const move = await post(p.cookie, "/api/appointments/reschedule", { appointmentId: booked, slotTime: outside, timezone: "Asia/Kolkata" });
    expect(move.status, move.text).toBe(409);
    expect(JSON.parse(move.text).code).toBe("beyond_booking_window");
  } finally {
    await db.from("site_settings").update({ booking_horizon_days: before?.booking_horizon_days ?? 15 }).eq("id", true);
  }
});
