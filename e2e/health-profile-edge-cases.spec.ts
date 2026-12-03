// Edge cases across the health profile flow (Flow D): exams, measurements,
// assessment runs, reports and session notes. Each test pins a rule at the
// route, where a caller who skips the screens would meet it:
//
//   HP-001  clinical routes answer a malformed id or a wrong-type field with 400, not 500/503
//   HP-002  a session note's answers and free text are bounded, and an oversized note saves nothing
//
// Uses the QA therapist and admin read-only and its own fixture patient,
// removed after. HP-002 never lets a note save, because session notes and
// their revisions are append-only and would pin the fixture in place.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  insertPastFixtureAppointment,
  profileIdFor,
} from "./helpers";
import { SESSION_NOTE_FIELD_MAX_CHARS, SESSION_NOTE_FREE_TEXT_MAX_CHARS } from "../src/lib/sessionNotes";

const db = adminClient();
const fixtures: string[] = [];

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
test.setTimeout(120_000);

test.afterAll(async () => {
  for (const id of fixtures) await deleteFixtureAccount(id);
});

test("HP-001: clinical routes answer a malformed id or a wrong-type field with 400, not 500/503", async () => {
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const patient = await createFixtureAccount("hp ids");
  fixtures.push(patient.id);
  const patientCookie = await cookieHeaderFor(patient.email);

  const malformed: [string, string, string, Record<string, unknown>][] = [
    [patientCookie, "/api/patient/medical-documents/delete", "documentId", {}],
    [therapistCookie, "/api/therapist/assessment-runs/start", "patientId", { protocolKey: "tug" }],
    [therapistCookie, "/api/therapist/measurements/submit", "patientId", { measurement: {} }],
    [therapistCookie, "/api/therapist/peds-assessments/submit", "patientId", { findings: {} }],
  ];
  for (const [cookie, path, key, rest] of malformed) {
    for (const bad of ["not-a-uuid", "x".repeat(300)]) {
      const res = await post(cookie, path, { ...rest, [key]: bad });
      expect(res.status, `${path} with ${key}=${bad.slice(0, 12)}: ${res.text}`).toBe(400);
      expect(res.text).not.toMatch(/try again/i);
    }
  }
  for (const questionText of [42, { a: 1 }, ["x"], true]) {
    const res = await post(adminCookie, "/api/admin/pain-map-questions/update", { region: "lower_back", questionKey: "onset", questionText });
    expect(res.status, `questionText=${JSON.stringify(questionText)}: ${res.text}`).toBe(400);
  }
});

test("HP-002: a session note's answers and free text are bounded, and an oversized note saves nothing", async () => {
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const patient = await createFixtureAccount("hp note");
  fixtures.push(patient.id);
  const appointmentId = await insertPastFixtureAppointment(db, {
    patient_id: patient.id,
    therapist_id: therapistId,
    status: "completed",
    completed_at: new Date().toISOString(),
    payment_status: "paid",
    visit_mode: "online",
    concern: "HP note bounds",
    duration_minutes: 60,
  });
  const ok = { treated: "Lower back mobility", response: "Tolerated well", next_plan: "Progress loading" };

  const longAnswer = await post(therapistCookie, "/api/therapist/session-notes/submit", {
    appointmentId,
    data: { ...ok, treated: "t".repeat(SESSION_NOTE_FIELD_MAX_CHARS + 1) },
  });
  expect(longAnswer.status, longAnswer.text).toBe(400);

  const longFreeText = await post(therapistCookie, "/api/therapist/session-notes/submit", {
    appointmentId,
    data: ok,
    freeText: "f".repeat(SESSION_NOTE_FREE_TEXT_MAX_CHARS + 1),
  });
  expect(longFreeText.status, longFreeText.text).toBe(400);

  const { count } = await db.from("session_notes").select("id", { count: "exact", head: true }).eq("appointment_id", appointmentId);
  expect(count, "an oversized note saved nothing").toBe(0);
});
