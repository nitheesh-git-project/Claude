// QA "Therapist Assign and Change", section L (Part 2, proposed improvements,
// now built). L1 (a log failure fails the change closed) is D3 in
// therapist-assign-single.spec.ts; L2 (the health check) is unit-tested
// (systemHealth.test.ts, therapistChangeAudit.test.ts); L5's "automatic" half
// is F13 in therapist-assign-auto.spec.ts; L8/L9 are D5. This file drives the
// rest through the real routes and the real maintenance sweep.
//
// The sweep needs CRON_SECRET, as admin-maintenance-sweep.spec.ts does; the
// cases that need it skip with the reason where it is unset. Writes email_log
// rows (fixture addresses are skipped by the mailer, but every attempt is
// recorded) and moves the digest's once-a-day marker, which is put back.
import { test, expect } from "@playwright/test";
import { BASE, clinicSlot } from "./helpers";
import {
  MARKER,
  activityRows,
  appt,
  assign,
  db,
  logRows,
  makePatient,
  makeTherapist,
  post,
  removeAccounts,
  seedSession,
  setSetting,
  cookieFor,
  type Fixture,
} from "./therapistAssignFixtures";

test.describe.configure({ mode: "serial" });

const SECRET = process.env.CRON_SECRET ?? "";
let patient: Fixture;
let other: Fixture;
const accounts: string[] = [];
const startedAt = new Date().toISOString();
let day = 6;

test.beforeAll(async () => {
  patient = await makePatient("tap-l-patient");
  other = await makePatient("tap-l-other-patient");
});
test.afterAll(async () => {
  test.setTimeout(180_000);
  await db.from("appointments").delete().eq("concern", MARKER);
  await removeAccounts([...accounts, patient?.id, other?.id]);
});

