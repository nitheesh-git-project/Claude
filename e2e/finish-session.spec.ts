// The therapist's Done: it opens the session note with the patient's exam
// step, and saving that note is what finishes the session. The route refuses
// a therapist's Done without a note, and without this condition type's exam
// for this session -- the Pain Map for an orthopaedic patient, the
// neurological examination for a neurological one -- so the card can't be
// closed around the paperwork.
//
// Refusals only, like debug-clock.spec.ts: a successful completion writes
// append-only `session_settlements` rows this spec could not clean up.
import { test, expect, request, type APIRequestContext } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, cookieHeaderFor, countAcrossPages, markDashboardTourSeen, pageUntilVisible, profileIdFor } from "./helpers";

const db = adminClient();
const MARKER = "E2E finish-session";
const HOUR = 60 * 60 * 1000;

let patientId: string;
let therapistId: string;
let therapist: APIRequestContext;

async function seed(slotMs: number, concern = MARKER) {
  const slot = new Date(slotMs);
  slot.setMinutes(0, 0, 0);
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      slot_time: slot.toISOString(),
      status: "confirmed",
      payment_status: "paid",
      duration_minutes: 30,
      visit_mode: "online",
      concern,
    })
    .select("id")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  return data.id as string;
}


/** Inserts a confirmed session for `patient` with therapist A in the first
 *  free hour `hoursAgo` offers -- earlier runs leave completed sessions that
 *  cannot be deleted, and both the patient and the therapist refuse a clash. */
async function seedInFreeHour(patient: string, concern: string, hoursAgo: number[]): Promise<string> {
  for (const h of hoursAgo) {
    const slot = new Date(Date.now() - h * HOUR);
    slot.setMinutes(0, 0, 0);
    const { data, error } = await db
      .from("appointments")
      .insert({
        patient_id: patient,
        therapist_id: therapistId,
        slot_time: slot.toISOString(),
        status: "confirmed",
        payment_status: "paid",
        duration_minutes: 30,
        visit_mode: "online",
        concern,
      })
      .select("id")
      .single();
    if (!error && data) return data.id as string;
  }
  throw new Error(`no free hour to seed ${concern}`);
}

test.beforeAll(async () => {
  patientId = await profileIdFor(db, QA_EMAILS.patientA);
  therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  await db.from("appointments").delete().like("concern", `${MARKER}%`).eq("status", "confirmed");
  await markDashboardTourSeen(QA_EMAILS.therapistA);
  therapist = await request.newContext({
    extraHTTPHeaders: { Cookie: await cookieHeaderFor(QA_EMAILS.therapistA) },
  });
});

test.beforeEach(async () => {
  await db.from("appointments").delete().like("concern", `${MARKER}%`).eq("status", "confirmed");
});

test.afterAll(async () => {
  await db.from("appointments").delete().like("concern", `${MARKER}%`).eq("status", "confirmed");
  await therapist?.dispose();
});

test("FS-001: a therapist's Done without a session note is refused", async () => {
  const id = await seed(Date.now() - HOUR);
  const res = await therapist.post(`${BASE}/api/appointments/complete-session`, { data: { appointmentId: id } });
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe("note_required");
  const { data } = await db.from("appointments").select("status").eq("id", id).single();
  expect(data!.status).toBe("confirmed");
});

