// A Risk signal is a case a person can understand, fix and see closed.
//
// The screen used to show a detector's one-line summary over a block of raw
// JSON ids, and a signal stayed open after its cause was fixed until somebody
// typed a note. Now a session's signals read as one case in plain words, with
// links to the screens that own each fix, and the sweep closes the case
// itself once the session is put right (src/lib/riskCases.ts,
// src/lib/riskAutoResolve.ts).
//
// Writes risk_reviews rows, which are append-only by trigger and so can never
// be removed -- the signal they hang off cannot be deleted either. Disposable
// stack only.
import { test, expect } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  assertDisposableStack,
  browserCookiesFor,
  cookieHeaderFor,
  profileIdFor,
} from "./helpers";
import { resolveFixedSignals } from "../src/lib/riskAutoResolve";
import { caseHref } from "../src/lib/riskCases";

// Each test builds on the one before: the case is explained, then fixed.
test.describe.configure({ mode: "serial" });

const db = adminClient();
let appointmentId = "";
let sessionCode = "";
let patientId = "";
let signalId = "";

test.beforeAll(async () => {
  assertDisposableStack("risk-cases writes append-only risk reviews");
  patientId = await profileIdFor(db, QA_EMAILS.patientA);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const { data: appt, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      therapist_id: therapistId,
      slot_time: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      completed_at: new Date(Date.now() - 3 * 86_400_000 + 3_600_000).toISOString(),
      status: "completed",
      payment_status: "unpaid",
      visit_mode: "online",
      notes: "e2e-risk-case",
    })
    .select("id, session_code")
    .single();
  if (error || !appt) throw new Error(`could not seed the session: ${error?.message}`);
  appointmentId = appt.id;
  sessionCode = appt.session_code ?? "";

  const { data: signal, error: signalError } = await db
    .from("risk_signals")
    .insert({
      rule_key: "completion_without_payment",
      subject_kind: "appointment",
      subject_id: appointmentId,
      severity: "high",
      summary: `Session ${sessionCode} was completed with no payment behind it.`,
      evidence: { appointmentId },
    })
    .select("id")
    .single();
  if (signalError || !signal) throw new Error(`could not seed the signal: ${signalError?.message}`);
  signalId = signal.id;
});

test.afterAll(async () => {
  // The signal and its reviews stay (append-only); the session goes, marked
  // paid first so no other spec's System Health read sees it as unbacked.
  if (appointmentId) {
    await db.from("appointments").update({ payment_status: "paid" }).eq("id", appointmentId);
    await db.from("appointments").delete().eq("id", appointmentId);
  }
});

async function openCase(browser: import("@playwright/test").Browser) {
  const ctx = await browser.newContext();
  await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  const page = await ctx.newPage();
  await page.goto(`${BASE}${caseHref(appointmentId)}`);
  await expect(page.getByText("Risk signals").filter({ visible: true }).first()).toBeVisible({
    timeout: 60_000,
  });
  return { ctx, page };
}

test("RSK-004: a case says what happened and links to where it is fixed", async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, page } = await openCase(browser);
  const card = page.getByRole("article", { name: sessionCode });
  await expect(card).toBeVisible();
  await expect(card.getByText("Completed, but nothing pays for it")).toBeVisible();
  await expect(card.getByText(/no programme, no cash, not on pay-later/)).toBeVisible();
  await expect(card.getByText("Why it matters:")).toBeVisible();
  // No raw evidence JSON on the card.
  await expect(card.getByText(`"appointmentId"`)).toHaveCount(0);

  const session = card.getByRole("link", { name: /Open the session/ });
  await expect(session).toHaveAttribute("href", new RegExp(`section=sessions.*view=session(%3A|:)${sessionCode}`));
  await expect(card.getByRole("link", { name: /Record a cash payment/ })).toHaveAttribute(
    "href",
    `/admin/dashboard/patients/${patientId}`
  );
  await ctx.close();
});