async function therapist(label: string, opts: Parameters<typeof makeTherapist>[1] = {}) {
  const t = await makeTherapist(label, opts);
  accounts.push(t.id);
  return t;
}
const slot = (hour = 10) => clinicSlot((day += 1), hour);
const todayKey = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function sweep(): Promise<Record<string, string>> {
  const res = await fetch(`${BASE}/api/cron/maintenance`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  const body = (await res.json().catch(() => ({}))) as { steps?: Record<string, string> };
  return body.steps ?? {};
}
async function emailCount(like: string): Promise<number> {
  const { data } = await db.from("email_log").select("id").ilike("subject", like).gte("created_at", startedAt);
  return (data ?? []).length;
}

/** A confirmed session on a therapist who has since gone on leave. */
async function affectedSession(label: string, extra: Record<string, unknown> = {}) {
  const t = await therapist(label);
  const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: slot(), ...extra });
  const res = await post("/api/admin/set-therapist-on-leave", { therapistId: t.id, onLeave: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { t, id };
}

test.describe("L. Part 2 - built", () => {
  test("L3 the affected list names each session the therapist can no longer take, and only those", async () => {
    const { t, id } = await affectedSession("tap-l3");
    const fine = await therapist("tap-l3-fine");
    await seedSession(patient.id, { therapist_id: fine.id, status: "confirmed", slot_time: slot(11) });
    const cookie = await cookieFor("qa.admin@example.test");
    const read = async (tid: string) => {
      const r = await fetch(`${BASE}/api/admin/sessions-affected?therapistId=${tid}`, { headers: { Cookie: cookie } });
      return { status: r.status, body: (await r.json()) as { affected: { appointmentId: string; reasons: string[] }[] } };
    };
    const list = await read(t.id);
    expect(list.status).toBe(200);
    expect(list.body.affected.map((a) => a.appointmentId)).toEqual([id]);
    expect(list.body.affected[0].reasons).toContain("on_leave");
    expect((await read(fine.id)).body.affected).toEqual([]);
    expect((await fetch(`${BASE}/api/admin/sessions-affected?therapistId=nope`, { headers: { Cookie: cookie } })).status).toBe(400);
    // Coming back clears it.
    await post("/api/admin/set-therapist-on-leave", { therapistId: t.id, onLeave: false });
    expect((await read(t.id)).body.affected).toEqual([]);
    expect((await appt(id)).affected_since).toBeNull();
  });

  test("L3 ask the patient to pick a new time: refused for an unaffected session; stamps once; logged", async () => {
    const fine = await therapist("tap-l3b-fine");
    const ok = await seedSession(patient.id, { therapist_id: fine.id, status: "confirmed", slot_time: slot() });
    const refused = await post("/api/admin/ask-patient-new-time", { appointmentId: ok });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("not_affected");
    expect((await appt(ok)).new_time_requested_at).toBeNull();

    const { id } = await affectedSession("tap-l3b");
    const first = await post("/api/admin/ask-patient-new-time", { appointmentId: id });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.alreadyAsked).toBe(false);
    const stamp = (await appt(id)).new_time_requested_at;
    expect(stamp).not.toBeNull();
    const again = await post("/api/admin/ask-patient-new-time", { appointmentId: id });
    expect(again.status).toBe(200);
    expect(again.body.alreadyAsked).toBe(true);
    expect((await appt(id)).new_time_requested_at).toBe(stamp); // the stamp does not move
    expect((await activityRows("session.ask_new_time", id)).length).toBe(1);
  });

  test("L3 once asked, the patient moves it past the one-move limit; it is not counted as theirs and the affected marks clear", async () => {
    const { id } = await affectedSession("tap-l3c", { patient_reschedule_count: 1 });
    const newSlot = clinicSlot(9, 12);
    const blocked = await post("/api/appointments/reschedule", { appointmentId: id, slotTime: newSlot }, patient.email);
    expect(blocked.status, JSON.stringify(blocked.body)).toBe(409);
    expect(blocked.body.code).toBe("reschedule_not_allowed");

    expect((await post("/api/admin/ask-patient-new-time", { appointmentId: id })).status).toBe(200);
    const moved = await post("/api/appointments/reschedule", { appointmentId: id, slotTime: newSlot }, patient.email);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const row = await appt(id);
    expect(row.status).toBe("requested");
    expect(row.therapist_id).toBeNull();
    expect(new Date(row.slot_time as string).toISOString()).toBe(newSlot);
    expect(row.patient_reschedule_count).toBe(1); // the clinic's miss, not the patient's move
    expect(row.new_time_requested_at).toBeNull();
    expect(row.affected_since).toBeNull();
    expect(row.affected_notified_at).toBeNull();
  });

  test("L4 an affected session left past the window asks the patient once; a fresh one, and one already asked, do not", async () => {
    test.skip(!SECRET, "CRON_SECRET is not set on this server; the sweep route answers 503");
    test.setTimeout(240_000);
    const restore = await setSetting({ affected_session_notice_hours: 24 });
    try {
      const before = await emailCount("Please pick a new time%");
      const old = await affectedSession("tap-l4-old");
      const fresh = await affectedSession("tap-l4-fresh");
      const asked = await affectedSession("tap-l4-asked");
      const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
      await db.from("appointments").update({ affected_since: hoursAgo(30) }).eq("id", old.id);
      await db.from("appointments").update({ affected_since: hoursAgo(1) }).eq("id", fresh.id);
      await db.from("appointments").update({ affected_since: hoursAgo(30) }).eq("id", asked.id);
      expect((await post("/api/admin/ask-patient-new-time", { appointmentId: asked.id })).status).toBe(200);

      const steps = await sweep();
      expect(steps.affectedSessionNotices, JSON.stringify(steps)).toBe("ok");
      const oldRow = await appt(old.id);
      expect(oldRow.affected_notified_at).not.toBeNull();
      expect((await appt(fresh.id)).affected_notified_at).toBeNull();
      expect((await appt(asked.id)).affected_notified_at).toBeNull();
      const afterFirst = await emailCount("Please pick a new time%");
      expect(afterFirst - before).toBe(2); // the clinic's own ask for `asked`, the sweep's for `old`

      // A second sweep tells nobody again.
      await sweep();
      expect(await emailCount("Please pick a new time%")).toBe(afterFirst);
      expect((await appt(old.id)).affected_notified_at).toBe(oldRow.affected_notified_at);
    } finally {
      await restore();
    }
  });

  test("L4 a session that became fine again before the window is cleared, not emailed", async () => {
    test.skip(!SECRET, "CRON_SECRET is not set on this server; the sweep route answers 503");
    test.setTimeout(240_000);
    const { t, id } = await affectedSession("tap-l4-back");
    await db.from("appointments").update({ affected_since: new Date(Date.now() - 30 * 3_600_000).toISOString() }).eq("id", id);
    // The therapist comes back by a route that does not re-judge (a direct write).
    await db.from("profiles").update({ on_leave: false }).eq("id", t.id);
    const before = await emailCount("Please pick a new time%");
    const steps = await sweep();
    expect(steps.affectedSessionNotices).toBe("ok");
    const row = await appt(id);
    expect(row.affected_since).toBeNull();
    expect(row.affected_notified_at).toBeNull();
    expect(await emailCount("Please pick a new time%")).toBe(before);
  });

  test("L5 an admin's assignment is marked as the admin's, in the log and on the session", async () => {
    const t = await therapist("tap-l5");
    const id = await seedSession(patient.id, { slot_time: slot() });
    expect((await assign(id, t.id)).status).toBe(200);
    expect((await logRows(id))[0].source).toBe("admin");
    expect((await appt(id)).last_assignment_source).toBe("admin");
  });

  test("L6 the digest lists yesterday's automatic assignments once a day, and not twice", async () => {
    test.skip(!SECRET, "CRON_SECRET is not set on this server; the sweep route answers 503");
    test.setTimeout(240_000);
    const t = await therapist("tap-l6");
    const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: slot() });
    const yesterdayNoon = new Date(`${new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10)}T12:00:00+05:30`).toISOString();
    const { error } = await db.from("appointment_reassignment_log").insert({
      appointment_id: id,
      changed_by: null,
      old_therapist_id: null,
      new_therapist_id: t.id,
      old_slot_time: null,
      new_slot_time: null,
      source: "auto",
      changed_at: yesterdayNoon,
    });
    expect(error?.message).toBeUndefined();
    const restore = await setSetting({ auto_assign_digest_last_sent_on: null, contact_email: "clinic.digest@example.test" });
    try {
      const before = await emailCount("%assigned automatically on%");
      const steps = await sweep();
      expect(steps.autoAssignDigest, JSON.stringify(steps)).toBe("ok");
      const { data } = await db.from("site_settings").select("auto_assign_digest_last_sent_on").maybeSingle();
      expect(data?.auto_assign_digest_last_sent_on).toBe(todayKey());
      const afterFirst = await emailCount("%assigned automatically on%");
      expect(afterFirst).toBeGreaterThan(before);
      await sweep();
      expect(await emailCount("%assigned automatically on%")).toBe(afterFirst); // once a clinic day
    } finally {
      await restore();
    }
  });

  test("L7 a patient asks for a different physiotherapist: stamped once, nothing changes; not theirs, unassigned and past sessions are refused", async () => {
    const t = await therapist("tap-l7");
    const id = await seedSession(patient.id, { therapist_id: t.id, status: "confirmed", slot_time: slot() });
    const ok = await post("/api/patient/request-different-therapist", { appointmentId: id }, patient.email);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.alreadyRequested).toBe(false);
    const row = await appt(id);
    expect(row.therapist_change_requested_at).not.toBeNull();
    expect(row.therapist_id).toBe(t.id); // nothing changed by itself
    expect(row.status).toBe("confirmed");
    const again = await post("/api/patient/request-different-therapist", { appointmentId: id }, patient.email);
    expect(again.status).toBe(200);
    expect(again.body.alreadyRequested).toBe(true);
    expect((await appt(id)).therapist_change_requested_at).toBe(row.therapist_change_requested_at);

    expect((await post("/api/patient/request-different-therapist", { appointmentId: id }, other.email)).status).toBe(404);
    const nobody = await seedSession(patient.id, { slot_time: slot() });
    expect((await post("/api/patient/request-different-therapist", { appointmentId: nobody }, patient.email)).status).toBe(409);
    const past = await seedSession(patient.id, {
      therapist_id: t.id,
      status: "completed",
      slot_time: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    });
    expect((await post("/api/patient/request-different-therapist", { appointmentId: past }, patient.email)).status).toBe(409);
    expect((await post("/api/patient/request-different-therapist", { appointmentId: id }, null)).status).toBe(403);
    expect((await post("/api/patient/request-different-therapist", { appointmentId: "nope" }, patient.email)).status).toBe(400);
  });
});
