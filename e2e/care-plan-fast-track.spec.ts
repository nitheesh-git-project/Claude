import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  TEST_PASSWORD,
  TERMS_METADATA,
  adminClient,
  assertDisposableStack,
  cookieHeaderFor,
  profileIdFor,
} from "./helpers";

/**
 * Fast-tracking a recommendation that needs no decision
 * (src/lib/carePlanFastTrack.ts, docs/rules/clinical.md):
 *
 *   - with review on and fast-tracking on, a therapist's recommendation for a
 *     patient with nothing unused on an unchanged programme publishes at
 *     submission, recorded on care_plan_reviews as an automatic approval with
 *     its rule as the reason and no reviewer
 *   - with fast-tracking off, the next version waits for the clinic as before
 *   - the switch is saved through the admin's setting route
 *
 * Writes append-only care-plan versions and reviews, so it runs only on the
 * quality gate's disposable stack, with a patient of its own.
 */

const PATIENT_EMAIL = "qa.fasttrack.patient@example.test";
const THERAPIST = QA_EMAILS.therapistB;
const CATEGORY_TITLE = "QA Fast Track Condition";
const PACKAGE_TITLE = "QA Fast Track Programme";
const RUN = Date.now().toString(36);
const RATIONALE = `Fast track ${RUN}: shoulder range is improving and needs four more guided sessions.`;
const INSTRUCTIONS = `Fast track ${RUN}: pendulum swings twice a day.`;

const db = adminClient();
let patientId = "";
let therapistId = "";
let categoryId = "";
let appointmentId = "";
let carePlanId = "";

async function post(path: string, email: string, data: Record<string, unknown>) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: await cookieHeaderFor(email) },
    body: JSON.stringify(data),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // reported through `text`
  }
  return { status: res.status, json, text };
}

const submit = () =>
  post("/api/therapist/care-plan/submit", THERAPIST, {
    patientId,
    appointmentId,
    categoryId,
    sessionCount: 4,
    handsOnRequired: false,
    frequencyPerWeek: 2,
    clinicalRationale: RATIONALE,
    instructions: INSTRUCTIONS,
  });

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.beforeAll(async () => {
  assertDisposableStack("care-plan-fast-track writes append-only care-plan versions and reviews");
  therapistId = await profileIdFor(db, THERAPIST);

  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let user = list.users.find((u) => u.email === PATIENT_EMAIL);
  if (!user) {
    const { data, error } = await db.auth.admin.createUser({
      email: PATIENT_EMAIL,
      password: TEST_PASSWORD,
      email_confirm: true,
      user_metadata: { ...TERMS_METADATA, role: "patient", full_name: "QA Fast Track Patient" },
    });
    expect(error, "creating the fast-track patient").toBeNull();
    user = data.user!;
  }
  patientId = user.id;
  await db.from("profiles").update({ role: "patient", approved: true, active: true, full_name: "QA Fast Track Patient" }).eq("id", patientId);
  await db.from("care_plans").update({ status: "withdrawn" }).eq("patient_id", patientId).in("status", ["active", "pending_review"]);
  await db.from("site_settings").update({ care_plan_requires_approval: true }).eq("id", true);

  const { data: category } = await db.from("treatment_categories").select("id").eq("title", CATEGORY_TITLE).limit(1).maybeSingle();
  categoryId =
    category?.id ??
    (
      await db
        .from("treatment_categories")
        .insert({ title: CATEGORY_TITLE, points: [], price_paise: 120000, duration_minutes: 60, active: true })
        .select("id")
        .single()
    ).data?.id;
  expect(categoryId, "fast-track category").toBeTruthy();

  const { data: pkg } = await db
    .from("treatment_category_packages")
    .select("id")
    .eq("title", PACKAGE_TITLE)
    .eq("category_id", categoryId)
    .limit(1)
    .maybeSingle();
  if (!pkg) {
    const { error } = await db.from("treatment_category_packages").insert({
      category_id: categoryId,
      title: PACKAGE_TITLE,
      session_count: 4,
      price_paise: 400000,
      active: true,
      recommendable: true,
      therapist_locked: true,
    });
    expect(error, `seeding the programme: ${error?.message}`).toBeNull();
  }

  const slot = new Date();
  slot.setDate(slot.getDate() - 1);
  slot.setHours(7 + (Number.parseInt(RUN.slice(-2), 36) % 12), 0, 0, 0);
  const { data: appt, error: apptError } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      category_id: categoryId,
      concern: `${CATEGORY_TITLE} ${RUN}`,
      slot_time: slot.toISOString(),
      duration_minutes: 60,
      status: "completed",
      completed_at: new Date().toISOString(),
      payment_status: "paid",
      amount_paid_paise: 120000,
      visit_mode: "online",
    })
    .select("id")
    .single();
  expect(apptError, `seeding the delivered session: ${apptError?.message}`).toBeNull();
  appointmentId = appt!.id;
});

test.afterAll(async () => {
  await db.from("site_settings").update({ care_plan_fast_track_enabled: false }).eq("id", true);
});

test("FT-001: the admin switches fast-tracking on through the setting route", async () => {
  const res = await post("/api/admin/update-setting", QA_EMAILS.admin, { key: "care_plan_fast_track_enabled", value: true });
  expect(res.status, res.text).toBe(200);
  const { data } = await db.from("site_settings").select("care_plan_fast_track_enabled").eq("id", true).single();
  expect(data!.care_plan_fast_track_enabled).toBe(true);
});

test("FT-002: a recommendation that needs no decision publishes at once, recorded as automatic", async () => {
  const res = await submit();
  expect(res.status, res.text).toBe(200);
  expect(res.json.published).toBe(true);
  carePlanId = String(res.json.carePlanId);

  const { data: plan } = await db.from("care_plans").select("status, reviewed_by").eq("id", carePlanId).single();
  expect(plan).toMatchObject({ status: "active", reviewed_by: null });

  const { data: reviews } = await db
    .from("care_plan_reviews")
    .select("decision, reviewer_id, automatic, reason")
    .eq("care_plan_id", carePlanId);
  expect(reviews).toHaveLength(1);
  expect(reviews![0]).toMatchObject({ decision: "approved", reviewer_id: null, automatic: true });
  expect(reviews![0].reason).toMatch(/Approved automatically/);
});

test("FT-003: with fast-tracking off, the next version waits for the clinic", async () => {
  await db.from("site_settings").update({ care_plan_fast_track_enabled: false }).eq("id", true);
  const res = await submit();
  expect(res.status, res.text).toBe(200);
  expect(res.json.published).toBe(false);
  const { data: plan } = await db
    .from("care_plans")
    .select("status")
    .eq("id", String(res.json.carePlanId))
    .single();
  expect(plan!.status).toBe("pending_review");
});
