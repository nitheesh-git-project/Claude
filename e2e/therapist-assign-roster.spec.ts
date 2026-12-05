// QA "Therapist Assign and Change", sections G (roster and availability
// changes that affect assignment) and K (security and cross-cutting).
// Driven through the real routes with throwaway therapists and a throwaway
// patient. Every title starts with the PDF's row id. Rows covered by an older
// spec (leave, roster, roster-read-write-day, session-suggestions, ...) are
// mapped in docs/audit/therapist-assign.md rather than repeated here.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, clinicSlot } from "./helpers";
import {
  MARKER,
  activityRows,
  appt,
  assign,
  cookieFor,
  db,
  makePatient,
  makeTherapist,
  post,
  removeAccounts,
  seedSession,
  type Fixture,
} from "./therapistAssignFixtures";

test.describe.configure({ mode: "serial" });

let patient: Fixture;
const accounts: string[] = [];
let day = 300 + Math.floor(Math.random() * 40);

test.beforeAll(async () => {
  patient = await makePatient("tap-roster-patient");
});
test.afterAll(async () => {
  test.setTimeout(180_000);
  await db.from("appointments").delete().eq("concern", MARKER);
  await removeAccounts([...accounts, patient?.id]);
});

async function therapist(label: string, opts: Parameters<typeof makeTherapist>[1] = {}) {
  const t = await makeTherapist(label, opts);
  accounts.push(t.id);
  return t;
}
const nextSlot = (hour = 10) => clinicSlot((day += 2), hour);
const dowOf = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).getUTCDay();
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

test.describe("G. Roster and availability changes", () => {
  test("G1 leave with a future session: the session stays as booked; a new assignment is refused", async () => {
    const t = await therapist("tap-g1");
    const slot = nextSlot();
    const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: slot });
    const res = await post("/api/admin/set-therapist-on-leave", { therapistId: t.id, onLeave: true });
    expect(res.status).toBe(200);
    expect(res.body.affectedCount).toBe(1);
    const row = await appt(id);
    expect(row.therapist_id).toBe(t.id); // not silently reassigned
    expect(row.status).toBe("confirmed");
    expect(row.affected_since).not.toBeNull();
    const other = await seedSession(patient.id, { slot_time: nextSlot(11) });
    const refused = await assign(other, t.id);
    expect(refused.status).toBe(409);
    expect((await appt(other)).therapist_id).toBeNull();
  });

  test("G2 a leave range that ended in the past is refused", async () => {
    const t = await therapist("tap-g2");
    const res = await post("/api/admin/set-therapist-on-leave", {
      therapistId: t.id,
      onLeave: true,
      from: "2020-01-01",
      to: "2020-01-05",
    });
    expect(res.status).toBe(400);
    expect((await db.from("profiles").select("on_leave").eq("id", t.id).single()).data?.on_leave).toBe(false);
  });

  test("G3 / G4 / G5 weekly hours removed over a booked session: names who is affected; stale save 409; double save is a no-op success; first save with no state row works", async () => {
    const t = await therapist("tap-g3");
    const slot = nextSlot(10);
    const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: slot });
    const week = (from: number, to: number) =>
      [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day_of_week: d, ranges: [{ startHour: from, endHour: to }] }));
    // G5: a fixture therapist has weekly rows but no schedule-state row -> a null expected version succeeds.
    const first = await post("/api/admin/save-therapist-availability", { therapistId: t.id, days: week(6, 9) });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    // G3: 10:00 is no longer a working hour -> the booked session is named as affected, and stays.
    expect(first.body.affectedCount).toBe(1);
    const list = first.body.affected as { appointmentId: string; explanation: string }[];
    expect(list[0].appointmentId).toBe(id);
    expect(String(first.body.affectedSummary)).toMatch(/stays? with this therapist as booked/);
    expect((await appt(id)).therapist_id).toBe(t.id);
    const v1 = first.body.version as number;
    // G4: a save made against an old version is a conflict ...
    const stale = await post("/api/admin/save-therapist-availability", {
      therapistId: t.id,
      days: week(6, 12),
      expectedVersion: v1 - 1,
    });
    expect(stale.status).toBe(409);
    // ... and the same save sent twice (a double click) is a no-op success, not a conflict.
    const ok = await post("/api/admin/save-therapist-availability", {
      therapistId: t.id,
      days: week(6, 12),
      expectedVersion: v1,
    });
    expect(ok.status).toBe(200);
    const again = await post("/api/admin/save-therapist-availability", {
      therapistId: t.id,
      days: week(6, 12),
      expectedVersion: v1,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    // The hours are back, so the session is no longer affected and its mark is cleared.
    expect(ok.body.affectedCount).toBe(0);
    expect((await appt(id)).affected_since).toBeNull();
  });

  test("G7 / G8 a therapist's own date exception: allowed; a past date refused; an admin can set any date, logged", async () => {
    const t = await therapist("tap-g7");
    const future = plusDays(20);
    const own = await post("/api/therapist/set-availability-exception", { date: future, mode: "unavailable" }, t.email);
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    const past = await post("/api/therapist/set-availability-exception", { date: plusDays(-3), mode: "unavailable" }, t.email);
    expect(past.status).toBe(400);
    const adminPast = await post("/api/admin/set-availability-exception", {
      therapistId: t.id,
      date: plusDays(-3),
      mode: "unavailable",
    });
    expect(adminPast.status, JSON.stringify(adminPast.body)).toBe(200);
    const log = await activityRows("therapist.set_schedule_exception", t.id);
    expect(log.length).toBeGreaterThanOrEqual(1);
  });

  test("G11 / G12 suspending a therapist with future sessions: new assignment refused, sessions kept and flagged; reactivating restores it", async () => {
    const t = await therapist("tap-g11");
    const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: nextSlot() });
    const off = await post("/api/admin/set-therapist-active", { therapistId: t.id, active: false });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.affectedCount).toBe(1);
    expect((await appt(id)).therapist_id).toBe(t.id);
    expect((await appt(id)).affected_since).not.toBeNull();
    const target = await seedSession(patient.id, { slot_time: nextSlot(12) });
    const refused = await assign(target, t.id);
    expect(refused.status).toBe(400); // a suspended therapist is a hard block, with a plain sentence
    expect(String(refused.body.error)).toMatch(/suspended/i);
    expect((await appt(target)).therapist_id).toBeNull();
    const on = await post("/api/admin/set-therapist-active", { therapistId: t.id, active: true });
    expect(on.status).toBe(200);
    expect(on.body.affectedCount).toBe(0);
    expect((await appt(id)).affected_since).toBeNull();
    expect((await assign(target, t.id)).status).toBe(200);
  });

  test("G14 specialisation: set from the clinic's list, logged; a free-text value is refused", async () => {
    const t = await therapist("tap-g14");
    const ok = await post("/api/admin/set-therapist-specialty", { therapistId: t.id, specialty: "sports" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await db.from("profiles").select("specialization").eq("id", t.id).single()).data?.specialization).toMatch(/sport/i);
    expect((await activityRows("therapist.set_specialty", t.id)).length).toBeGreaterThanOrEqual(1);
    const bad = await post("/api/admin/set-therapist-specialty", { therapistId: t.id, specialty: "not-a-specialty" });
    expect(bad.status).toBe(400);
  });
});

