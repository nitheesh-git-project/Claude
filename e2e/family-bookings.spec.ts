// Booking for a family member (QA-Session-Scenarios M6, M7, M9-M14).
//
//  FB-001 M6   a booker can hold a session for themselves and one for a
//              relative at the same hour; the same person twice is still a
//              clash (409)
//  FB-002 M9   booking for someone else needs the authority box; the answer
//              is stored with the booking, with the relative as a named
//              person under the booker's account
//  FB-003 M10/M11  a finding recorded for the relative's session is filed
//              under the relative: the booker's own RLS view of their record
//              does not grow
//  FB-004 M7   the therapist's session card says who the patient is and who
//              booked
//
// Every account made here is deleted afterwards, with its appointments.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  openTherapistHour,
  profileIdFor,
  rlsClientFor,
} from "./helpers";

const admin = adminClient();

const asha = {
  who: "family",
  name: "Asha Rao",
  age: 62,
  relationship: "my mother",
  someoneWithThem: "yes",
  authorityConfirmed: true,
};

async function book(cookie: string, categoryId: string, slotTime: string, bookingFor: Record<string, unknown>) {
  return fetch(`${BASE}/api/appointments/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({
      categoryId,
      timezone: "Asia/Kolkata",
      slotTime,
      bookingFor,
      telehealthConsent: true,
    }),
  });
}

test.describe.configure({ mode: "serial" });

test.describe("family bookings", () => {
  let patient: { id: string; email: string; name: string };
  let cookie: string;
  let categoryId: string;
  let therapistId: string;
  const closers: Array<() => Promise<void>> = [];

  test.beforeAll(async () => {
    patient = await createFixtureAccount("Family Booker");
    cookie = await cookieHeaderFor(patient.email);
    const { data: category } = await admin.from("treatment_categories").select("id").eq("active", true).limit(1).single();
    categoryId = category!.id;
    therapistId = await profileIdFor(admin, QA_EMAILS.therapistA);
  });

  test.afterAll(async () => {
    for (const close of closers) await close();
    await deleteFixtureAccount(patient?.id);
  });

  test("FB-001 self and a relative can share an hour; the same person twice cannot", async () => {
    test.setTimeout(120_000);
    const slot = clinicSlot(12, 15);
    closers.push(await openTherapistHour(admin, therapistId, slot));

    // The booker's own session first, made a real booking (a draft would be
    // replaced by the next booking, which is a different rule).
    const own = await book(cookie, categoryId, slot, { who: "me" });
    expect(own.status).toBe(200);
    const ownId = (await own.json()).appointmentId as string;
    await admin.from("appointments").update({ status: "confirmed" }).eq("id", ownId);

    // M6: the relative at the same hour is a different person.
    const relative = await book(cookie, categoryId, slot, asha);
    expect(relative.status).toBe(200);
    const relativeId = (await relative.json()).appointmentId as string;
    await admin.from("appointments").update({ status: "confirmed" }).eq("id", relativeId);
    expect(relativeId).not.toBe(ownId);

    // The same person twice at the same hour is still a clash.
    const again = await book(cookie, categoryId, slot, asha);
    expect(again.status).toBe(409);
    const selfAgain = await book(cookie, categoryId, slot, { who: "me" });
    expect(selfAgain.status).toBe(409);

    // And the database agrees, not only the route: a second confirmed
    // session for the same person at the same time is refused by the trigger.
    const { data: relativeRow } = await admin
      .from("appointments")
      .select("care_recipient_id")
      .eq("id", relativeId)
      .single();
    const { error: duplicate } = await admin.from("appointments").insert({
      patient_id: patient.id,
      category_id: categoryId,
      slot_time: slot,
      status: "confirmed",
      payment_status: "unpaid",
      concern: "FB-001 duplicate",
      duration_minutes: 60,
      care_recipient_id: relativeRow!.care_recipient_id,
      booking_authority_confirmed_at: new Date().toISOString(),
    });
    expect(duplicate).not.toBeNull();
  });

  test("FB-002 the authority box is required and stored; the relative is a named person", async () => {
    test.setTimeout(90_000);
    const slot = clinicSlot(13, 15);
    closers.push(await openTherapistHour(admin, therapistId, slot));

    const { authorityConfirmed: _omitted, ...withoutAuthority } = asha;
    void _omitted;
    const refused = await book(cookie, categoryId, slot, withoutAuthority);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/allowed to book this session for them/);
    const { count: none } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patient.id)
      .eq("slot_time", slot);
    expect(none).toBe(0);

    const ok = await book(cookie, categoryId, slot, asha);
    expect(ok.status).toBe(200);
    const id = (await ok.json()).appointmentId as string;
    const { data: row } = await admin
      .from("appointments")
      .select("care_recipient_id, booking_authority_confirmed_at, someone_with_recipient, patient_id")
      .eq("id", id)
      .single();
    expect(row!.patient_id).toBe(patient.id);
    expect(row!.booking_authority_confirmed_at).not.toBeNull();
    expect(row!.someone_with_recipient).toBe(true);
    expect(row!.care_recipient_id).not.toBeNull();

    const { data: person } = await admin
      .from("care_recipients")
      .select("account_id, full_name, relationship, age_years")
      .eq("id", row!.care_recipient_id!)
      .single();
    expect(person).toEqual({
      account_id: patient.id,
      full_name: "Asha Rao",
      relationship: "my mother",
      age_years: 62,
    });

    // The same person booked again is the same row, not a second one.
    await admin.from("appointments").delete().eq("id", id);
    const second = await book(cookie, categoryId, slot, asha);
    expect(second.status).toBe(200);
    const { count: people } = await admin
      .from("care_recipients")
      .select("id", { count: "exact", head: true })
      .eq("account_id", patient.id)
      .ilike("full_name", "asha rao");
    expect(people).toBe(1);

    // A database that is asked to store a family booking with no consent
    // refuses it too (the constraint behind the route).
    const { error: noConsent } = await admin.from("appointments").insert({
      patient_id: patient.id,
      category_id: categoryId,
      slot_time: clinicSlot(40, 8),
      status: "requested",
      payment_status: "unpaid",
      concern: "FB-002 no consent",
      duration_minutes: 60,
      care_recipient_id: row!.care_recipient_id,
    });
    expect(noConsent).not.toBeNull();
  });

  test("FB-003 a finding for the relative is not in the booker's own record", async () => {
    test.setTimeout(120_000);
    // The shared QA patient B, not the throwaway booker: pain_assessments is
    // append-only, so the one row this writes stays, and a row that stays
    // would make a throwaway account undeletable. It is the relative's row,
    // which the booker's own record never shows -- the point of the test --
    // so it cannot disturb the specs that read patient B's Pain Map.
    const bId = await profileIdFor(admin, QA_EMAILS.patientB);
    const bCookie = await cookieHeaderFor(QA_EMAILS.patientB);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const slot = clinicSlot(14, 15);
    closers.push(await openTherapistHour(admin, therapistId, slot));
    const relative = { ...asha, name: "E2E Family Relative", relationship: "my aunt" };
    const made = await book(bCookie, categoryId, slot, relative);
    expect(made.status).toBe(200);
    const appointmentId = (await made.json()).appointmentId as string;
    try {
      const { data: appt } = await admin
        .from("appointments")
        .select("care_recipient_id")
        .eq("id", appointmentId)
        .single();
      expect(appt!.care_recipient_id).not.toBeNull();

      const asBooker = await rlsClientFor(QA_EMAILS.patientB);
      const visibleBefore = await asBooker.from("pain_assessments").select("id").eq("patient_id", bId);
      expect(visibleBefore.error).toBeNull();

      const exam = (extra: Record<string, unknown>) =>
        fetch(`${BASE}/api/admin/pain-assessments/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({
            patientId: bId,
            region: "neck",
            painPercent: 73,
            answers: [],
            sideConfirmed: true,
            ...extra,
          }),
        });

      // A session that is not this patient's cannot be named.
      const strange = await exam({ appointmentId: "00000000-0000-0000-0000-000000000000" });
      expect(strange.status).toBe(400);

      const filed = await exam({ appointmentId });
      expect(filed.status).toBeLessThan(300);

      // M10: filed under the relative.
      const { data: rows } = await admin
        .from("pain_assessments")
        .select("care_recipient_id")
        .eq("patient_id", bId)
        .eq("pain_percent", 73)
        .eq("care_recipient_id", appt!.care_recipient_id!);
      expect((rows ?? []).length).toBeGreaterThan(0);

      // M11: the booker's own view of their record did not grow.
      const visibleAfter = await asBooker.from("pain_assessments").select("id").eq("patient_id", bId);
      expect(visibleAfter.error).toBeNull();
      expect((visibleAfter.data ?? []).length).toBe((visibleBefore.data ?? []).length);
    } finally {
      await admin.from("appointments").delete().eq("id", appointmentId);
    }
  });

  test("FB-004 the therapist's card says who the patient is and who booked", async ({ page }) => {
    test.setTimeout(120_000);
    const slot = clinicSlot(2, 19);
    const { data: appt, error } = await admin
      .from("appointments")
      .select("care_recipient_id")
      .eq("patient_id", patient.id)
      .not("care_recipient_id", "is", null)
      .limit(1)
      .single();
    expect(error).toBeNull();
    const { data: made, error: insertError } = await admin
      .from("appointments")
      .insert({
        patient_id: patient.id,
        therapist_id: therapistId,
        category_id: categoryId,
        slot_time: slot,
        status: "confirmed",
        payment_status: "paid",
        concern: "FB-004 fixture",
        duration_minutes: 60,
        care_recipient_id: appt!.care_recipient_id,
        booking_authority_confirmed_at: new Date().toISOString(),
        someone_with_recipient: true,
      })
      .select("id")
      .single();
    expect(insertError).toBeNull();
    try {
      await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
      await page.goto(`${BASE}/therapist/dashboard/sessions`);
      const banner = page.getByTestId("family-session-banner").first();
      await expect(banner).toBeVisible({ timeout: 60_000 });
      await expect(banner).toContainText("Patient is Asha Rao");
      await expect(banner).toContainText(`booked by ${patient.name}`);
    } finally {
      await admin.from("appointments").delete().eq("id", made!.id);
    }
  });
});