test("FS-002: before the start a card offers no Done and no No Show, and says when they open once it is near", async ({ page }) => {
  // A fixed daytime slot two days ahead (11:00 IST), not "26 hours from
  // now": run near midnight IST that landed around 01:00 and the card laid
  // its controls out differently, so the test depended on the clock.
  const twoDaysIst = new Date(Date.now() + 5.5 * HOUR + 2 * 24 * HOUR);
  twoDaysIst.setUTCHours(11, 0, 0, 0);
  await seed(twoDaysIst.getTime() - 5.5 * HOUR, `${MARKER} future`);
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await page.goto(`${BASE}/therapist/dashboard/sessions`);
  const card = page.locator("div.rounded-xl", { hasText: `${MARKER} future` }).first();
  // Started sessions sit under Upcoming too now, so this one may be on a
  // later page of the list.
  expect(await pageUntilVisible(page, "sessions", card)).toBe(true);
  // A primary button that could only say "not yet" was a trap: before the
  // start there is neither button, and two days ahead no line about it.
  await expect(card.getByTestId("finish-not-yet")).toHaveCount(0);
  await expect(card.getByTestId("join-wait")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
  await expect(card.getByRole("button", { name: /no.?show/i })).toHaveCount(0);

  // A few hours before, one quiet line each for Join and Done.
  const soonId = await seed(Date.now() + 3 * HOUR, `${MARKER} soon`);
  await db.from("appointments").update({ meet_link: "https://meet.google.com/abc-defg-hij" }).eq("id", soonId);
  await page.reload();
  const soon = page.locator("div.rounded-xl", { hasText: `${MARKER} soon` }).first();
  expect(await pageUntilVisible(page, "sessions", soon)).toBe(true);
  await expect(soon.getByTestId("finish-not-yet")).toHaveText("Done and No Show open at the start time.");
  await expect(soon.getByTestId("join-wait")).toContainText("Join opens at");
  await expect(soon.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
});

test("FS-003: Done on a started session opens the note with the Pain Map step", async ({ page }) => {
  await seed(Date.now() - HOUR);
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await page.goto(`${BASE}/therapist/dashboard/sessions`);
  // A session under way stays under Upcoming until it is finished
  // (src/lib/sessionBucket.ts), so it is on the default tab.
  const card = page.locator("div.rounded-xl", { hasText: MARKER }).first();
  expect(await pageUntilVisible(page, "sessions", card)).toBe(true);
  const done = card.getByRole("button", { name: "Done", exact: true });
  // No Show rides beside Done on one row (they overlap vertically and sit
  // close): a long Join label once pushed it under Done.
  const noShow = card.getByRole("button", { name: /no.?show/i });
  const [d, n] = [await done.boundingBox(), await noShow.boundingBox()];
  expect(n!.y, "No Show starts above Done's bottom edge").toBeLessThan(d!.y + d!.height);
  expect(n!.y + n!.height, "No Show ends below Done's top edge").toBeGreaterThan(d!.y);
  expect(n!.x - (d!.x + d!.width)).toBeLessThan(24);
  await done.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Finish session · write the note")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Update the Pain Map" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Save note & finish session/ })).toBeVisible();
  // The patient's summary is its own band, labelled as the one part the
  // patient reads, apart from the clinician-only note (F-09).
  const shared = dialog.getByRole("region", { name: "Shared with the patient" });
  await expect(shared).toBeVisible();
  await expect(shared.getByLabel("What we did today")).toBeEditable();
  await expect(shared.getByLabel("What to do before next time")).toBeEditable();
  await expect(dialog.getByLabel("What did you treat today?")).toBeVisible();
  await expect(shared.getByLabel("What did you treat today?")).toHaveCount(0);
  // Only what must be filled in is open; the optional fields are one tap away.
  await expect(dialog.getByLabel("Plan for the next session")).toBeVisible();
  await expect(dialog.getByLabel("Techniques and dosage")).toBeHidden();
  await dialog.getByText("More for the note").click();
  await expect(dialog.getByLabel("Techniques and dosage")).toBeVisible();
  await dialog.screenshot({ path: "test-results/finish-session-dialog.png" });
});

// A neurological patient's Done needs this session's neurological
// examination, the way an orthopaedic one needs the Pain Map -- and never a
// Pain Map. Refused without the exam, finished once it is recorded. A
// successful finish writes append-only settlement and exam rows, so this
// runs on a disposable project only.
test("FS-004: a neuro patient's Done needs this session's neurological exam, never a Pain Map", async () => {
  test.skip(
    process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
    "completing a session writes append-only rows"
  );
  test.setTimeout(90_000);
  const neuroPatient = await profileIdFor(db, "qa.patient.e@example.test");
  const { error: profileError } = await db
    .from("patient_condition_profiles")
    .upsert({ patient_id: neuroPatient, specialty: "neuro", status: "active" }, { onConflict: "patient_id" });
  expect(profileError, profileError?.message).toBeNull();
  const appt = { id: await seedInFreeHour(neuroPatient, `${MARKER} neuro`, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) };
  const note = await therapist.post(`${BASE}/api/therapist/session-notes/submit`, {
    data: {
      appointmentId: appt.id,
      data: { treated: "Gait training", response: "Improved", next_plan: "Progress balance work" },
      freeText: "",
      baseUpdatedAt: null,
    },
  });
  expect(note.status(), await note.text()).toBe(200);

  // No neurological exam by this therapist inside the session's window
  // (from an hour before the slot): Done is refused by its own code. The
  // exams are append-only, so an earlier run's exam can already sit in
  // the window; the refusal is asserted whenever it does not.
  const { data: slotRow } = await db.from("appointments").select("slot_time").eq("id", appt.id).single();
  const windowStart = new Date(new Date(slotRow!.slot_time as string).getTime() - HOUR).toISOString();
  const { count: alreadyInWindow } = await db
    .from("neuro_assessments")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", neuroPatient)
    .eq("submitted_by", therapistId)
    .gte("created_at", windowStart);
  if (!alreadyInWindow) {
    const refused = await therapist.post(`${BASE}/api/appointments/complete-session`, { data: { appointmentId: appt.id } });
    expect(refused.status()).toBe(409);
    const body = await refused.json();
    expect(body.code).toBe("neuro_exam_required");
    expect(body.error).toMatch(/neurological examination/);
    const { data: still } = await db.from("appointments").select("status").eq("id", appt.id).single();
    expect(still!.status).toBe("confirmed");
  }

  // Record the session's neurological exam through the real route...
  const exam = await therapist.post(`${BASE}/api/therapist/neuro-assessments/submit`, {
    data: {
      patientId: neuroPatient,
      findings: { bilateral: { power_hip_flexion: { left: "4", right: "5" } }, balance: { bergTotal: 42 } },
    },
  });
  expect(exam.status(), await exam.text()).toBe(200);

  // ...and the same Done now finishes the session, with no Pain Map at all.
  const done = await therapist.post(`${BASE}/api/appointments/complete-session`, { data: { appointmentId: appt.id } });
  expect(done.status(), await done.text()).toBe(200);
});

