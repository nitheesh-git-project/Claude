// Edge cases on the notification bell (announcements) and the goodwill
// adjustment. Pinned at the route, where a caller who skips the screens would
// meet them:
//
//   NB-001  goodwill refuses wrong-type fields and a malformed id with 400, never 500
//   NB-002  goodwill's amount is a number: `true` takes off nothing, and a long reason is refused
//   NB-003  goodwill keeps its guards: unknown, paid and cancelled sessions, and who may call it
//   NB-004  a notice reaches only the people it is for, and a draft reaches nobody
//   NB-005  hostile links in a notice's text are dropped before it is stored
//   NB-006  a notice's picture must be a picture by its bytes, not by its label
//   NB-007  a second goodwill on a prepaid booking must take off more, and racing ones cannot lower it
//
// Uses the QA admin, therapist and its own fixture patients, removed after.
// Every notice and uploaded picture it makes is deleted.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
} from "./helpers";
import { announcementImagePath } from "../src/lib/announcements";

const db = adminClient();
const SOME_ID = "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11";
const doc = (text: string, href?: string) => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [{ type: "text", text, ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}) }],
    },
  ],
});
const fixtures: string[] = [];
const notices: string[] = [];
const sessions: string[] = [];
const uploads: string[] = [];
let slotIndex = 0;

async function post(cookie: string | null, path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
}

async function unpaidSession(patientId: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      slot_time: new Date(Date.parse(clinicSlot(61, 0)) + slotIndex++ * 2 * 3_600_000).toISOString(),
      timezone: "Asia/Kolkata",
      concern: "Bell and goodwill fixture",
      duration_minutes: 60,
      status: "requested",
      payment_status: "unpaid",
      visit_mode: "online",
      list_price_paise: 150_000,
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  sessions.push(data!.id);
  return data!.id as string;
}

async function publishNotice(adminCookie: string, overrides: Record<string, unknown>) {
  const res = await post(adminCookie, "/api/admin/announcements", {
    title: "E2E bell notice",
    audiences: ["patient"],
    body: doc("Hello"),
    publish: true,
    durationMinutes: 60,
    ...overrides,
  });
  expect(res.status, res.text).toBe(200);
  const id = (JSON.parse(res.text) as { id: string }).id;
  notices.push(id);
  return id;
}

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

test.afterAll(async () => {
  for (const id of notices) await db.from("announcements").delete().eq("id", id);
  if (uploads.length) await db.storage.from("catalog-images").remove(uploads);
  for (const id of sessions) await db.from("appointments").delete().eq("id", id);
  for (const id of fixtures) await deleteFixtureAccount(id);
});