test("RSK-005: a case closes itself once the session is paid, saying why", async ({ browser }) => {
  test.setTimeout(120_000);
  // Still unpaid: the re-check leaves it open.
  await resolveFixedSignals(db);
  const before = await db.from("risk_signals").select("status").eq("id", signalId).single();
  expect(before.data?.status).toBe("open");

  await db.from("appointments").update({ payment_status: "paid" }).eq("id", appointmentId);
  await resolveFixedSignals(db);

  const after = await db.from("risk_signals").select("status").eq("id", signalId).single();
  expect(after.data?.status).toBe("resolved");
  const { data: reviews } = await db
    .from("risk_reviews")
    .select("reviewer_id, outcome, note")
    .eq("signal_id", signalId);
  expect(reviews).toEqual([
    {
      reviewer_id: null,
      outcome: "resolved",
      note: "Resolved automatically: It now has a payment recorded.",
    },
  ]);

  const { ctx, page } = await openCase(browser);
  const card = page.getByRole("article", { name: sessionCode });
  await expect(card).toBeVisible();
  await expect(card.getByText("Automatic check")).toBeVisible();
  await expect(card.getByText(/Resolved automatically: It now has a payment recorded/)).toBeVisible();
  // A closed case offers no close form.
  await expect(card.getByRole("button", { name: "Record what you found" })).toHaveCount(0);
  await ctx.close();
});

test("RSK-006: closing by hand records the reason ahead of the note", async ({ request }) => {
  const { data: signal } = await db
    .from("risk_signals")
    .insert({
      // A rule the sweep never closes by itself, so a sweep started by
      // another spec's render cannot close it under this test.
      rule_key: "cash_variance",
      subject_kind: "appointment",
      subject_id: appointmentId,
      severity: "medium",
      summary: `Session ${sessionCode} recorded cash that does not match its price.`,
      evidence: { appointmentId },
    })
    .select("id")
    .single();
  const headers = { cookie: await cookieHeaderFor(QA_EMAILS.admin), "content-type": "application/json" };

  const unknown = await request.post(`${BASE}/api/admin/review-risk-signal`, {
    headers,
    data: { signalId: signal!.id, reason: "because", note: "A long enough note." },
  });
  expect(unknown.status()).toBe(400);

  const res = await request.post(`${BASE}/api/admin/review-risk-signal`, {
    headers,
    data: { signalId: signal!.id, reason: "test_data", note: "Seeded by the risk-cases spec." },
  });
  expect(res.status()).toBe(200);
  const { data: review } = await db
    .from("risk_reviews")
    .select("outcome, note")
    .eq("signal_id", signal!.id)
    .single();
  expect(review).toEqual({ outcome: "dismissed", note: "Test or setup data: Seeded by the risk-cases spec." });

  // Closed is closed: a second conclusion is refused, not appended.
  const again = await request.post(`${BASE}/api/admin/review-risk-signal`, {
    headers,
    data: { signalId: signal!.id, reason: "fixed", note: "Trying to close it twice." },
  });
  expect(again.status()).toBe(409);
});

test("RSK-007: a pattern rule about a person explains itself too", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { data: signal, error } = await db
    .from("risk_signals")
    .insert({
      rule_key: "pay_later_aged",
      subject_kind: "patient",
      subject_id: patientId,
      severity: "medium",
      summary: "A trusted patient has owed Rs 1,500 across 2 sessions for 40 days.",
      evidence: { patientId, owedPaise: 150000, oldestAgeDays: 40, thresholdDays: 30, appointmentIds: ["x", "y"] },
    })
    .select("id")
    .single();
  // A patient can already hold an open one from the real detector; that one
  // explains itself the same way.
  if (error && !/duplicate key/.test(error.message)) throw new Error(error.message);

  const ctx = await browser.newContext();
  await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  const page = await ctx.newPage();
  await page.goto(`${BASE}${caseHref(patientId)}`);
  const card = page.getByRole("article").filter({ hasText: "A pay-later balance has gone unpaid for a while" });
  await expect(card).toBeVisible({ timeout: 90_000 });
  await expect(card.getByText(/The clinic calls a balance worth chasing after/)).toBeVisible();
  await expect(card.getByRole("link", { name: /See everyone who owes/ })).toHaveAttribute("href", /section=money&tab=owing/);
  await ctx.close();

  if (signal) {
    const res = await request.post(`${BASE}/api/admin/review-risk-signal`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.admin), "content-type": "application/json" },
      data: { signalId: signal.id, reason: "test_data", note: "Seeded by the risk-cases spec." },
    });
    expect(res.status()).toBe(200);
  }
});
