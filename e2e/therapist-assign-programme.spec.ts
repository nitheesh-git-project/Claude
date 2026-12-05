// Therapist assign and change -- section E: programme and home-visit programme
// reassignment (QA-Therapist-Assign-Scenarios rows E1-E13).
//
// Every case builds its own therapists, patient, category, package and
// purchase (e2e/therapistAssignFixtures.ts) and removes them in afterAll, so
// nothing depends on the QA roster. Test titles start with the row id.
// E2, E3 and E11 are render-time pre-picks: they are covered by the queue's
// unit tests (src/lib/sessionAssignQueue.test.ts) and the UI case PSA-004 in
// programme-sessions-via-admin.spec.ts, not repeated here.
import { test, expect } from "@playwright/test";
import {
  adminClient,
  clinicSlot,
  deleteHomeVisitFixturePurchases,
  E2E_MARKERS,
  QA_EMAILS,
} from "./helpers";
import {
  ALL_HOURS,
  MARKER,
  appt,
  assign,
  db,
  logRows,
  makePatient,
  makeTherapist,
  post,
  removeAccounts,
  setSetting,
  setWeekly,
  type Fixture,
} from "./therapistAssignFixtures";

const admin = adminClient();
let patient: Fixture;
let t1: Fixture;
let t2: Fixture;
let categoryId = "";
let packageId = "";
let lockedPackageId = "";
let homePackageId = "";
const purchaseIds: string[] = [];
const homePurchaseIds: string[] = [];
const addressIds: string[] = [];
const extraAccounts: string[] = [];

let dayCursor = 60 + Math.floor(Math.random() * 100);
const nextDay = () => (dayCursor += 2);
const slotAt = (hour: number, offset = nextDay()) => clinicSlot(offset, hour);

