// Edge cases across care plans and programmes (Flow E): the therapist's
// suggestion, the clinic's review, the patient's checkout, session credits
// and suggested sessions. Pinned at the route, where a caller who skips the
// screens would meet it:
//
//   CP-001  care-plan and programme routes answer a malformed id or a wrong-type field with 400, never 500
//
// Uses the QA admin and therapist read-only and its own fixture patient,
// removed after. The ids sent are well-formed but match nothing, or are
// malformed on purpose; no plan, purchase or credit is created.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, cookieHeaderFor, createFixtureAccount, deleteFixtureAccount } from "./helpers";

const SOME_ID = "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11";
const WRONG: unknown[] = [42, { a: 1 }, ["x"], true, "not-a-uuid"];
let patientId: string | undefined;

async function post(cookie: string, path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
}

test.setTimeout(180_000);

test.afterAll(async () => {
  await deleteFixtureAccount(patientId);
});

test("CP-001: care-plan and programme routes answer a malformed id or a wrong-type field with 400, never 500", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const patient = await createFixtureAccount("cp types");
  patientId = patient.id;
  const patientCookie = await cookieHeaderFor(patient.email);

  const cases: { cookie: string; path: string; base: Record<string, unknown>; key: string }[] = [
    { cookie: patientCookie, path: "/api/care-plan/quote", base: {}, key: "carePlanVersionId" },
    { cookie: patientCookie, path: "/api/care-plan/create-order", base: {}, key: "carePlanVersionId" },
    { cookie: patientCookie, path: "/api/patient/decline-care-plan", base: {}, key: "carePlanId" },
    { cookie: patientCookie, path: "/api/patient/respond-suggestion", base: { answer: "accept" }, key: "suggestionId" },
    { cookie: patientCookie, path: "/api/appointments/book-with-package", base: { packagePurchaseId: SOME_ID, slotDateTime: "2030-01-10T16:00" }, key: "timezone" },
    { cookie: therapistCookie, path: "/api/therapist/care-plan/submit", base: { patientId: SOME_ID, appointmentId: SOME_ID, categoryId: SOME_ID, sessionCount: 6 }, key: "patientId" },
    { cookie: therapistCookie, path: "/api/therapist/care-plan/withdraw", base: {}, key: "carePlanId" },
    { cookie: therapistCookie, path: "/api/therapist/withdraw-suggestion", base: {}, key: "suggestionId" },
    { cookie: adminCookie, path: "/api/admin/review-care-plan", base: { decision: "rejected", reason: "Not the right course for now." }, key: "carePlanId" },
    { cookie: adminCookie, path: "/api/admin/withdraw-care-plan", base: { reason: "Withdrawn while testing." }, key: "carePlanId" },
    { cookie: adminCookie, path: "/api/admin/reverse-session-credit", base: { appointmentId: SOME_ID }, key: "reason" },
    { cookie: adminCookie, path: "/api/admin/author-care-plan", base: { patientId: SOME_ID, appointmentId: SOME_ID, sessionCount: 6 }, key: "categoryId" },
  ];
  for (const c of cases) {
    for (const wrong of WRONG) {
      // A malformed id only makes sense for an id field; text fields get the wrong types.
      if (wrong === "not-a-uuid" && !/Id$/.test(c.key)) continue;
      const res = await post(c.cookie, c.path, { ...c.base, [c.key]: wrong });
      expect(res.status, `${c.path} with ${c.key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
    }
  }
});
