// The one-tap Join link from the hour-before reminder (/j/<token>,
// src/lib/joinLink.ts): no sign-in, the session's own rules on every tap.
// Requests only (maxRedirects: 0): the gate's resolver refuses
// meet.google.com, and what matters is where the page sends the browser.
import { test, expect, request, type APIRequestContext } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, profileIdFor } from "./helpers";
import { joinLinkExpiry, signJoinToken } from "../src/lib/joinLink";

const db = adminClient();
const MARKER = "E2E join-link";
const MIN = 60_000;
const SECRET = process.env.JOIN_LINK_SECRET ?? "";
let patientId: string;
let therapistId: string;
let anon: APIRequestContext;

test.skip(SECRET.length < 32, "JOIN_LINK_SECRET is not set for this run (the gate sets one)");

async function seed(slotMs: number, extra: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      slot_time: new Date(Math.floor(slotMs / MIN) * MIN).toISOString(),
      status: "confirmed",
      payment_status: "paid",
      duration_minutes: 30,
      visit_mode: "online",
      meet_link: `https://meet.google.com/e2e-join-link-${Date.now()}`,
      concern: MARKER,
      ...extra,
    })
    .select("id, slot_time, meet_link")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  return data as { id: string; slot_time: string; meet_link: string };
}

const linkFor = (a: { id: string; slot_time: string }) =>
  `${BASE}/j/${signJoinToken(a.id, joinLinkExpiry(Date.parse(a.slot_time), 30), SECRET)}`;

test.beforeAll(async () => {
  patientId = await profileIdFor(db, QA_EMAILS.patientB);
  therapistId = await profileIdFor(db, QA_EMAILS.therapistC);
  anon = await request.newContext();
});

test.beforeEach(async () => {
  await db.from("appointments").delete().eq("concern", MARKER);
});

test.afterAll(async () => {
  await db.from("appointments").delete().eq("concern", MARKER);
  await anon?.dispose();
});

test("JL-001: inside the join window the link goes straight to the call, signed out", async () => {
  const a = await seed(Date.now() + 5 * MIN);
  const res = await anon.get(linkFor(a), { maxRedirects: 0 });
  expect([303, 307, 308]).toContain(res.status());
  expect(res.headers()["location"]).toBe(a.meet_link);
});

test("JL-002: too early it says when the call opens, and nothing about the patient", async ({ page }) => {
  const a = await seed(Date.now() + 3 * 60 * MIN);
  await page.goto(linkFor(a));
  await expect(page.getByRole("heading", { name: /Your session starts at/ })).toBeVisible();
  await expect(page.getByText(/Your call opens at/)).toBeVisible();
  await expect(page.getByText(MARKER)).toHaveCount(0);
  await expect(page.getByText(/QA Patient|QA Therapist/)).toHaveCount(0);
});

test("JL-003: an unpaid, a cancelled or a forged link never reaches the call", async ({ page }) => {
  const unpaid = await seed(Date.now() + 5 * MIN, { payment_status: "pending" });
  const unpaidRes = await anon.get(linkFor(unpaid), { maxRedirects: 0 });
  expect(unpaidRes.status()).toBe(200);
  expect(await unpaidRes.text()).not.toContain(unpaid.meet_link);
  await db.from("appointments").delete().eq("id", unpaid.id);

  const cancelled = await seed(Date.now() + 5 * MIN, { status: "cancelled" });
  await page.goto(linkFor(cancelled));
  await expect(page.getByRole("heading", { name: "This link has closed" })).toBeVisible();

  const [body] = linkFor(cancelled).split("/j/")[1].split(".");
  await page.goto(`${BASE}/j/${body}.AAAA`);
  await expect(page.getByRole("heading", { name: "This link has closed" })).toBeVisible();
});
