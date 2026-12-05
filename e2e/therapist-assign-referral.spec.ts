// Therapist assign and change -- section I: assigning a therapist to a hospital
// referral (rows I1-I5), through the real admin route against the database.
//
// Referrals are inserted straight into the table (the partner's own form is
// covered by hospital-referrals.spec.ts); the route under test is
// /api/admin/assign-referral, scope `people`. Each case uses its own phone so
// patient_referrals_one_open_per_phone never joins two of them, and every
// fixture is marked by patient name and removed after.
import { test, expect } from "@playwright/test";
import { QA_EMAILS, clinicSlot, profileIdFor } from "./helpers";
import { db, makeTherapist, post, removeAccounts, setSetting, type Fixture } from "./therapistAssignFixtures";

test.describe.configure({ mode: "serial" });

const MARKER = "E2E therapist-assign referral";
const accounts: string[] = [];
let hospitalId = "";
let phone = 98_200_000;
let day = 70 + Math.floor(Math.random() * 60);

test.beforeAll(async () => {
  hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
});
test.afterAll(async () => {
  test.setTimeout(120_000);
  await db.from("patient_referrals").delete().like("patient_name", `${MARKER}%`);
  await removeAccounts(accounts);
});

async function referral(label: string, extra: Record<string, unknown> = {}) {
  phone += 1;
  const { data, error } = await db
    .from("patient_referrals")
    .insert({
      hospital_id: hospitalId,
      patient_name: `${MARKER} ${label}`,
      patient_phone: `+91 ${phone}`,
      medical_issue: "Shoulder stiffness",
      visit_mode: "online",
      status: "pending_review",
      ...extra,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`referral fixture: ${error?.message}`);
  return data.id as string;
}
async function therapist(label: string, opts: Parameters<typeof makeTherapist>[1] = {}): Promise<Fixture> {
  const t = await makeTherapist(label, opts);
  accounts.push(t.id);
  return t;
}
const assignRef = (referralId: string, therapistId: string, slotDateTime: string) =>
  post("/api/admin/assign-referral", { referralId, therapistId, slotDateTime });
const row = async (id: string) =>
  (await db.from("patient_referrals").select("status, assigned_therapist_id, assigned_slot_time").eq("id", id).single())
    .data!;
const nextSlot = (hour: number) => {
  day += 1;
  return clinicSlot(day, hour);
};

test.describe("I. Referral assign", () => {
  test("I1 a free therapist at a valid time: assigned and invited in one step, slot held, invite token returned", async () => {
    const t = await therapist("tap-i1");
    const id = await referral("i1");
    const slot = nextSlot(10);
    const r = await assignRef(id, t.id, slot);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.inviteToken).toBeTruthy();
    const after = await row(id);
    // Assigning is also what sends the invite: the claim writes invite_sent
    // directly (therapist_assigned is the older two-step state, still accepted
    // as an input by the route and the claim).
    expect(after.status).toBe("invite_sent");
    expect(after.assigned_therapist_id).toBe(t.id);
    expect(new Date(after.assigned_slot_time).toISOString()).toBe(new Date(slot).toISOString());
    // The hold is the invited referral's: another referral cannot take the slot.
    const other = await referral("i1-other");
    const clash = await assignRef(other, t.id, slot);
    expect(clash.status).toBe(409);
  });

  test("I2 a therapist who is not working that hour, or is on leave, is a 409 with reasons", async () => {
    const off = await therapist("tap-i2-off", { hours: [14] });
    const slot = nextSlot(9);
    const r = await assignRef(await referral("i2a"), off.id, slot);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(JSON.stringify(r.body)).toMatch(/not_working|working|hours/i);
    const away = await therapist("tap-i2-leave", { onLeave: true });
    const r2 = await assignRef(await referral("i2b"), away.id, nextSlot(11));
    expect(r2.status).toBe(409);
    const suspended = await therapist("tap-i2-susp", { active: false });
    const r3 = await assignRef(await referral("i2c"), suspended.id, nextSlot(11));
    expect(r3.status).toBe(400);
  });

  test("I3 the lead time is re-checked server-side and comes from the setting, not the constant", async () => {
    const t = await therapist("tap-i3");
    // The next whole hour in the clinic's zone (IST is UTC+5:30), about an hour away.
    const IST_MS = 19_800_000;
    const soon = new Date(Math.ceil((Date.now() + 3_600_000 - IST_MS) / 3_600_000) * 3_600_000 + IST_MS);
    const tooSoon = await assignRef(await referral("i3a"), t.id, soon.toISOString());
    expect(tooSoon.status, JSON.stringify(tooSoon.body)).toBe(400);
    expect(String(tooSoon.body.error)).toMatch(/at least \d+ hour/);
    // Widen the window far past the slot: the same far slot is now refused, and the
    // message names the setting's number rather than the built-in default.
    const undo = await setSetting({ online_booking_lead_time_hours: 24 * 400 });
    try {
      const r = await assignRef(await referral("i3b"), t.id, nextSlot(10));
      expect(r.status, JSON.stringify(r.body)).toBe(400);
      expect(String(r.body.error)).toContain(String(24 * 400));
    } finally {
      await undo();
    }
    // A slot that is not on the hour is refused whatever the setting says.
    const half = new Date(nextSlot(10));
    half.setUTCMinutes(half.getUTCMinutes() + 15);
    expect((await assignRef(await referral("i3c"), t.id, half.toISOString())).status).toBe(400);
  });

  test("I4 two referrals cannot hold the same therapist and hour", async () => {
    const t = await therapist("tap-i4");
    const slot = nextSlot(12);
    const first = await assignRef(await referral("i4a"), t.id, slot);
    expect(first.status).toBe(200);
    const second = await assignRef(await referral("i4b"), t.id, slot);
    expect(second.status, JSON.stringify(second.body)).toBe(409);
    // Raced: exactly one wins.
    const slot2 = nextSlot(15);
    const [a, b] = await Promise.all([
      assignRef(await referral("i4c"), t.id, slot2),
      assignRef(await referral("i4d"), t.id, slot2),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  test("I5 a referral assigned from pending_review can be reassigned only while it is still therapist_assigned; an invited one is refused", async () => {
    const a = await therapist("tap-i5a");
    const b = await therapist("tap-i5b");
    // The older two-step state: assigned, invite not yet sent.
    const id = await referral("i5", { status: "therapist_assigned", assigned_therapist_id: a.id });
    const moved = await assignRef(id, b.id, nextSlot(11));
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await row(id)).assigned_therapist_id).toBe(b.id);
    // Now the invite has gone: the same route refuses, in words, and nothing moves.
    const late = await assignRef(id, a.id, nextSlot(13));
    expect(late.status).toBe(409);
    expect((late.body as { code?: string }).code).toBe("referral_not_assignable");
    expect(String(late.body.error)).toMatch(/invite/i);
    expect((await row(id)).assigned_therapist_id).toBe(b.id);
  });
});