test("NB-001: goodwill refuses wrong-type fields and a malformed id with 400, never 500", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const patient = await createFixtureAccount("nb goodwill types");
  fixtures.push(patient.id);
  const base = (id: string) => ({ appointmentId: id, amountPaise: 10_000, reason: "Therapist ran late, goodwill." });
  for (const key of ["appointmentId", "reason"]) {
    for (const wrong of [42, { a: 1 }, ["x"], true]) {
      const id = await unpaidSession(patient.id);
      const res = await post(adminCookie, "/api/admin/apply-goodwill-discount", { ...base(id), [key]: wrong });
      expect(res.status, `${key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
    }
  }
  for (const bad of ["not-a-uuid", "x".repeat(300)]) {
    const res = await post(adminCookie, "/api/admin/apply-goodwill-discount", { ...base(SOME_ID), appointmentId: bad });
    expect(res.status, `appointmentId=${bad.slice(0, 12)}: ${res.text}`).toBe(400);
  }
});

test("NB-002: goodwill's amount is a number: `true` takes off nothing, and a long reason is refused", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const patient = await createFixtureAccount("nb goodwill amounts");
  fixtures.push(patient.id);
  const discountOf = async (id: string) =>
    (await db.from("appointments").select("discount_paise, discount_source").eq("id", id).single()).data;

  for (const bad of [true, false, [], ["500"], {}, "", "12abc", "1e3", null]) {
    const id = await unpaidSession(patient.id);
    const res = await post(adminCookie, "/api/admin/apply-goodwill-discount", {
      appointmentId: id,
      amountPaise: bad,
      reason: "Therapist ran late, goodwill.",
    });
    expect(res.status, `amountPaise=${JSON.stringify(bad)}: ${res.text}`).toBe(400);
    expect((await discountOf(id))?.discount_source, `amountPaise=${JSON.stringify(bad)} changed nothing`).not.toBe("goodwill");
  }

  const long = await unpaidSession(patient.id);
  const tooLong = await post(adminCookie, "/api/admin/apply-goodwill-discount", {
    appointmentId: long,
    amountPaise: 10_000,
    reason: "r".repeat(501),
  });
  expect(tooLong.status, tooLong.text).toBe(400);
  expect(JSON.parse(tooLong.text).error).toBe("Keep the reason to 500 characters or fewer.");

  // The same amount as text is fine: it is a number written down.
  const ok = await unpaidSession(patient.id);
  const fine = await post(adminCookie, "/api/admin/apply-goodwill-discount", {
    appointmentId: ok,
    amountPaise: "10000",
    reason: "Therapist ran late, goodwill.",
  });
  expect(fine.status, fine.text).toBe(200);
  expect(await discountOf(ok)).toMatchObject({ discount_paise: 10_000, discount_source: "goodwill" });
});

test("NB-003: goodwill keeps its guards: unknown, paid and cancelled sessions, and who may call it", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const patient = await createFixtureAccount("nb goodwill guards");
  fixtures.push(patient.id);
  const patientCookie = await cookieHeaderFor(patient.email);
  const body = (id: string) => ({ appointmentId: id, amountPaise: 10_000, reason: "Therapist ran late, goodwill." });

  expect((await post(adminCookie, "/api/admin/apply-goodwill-discount", body(SOME_ID))).status).toBe(404);
  const paid = await unpaidSession(patient.id, { payment_status: "paid" });
  expect((await post(adminCookie, "/api/admin/apply-goodwill-discount", body(paid))).status).toBe(409);
  const cancelled = await unpaidSession(patient.id, { status: "cancelled" });
  expect((await post(adminCookie, "/api/admin/apply-goodwill-discount", body(cancelled))).status).toBe(409);
  const whole = await unpaidSession(patient.id);
  const everything = await post(adminCookie, "/api/admin/apply-goodwill-discount", { ...body(whole), amountPaise: 150_000 });
  expect(everything.status, "taking off the whole price is refused").toBe(400);

  const open = await unpaidSession(patient.id);
  for (const [who, cookie] of [["therapist", therapistCookie], ["patient", patientCookie], ["anonymous", null]] as const) {
    const res = await post(cookie, "/api/admin/apply-goodwill-discount", body(open));
    expect(res.status, `${who}: ${res.text}`).toBe(403);
  }
});

test("NB-004: a notice reaches only the people it is for, and a draft reaches nobody", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const mine = await createFixtureAccount("nb bell mine");
  const other = await createFixtureAccount("nb bell other");
  fixtures.push(mine.id, other.id);
  const mineCookie = await cookieHeaderFor(mine.email);
  const otherCookie = await cookieHeaderFor(other.email);
  const read = (cookie: string | null, id: string) => post(cookie, "/api/announcements/receipt", { id, action: "read" });

  const forOther = await publishNotice(adminCookie, { recipientMode: "people", recipientIds: [other.id], body: doc("Private") });
  expect((await read(mineCookie, forOther)).status, "a notice addressed to someone else").toBe(404);
  expect((await read(otherCookie, forOther)).status, "the person it is addressed to").toBe(200);

  const forPatients = await publishNotice(adminCookie, {});
  expect((await read(therapistCookie, forPatients)).status, "a patient-only notice read by a therapist").toBe(404);
  expect((await read(mineCookie, forPatients)).status).toBe(200);
  expect((await read(null, forPatients)).status).toBe(401);

  const draft = await publishNotice(adminCookie, { publish: false });
  expect((await read(mineCookie, draft)).status, "a draft").toBe(404);

  const stays = await publishNotice(adminCookie, { dismissible: false });
  const dismiss = await post(mineCookie, "/api/announcements/receipt", { id: stays, action: "dismiss" });
  expect(dismiss.status, "dismissing a notice that stays until it ends").toBe(403);

  // Mark-all is bounded and exact: no duplicates, no five thousand.
  expect((await post(mineCookie, "/api/announcements/receipt", { ids: [forPatients, forPatients], action: "read" })).status).toBe(400);
  expect((await post(mineCookie, "/api/announcements/receipt", { ids: Array.from({ length: 5000 }, () => SOME_ID), action: "read" })).status).toBe(400);
  for (const wrong of [42, { a: 1 }, ["x"], true, "not-a-uuid"]) {
    expect((await read(mineCookie, wrong as string)).status, `id=${JSON.stringify(wrong)}`).toBe(400);
  }
});

test("NB-005: hostile links in a notice's text are dropped before it is stored", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  for (const href of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)", "jav\tascript:alert(1)"]) {
    const id = await publishNotice(adminCookie, { publish: false, body: doc("click me", href) });
    const { data } = await db.from("announcements").select("body").eq("id", id).single();
    expect(String(data?.body), `href=${JSON.stringify(href)}`).not.toMatch(/javascript|vbscript|data:|href/i);
  }
  const safe = await publishNotice(adminCookie, { publish: false, body: doc("click me", "https://ok.example/path") });
  const { data } = await db.from("announcements").select("body").eq("id", safe).single();
  expect(String(data?.body), "a normal https link is kept").toContain("https://ok.example/path");
  // An HTML string is not a document at all.
  const html = await post(adminCookie, "/api/admin/announcements", {
    title: "E2E html",
    audiences: ["patient"],
    body: "<script>alert(1)</script>",
    publish: false,
    durationMinutes: 60,
  });
  expect(html.status, html.text).toBe(400);
});

test("NB-006: a notice's picture must be a picture by its bytes, not by its label", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const draftKey = `nbspec${Date.now()}`;
  uploads.push(...(["image/jpeg", "image/png", "image/webp"] as const).map((t) => announcementImagePath(draftKey, "banner", t)));
  const upload = async (bytes: string | Buffer, type: string) => {
    const form = new FormData();
    form.set("draftKey", draftKey);
    form.set("slot", "banner");
    form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], "picture", { type }));
    const res = await fetch(`${BASE}/api/admin/announcements/upload-image`, {
      method: "POST",
      headers: { Cookie: adminCookie },
      body: form,
    });
    return { status: res.status, text: await res.text() };
  };
  for (const [label, bytes, type] of [
    ["HTML labelled png", "<html><script>alert(1)</script></html>", "image/png"],
    ["SVG labelled png", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', "image/png"],
    ["text labelled jpeg", "just some text, not a picture", "image/jpeg"],
  ] as const) {
    const res = await upload(bytes, type);
    expect(res.status, `${label}: ${res.text}`).toBe(400);
    expect(JSON.parse(res.text).error).toBe("Please upload a JPG, PNG or WebP picture.");
  }
  // A real PNG labelled jpeg is also refused: the label has to be true.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  expect((await upload(png, "image/jpeg")).status).toBe(400);
  const real = await upload(png, "image/png");
  expect(real.status, real.text).toBe(200);
  expect(JSON.parse(real.text).url).toMatch(/banner\.png\?v=\d+$/);
});

test("NB-007: a second goodwill on a prepaid booking must take off more, and racing ones cannot lower it", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const patient = await createFixtureAccount("nb goodwill second");
  fixtures.push(patient.id);
  const discountOf = async (id: string) =>
    (await db.from("appointments").select("discount_paise").eq("id", id).single()).data?.discount_paise as number;
  const give = (id: string, amountPaise: number) =>
    post(adminCookie, "/api/admin/apply-goodwill-discount", { appointmentId: id, amountPaise, reason: "Therapist ran late, goodwill." });

  const id = await unpaidSession(patient.id);
  expect((await give(id, 20_000)).status).toBe(200);
  const smaller = await give(id, 5_000);
  expect(smaller.status, smaller.text).toBe(409);
  expect(JSON.parse(smaller.text)).toMatchObject({ code: "goodwill_not_higher" });
  expect(JSON.parse(smaller.text).error).toContain("above ₹200");
  expect((await give(id, 20_000)).status, "the same amount changes nothing").toBe(409);
  expect(await discountOf(id), "the larger figure stands").toBe(20_000);
  expect((await give(id, 30_000)).status, "a larger one is accepted").toBe(200);
  expect(await discountOf(id)).toBe(30_000);

  // Four admins at once: whoever lands, the figure can only go up, and what
  // is stored is the largest that was accepted.
  const race = await unpaidSession(patient.id);
  const amounts = [20_000, 30_000, 40_000, 50_000];
  const results = await Promise.all(amounts.map((amount) => give(race, amount)));
  const accepted = amounts.filter((_, i) => results[i].status === 200);
  expect(accepted.length, "at least one wins").toBeGreaterThan(0);
  for (const r of results) expect([200, 409], r.text).toContain(r.status);
  expect(await discountOf(race), "the stored figure is the largest accepted one").toBe(Math.max(...accepted));
});