async function purchase(opts: {
  locked?: string | null;
  status?: string;
  payment_status?: string;
  expires_at?: string;
  pkg?: string;
} = {}): Promise<string> {
  const { data, error } = await admin
    .from("patient_package_purchases")
    .insert({
      patient_id: patient.id,
      package_id: opts.pkg ?? packageId,
      category_id: categoryId,
      session_count: 4,
      sessions_used: 0,
      amount_paid_paise: 400000,
      payment_status: opts.payment_status ?? "paid",
      status: opts.status ?? "active",
      paid_at: new Date().toISOString(),
      locked_therapist_id: opts.locked === undefined ? null : opts.locked,
      expires_at: opts.expires_at ?? new Date(Date.now() + 2 * 365 * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  expect(error?.message ?? null, "seeded purchase").toBeNull();
  purchaseIds.push(data!.id as string);
  return data!.id as string;
}

async function session(
  purchaseId: string,
  slot: string,
  fields: Record<string, unknown> = {},
  column = "package_purchase_id"
): Promise<string> {
  const { data, error } = await admin
    .from("appointments")
    .insert({
      patient_id: patient.id,
      concern: MARKER,
      status: "requested",
      payment_status: "paid",
      amount_paid_paise: 0,
      visit_mode: "online",
      duration_minutes: 60,
      slot_time: slot,
      [column]: purchaseId,
      ...fields,
    })
    .select("id")
    .single();
  expect(error?.message ?? null, "seeded programme session").toBeNull();
  return data!.id as string;
}

async function events(purchaseId: string, type: string, table = "package_purchase_events") {
  const { data } = await admin.from(table).select("*").eq("purchase_id", purchaseId).eq("event_type", type);
  return data ?? [];
}

const reassign = (purchaseId: string, therapistId: string, path = "reassign-package-therapist", as?: string | null) =>
  post(`/api/admin/${path}`, { purchaseId, therapistId }, as);

test.describe("E. Programme reassignment", () => {
  test.beforeAll(async () => {
    patient = await makePatient("tap-prog-patient");
    t1 = await makeTherapist("tap-prog-t1");
    t2 = await makeTherapist("tap-prog-t2");
    const { data: category } = await admin
      .from("treatment_categories")
      .insert({ title: "QA Therapist Assign Programme", points: [], price_paise: 100000, duration_minutes: 60, active: true })
      .select("id")
      .single();
    categoryId = category!.id as string;
    const mk = async (title: string, therapist_locked: boolean) => {
      const { data } = await admin
        .from("treatment_category_packages")
        .insert({ category_id: categoryId, title, session_count: 4, price_paise: 400000, active: true, therapist_locked })
        .select("id")
        .single();
      return data!.id as string;
    };
    packageId = await mk("QA TAP Package", true);
    lockedPackageId = await mk("QA TAP Package (lock off)", false);
    const { data: hv } = await admin.from("home_visit_packages").select("id").eq("title", "4-Visit Home Recovery Programme").single();
    homePackageId = hv!.id as string;
  });

  test.afterAll(async () => {
    test.setTimeout(180_000); // many fixture accounts to remove
    for (const id of purchaseIds) {
      await admin.from("appointments").delete().eq("package_purchase_id", id);
    }
    if (purchaseIds.length) await admin.from("patient_package_purchases").delete().in("id", purchaseIds);
    await deleteHomeVisitFixturePurchases(admin, homePurchaseIds);
    if (addressIds.length) await admin.from("patient_addresses").delete().in("id", addressIds);
    for (const id of [packageId, lockedPackageId]) {
      if (id) await admin.from("treatment_category_packages").delete().eq("id", id);
    }
    if (categoryId) await admin.from("treatment_categories").delete().eq("id", categoryId);
    await removeAccounts([t1?.id, t2?.id, patient?.id, ...extraAccounts]);
  });

  test("E1 the first therapist assigned locks onto the purchase and a later assign never overwrites it", async () => {
    const p = await purchase();
    const a = await session(p, slotAt(10));
    const b = await session(p, slotAt(10));
    expect((await assign(a, t1.id)).status).toBe(200);
    let row = await admin.from("patient_package_purchases").select("locked_therapist_id").eq("id", p).single();
    expect(row.data?.locked_therapist_id).toBe(t1.id);
    expect((await events(p, "therapist_locked")).length).toBe(1);
    // A second session assigned to someone else leaves the lock where it was.
    expect((await assign(b, t2.id)).status).toBe(200);
    row = await admin.from("patient_package_purchases").select("locked_therapist_id").eq("id", p).single();
    expect(row.data?.locked_therapist_id).toBe(t1.id);
    expect((await events(p, "therapist_locked")).length).toBe(1);
  });

  test("E4 reassigning a programme moves its remaining future sessions and the lock", async () => {
    const p = await purchase({ locked: t1.id });
    const future = [await session(p, slotAt(11), { therapist_id: t1.id }), await session(p, slotAt(12), { therapist_id: t1.id, status: "confirmed" })];
    const res = await reassign(p, t2.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body.reassigned as string[]).sort()).toEqual([...future].sort());
    for (const id of future) expect((await appt(id)).therapist_id).toBe(t2.id);
    const row = await admin.from("patient_package_purchases").select("locked_therapist_id").eq("id", p).single();
    expect(row.data?.locked_therapist_id).toBe(t2.id);
    expect((await events(p, "therapist_reassigned")).length).toBe(1);
    // Every move is in the reassignment log, as a programme move.
    const log = await logRows(future[0]);
    expect(log.at(-1)).toMatchObject({ old_therapist_id: t1.id, new_therapist_id: t2.id, source: "programme" });
  });

  test("E5 a completed session keeps whoever ran it", async () => {
    const p = await purchase({ locked: t1.id });
    const done = await session(p, new Date(Date.now() - 3 * 86_400_000).toISOString(), { therapist_id: t1.id, status: "completed" });
    const ahead = await session(p, slotAt(13), { therapist_id: t1.id });
    const res = await reassign(p, t2.id);
    expect(res.status).toBe(200);
    expect((await appt(done)).therapist_id, "payout attribution is history").toBe(t1.id);
    expect((await appt(ahead)).therapist_id).toBe(t2.id);
  });

  test("E6 a therapist not free for some sessions: those are listed with a reason, not faked", async () => {
    const t3 = await makeTherapist("tap-prog-t3", { hours: [9, 10, 11] });
    extraAccounts.push(t3.id);
    const p = await purchase({ locked: t1.id });
    const fits = await session(p, slotAt(10), { therapist_id: t1.id });
    const misses = await session(p, slotAt(16), { therapist_id: t1.id });
    const res = await reassign(p, t3.id);
    expect(res.status).toBe(200);
    expect(res.body.reassigned).toEqual([fits]);
    const skipped = res.body.skipped as { appointmentId: string; reason: string }[];
    expect(skipped.map((s) => s.appointmentId)).toEqual([misses]);
    expect(skipped[0].reason).toMatch(/not working/i);
    expect((await appt(misses)).therapist_id, "left with the old therapist").toBe(t1.id);
  });

  test("E7 two simultaneous clicks leave one therapist_reassigned event", async () => {
    const p = await purchase({ locked: t1.id });
    await session(p, slotAt(14), { therapist_id: t1.id });
    await session(p, slotAt(15), { therapist_id: t1.id });
    const [r1, r2] = await Promise.all([reassign(p, t2.id), reassign(p, t2.id)]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect((await events(p, "therapist_reassigned")).length).toBe(1);
    const { data } = await admin.from("appointments").select("therapist_id").eq("package_purchase_id", p);
    expect((data ?? []).every((r) => r.therapist_id === t2.id)).toBe(true);
  });

  test("E8 a suspended or unapproved therapist is refused with 400", async () => {
    const suspended = await makeTherapist("tap-prog-susp", { active: false });
    const unapproved = await makeTherapist("tap-prog-unappr", { approved: false });
    extraAccounts.push(suspended.id, unapproved.id);
    const p = await purchase({ locked: t1.id });
    const s = await session(p, slotAt(10), { therapist_id: t1.id });
    expect((await reassign(p, suspended.id)).status).toBe(400);
    expect((await reassign(p, unapproved.id)).status).toBe(400);
    expect((await appt(s)).therapist_id, "nothing moved").toBe(t1.id);
  });

  test("E9 a programme that does not exist is 404, a malformed id 400", async () => {
    expect((await reassign("00000000-0000-4000-8000-000000000000", t2.id)).status).toBe(404);
    expect((await reassign("not-a-uuid", t2.id)).status).toBe(400);
    expect((await post("/api/admin/reassign-package-therapist", "{bad json", QA_EMAILS.admin, true)).status).toBe(400);
  });

  test("E10 a home-visit programme reassigns the same way, with the travel buffer applied", async () => {
    const restore = await setSetting({ home_visit_travel_buffer_minutes: 30 });
    try {
      const { data: area } = await admin.from("home_visit_areas").select("id, travel_fee_paise").eq("pincode", "600017").single();
      const { data: address } = await admin
        .from("patient_addresses")
        .insert({ patient_id: patient.id, line1: E2E_MARKERS.savedAddressLine1, pincode: "600017", area_id: area!.id, is_default: false })
        .select("id")
        .single();
      addressIds.push(address!.id);
      const { data: hp } = await admin
        .from("home_visit_package_purchases")
        .insert({
          patient_id: patient.id,
          package_id: homePackageId,
          visit_count: 4,
          visits_used: 0,
          travel_fee_paise: area!.travel_fee_paise,
          payment_mode: "prepaid",
          payment_status: "paid",
          status: "active",
          default_address_id: address!.id,
          locked_therapist_id: t1.id,
          expires_at: new Date(Date.now() + 2 * 365 * 86_400_000).toISOString(),
        })
        .select("id")
        .single();
      const hpId = hp!.id as string;
      homePurchaseIds.push(hpId);
      const visitOk = await session(hpId, slotAt(10), { therapist_id: t1.id, visit_mode: "home_visit" }, "home_visit_purchase_id");
      const day = nextDay();
      const visitTight = await session(hpId, slotAt(15, day), { therapist_id: t1.id, visit_mode: "home_visit" }, "home_visit_purchase_id");
      // t2 already has a session ending exactly when the 15:00 visit starts:
      // fine online, but no travel time for a home visit.
      await db.from("appointments").insert({
        patient_id: patient.id,
        concern: MARKER,
        status: "confirmed",
        payment_status: "paid",
        visit_mode: "online",
        duration_minutes: 60,
        slot_time: slotAt(14, day),
        therapist_id: t2.id,
      });
      const res = await reassign(hpId, t2.id, "reassign-home-visit-therapist");
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.reassigned).toEqual([visitOk]);
      expect((res.body.skipped as { appointmentId: string }[]).map((s) => s.appointmentId)).toEqual([visitTight]);
      expect((await events(hpId, "therapist_reassigned", "home_visit_purchase_events")).length).toBe(1);
    } finally {
      await restore();
      await db.from("appointments").delete().eq("concern", MARKER).eq("therapist_id", t2.id);
    }
  });

  test("E12 a package with the therapist lock switched off never locks onto a therapist", async () => {
    const p = await purchase({ pkg: lockedPackageId });
    const s = await session(p, slotAt(10));
    expect((await assign(s, t1.id)).status).toBe(200);
    const row = await admin.from("patient_package_purchases").select("locked_therapist_id").eq("id", p).single();
    expect(row.data?.locked_therapist_id).toBeNull();
    expect((await events(p, "therapist_locked")).length).toBe(0);
  });

  test("E13 a refunded, expired or unpaid programme refuses the reassign", async () => {
    for (const opts of [
      { status: "refunded" },
      { expires_at: new Date(Date.now() - 86_400_000).toISOString() },
      { payment_status: "unpaid" },
    ]) {
      const p = await purchase({ locked: t1.id, ...opts });
      const s = await session(p, slotAt(10), { therapist_id: t1.id });
      const res = await reassign(p, t2.id);
      expect(res.status, JSON.stringify(opts)).toBe(409);
      expect(res.body.code).toBe("programme_closed");
      expect((await appt(s)).therapist_id).toBe(t1.id);
    }
  });

  test("E-sec only a Programmes-scope admin may reassign: anon 403, therapist 403, patient 403", async () => {
    const p = await purchase({ locked: t1.id });
    expect((await reassign(p, t2.id, "reassign-package-therapist", null)).status).toBe(403);
    expect((await reassign(p, t2.id, "reassign-package-therapist", t1.email)).status).toBe(403);
    expect((await reassign(p, t2.id, "reassign-package-therapist", patient.email)).status).toBe(403);
    await setWeekly(t2.id, ALL_HOURS);
  });
});