test("FS-005: an orthopaedic patient's Done still needs this session's Pain Map", async () => {
  test.skip(
    process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
    "writes an append-only session note"
  );
  // Patient C has no specialty on file, which reads as orthopaedic, and no
  // Pain Map reading from this therapist in the window.
  const orthoPatient = await profileIdFor(db, "qa.patient.c@example.test");
  const appt = { id: await seedInFreeHour(orthoPatient, `${MARKER} ortho`, [20, 19, 18, 17, 16, 15, 14, 13, 12]) };
  const note = await therapist.post(`${BASE}/api/therapist/session-notes/submit`, {
    data: {
      appointmentId: appt.id,
      data: { treated: "Lumbar mobilisation", response: "Improved", next_plan: "Progress loading" },
      freeText: "",
      baseUpdatedAt: null,
    },
  });
  expect(note.status(), await note.text()).toBe(200);
  const done = await therapist.post(`${BASE}/api/appointments/complete-session`, { data: { appointmentId: appt.id } });
  expect(done.status()).toBe(409);
  expect((await done.json()).code).toBe("pain_map_required");
});

// A session finished before its slot's start on the dashboards' clock (an
// admin's Done has no time gate; the debug clock moves the therapist's) used
// to stay under Upcoming, because the tab split checked the slot time before
// the status. Seeded straight as completed with no settlement, so it can be
// deleted afterwards.
test("FS-006: a completed session sits under Past even while its slot is ahead", async ({ browser }) => {
  // Two dashboards, each paged through Upcoming and Past on the shared QA
  // accounts: against a hosted project 30s is not enough (testing.md).
  test.setTimeout(120_000);
  const concern = `${MARKER} done early`;
  await db.from("appointments").delete().eq("concern", concern);
  const slot = new Date(Date.now() + 50 * HOUR);
  slot.setMinutes(0, 0, 0);
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      slot_time: slot.toISOString(),
      status: "completed",
      completed_at: new Date().toISOString(),
      payment_status: "paid",
      duration_minutes: 30,
      visit_mode: "online",
      concern,
    })
    .select("id")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  try {
    for (const [email, path] of [
      [QA_EMAILS.therapistA, "/therapist/dashboard/sessions"],
      [QA_EMAILS.patientA, "/patient/dashboard/sessions"],
    ] as const) {
      await markDashboardTourSeen(email);
      const context = await browser.newContext();
      await context.addCookies(await browserCookiesFor(email));
      const page = await context.newPage();
      await page.goto(`${BASE}${path}`);
      const card = page.locator("div.rounded-xl", { hasText: concern }).first();
      // The session must not be on any page of Upcoming. Chosen by hand: the
      // patient's list opens on Past when nothing is ahead. Clicked until it
      // says pressed, because a click before hydration is dropped.
      const upcoming = page.getByRole("button", { name: /^Upcoming/ }).first();
      await expect(async () => {
        await upcoming.click();
        await expect(upcoming).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      expect(await countAcrossPages(page, "sessions", card)).toBe(0);
      await page.getByRole("button", { name: /^Past/ }).first().click();
      expect(await pageUntilVisible(page, "sessions", card)).toBe(true);
      await context.close();
    }
  } finally {
    await db.from("appointments").delete().eq("id", data.id);
  }
});

// "Start from last session's note" (owner-approved UX change, Dec 2026): a
// new note offers the patient's last one, and taking it writes last time's
// plan as today's treatment into the blank box -- never the response.
test("FS-007: a new note starts from the patient's last note in one tap", async ({ page }) => {
  const earlier = await seedInFreeHour(patientId, `${MARKER} earlier`, [50, 51, 52, 53, 54, 55]);
  const { error } = await db.from("session_notes").insert({
    appointment_id: earlier,
    patient_id: patientId,
    therapist_id: therapistId,
    data: { treated: "Mobilisation", techniques: "E2E carry techniques", response: "Improved", next_plan: "E2E carry plan" },
  });
  expect(error).toBeNull();
  await seed(Date.now() - HOUR);
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await page.goto(`${BASE}/therapist/dashboard/sessions`);
  const card = page.locator("div.rounded-xl", { hasText: MARKER }).filter({ hasNotText: "earlier" }).first();
  expect(await pageUntilVisible(page, "sessions", card)).toBe(true);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("note-carry-forward").click();
  await expect(dialog.getByLabel("What did you treat today?")).toHaveValue("As planned: E2E carry plan");
  await expect(dialog.getByLabel("Techniques and dosage")).toHaveValue("E2E carry techniques");
  // Today's response and next plan are today's to write.
  await expect(dialog.getByRole("button", { name: "Improved" })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByLabel("Plan for the next session")).toHaveValue("");
  await expect(dialog.getByTestId("note-carry-forward")).toHaveCount(0);
});