test.describe("K. Security and cross-cutting", () => {
  test("K1 / K2 only an admin with the Sessions scope can assign or change: anon, patient and therapist get 403 from every assign and affected route", async () => {
    const t = await therapist("tap-k2");
    const id = await seedSession(patient.id, { slot_time: nextSlot() });
    const calls: [string, unknown][] = [
      ["/api/admin/assign-appointment", { appointmentId: id, therapistId: t.id }],
      ["/api/admin/ask-patient-new-time", { appointmentId: id }],
      ["/api/admin/reassign-package-therapist", { purchaseId: id, therapistId: t.id }],
      ["/api/admin/reassign-home-visit-therapist", { purchaseId: id, therapistId: t.id }],
      ["/api/admin/save-therapist-availability", { therapistId: t.id, days: [] }],
      ["/api/admin/set-therapist-on-leave", { therapistId: t.id, onLeave: true }],
      ["/api/admin/set-therapist-active", { therapistId: t.id, active: false }],
    ];
    for (const as of [null, patient.email, t.email, QA_EMAILS.hospital] as (string | null)[]) {
      for (const [path, body] of calls) {
        const res = await post(path, body, as);
        expect(res.status, `${as ?? "anon"} -> ${path}`).toBe(403);
      }
    }
    // The affected list is a read; same wall.
    for (const as of [null, patient.email, t.email]) {
      const res = await fetch(`${BASE}/api/admin/sessions-affected?therapistId=${t.id}`, {
        headers: as ? { Cookie: await cookieFor(as) } : {},
      });
      expect(res.status, `${as ?? "anon"} GET sessions-affected`).toBe(403);
    }
    expect((await appt(id)).therapist_id).toBeNull();
  });

  test("K3 a malformed body is a 400, never a 500, on the new and changed routes", async () => {
    for (const path of [
      "/api/admin/assign-appointment",
      "/api/admin/ask-patient-new-time",
      "/api/admin/set-therapist-on-leave",
    ]) {
      const bad = await post(path, "{not json", QA_EMAILS.admin, true);
      expect(bad.status, path).toBe(400);
      const wrongId = await post(path, { appointmentId: "nope", therapistId: "nope", onLeave: true }, QA_EMAILS.admin);
      expect(wrongId.status, `${path} bad id`).toBeLessThan(500);
      expect(wrongId.status, `${path} bad id`).toBeGreaterThanOrEqual(400);
    }
  });
});
