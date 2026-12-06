// Therapist-suggested sessions, end to end.
//
// The feature's whole reason for existing is that a suggestion is *not* a
// booking: nothing is scheduled and no package session is spent until the
// patient accepts. Most of this suite exists to prove that stays true under
// the conditions that normally break it -- the same request arriving twice,
// two people answering at once, a connection that drops mid-request, and a
// slot that goes stale while someone is looking at it.
import {
  test,
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  openTherapistHour,
  profileIdFor,
} from "./helpers";

const CATEGORY_TITLE = "QA Suggestion Programme";
const PACKAGE_TITLE = "QA Suggestion Package";

let categoryId = "";
let packageId = "";
let therapistId = "";
let patientId = "";
// One request context per identity, each with its own cookie jar.
//
// Not the shared `request` fixture with a cookie header per call: that
// fixture keeps a jar across tests, so a session set by an earlier call
// stays and the server reads *it* rather than the header -- which is how
// "patient B may not answer" quietly became "patient A answers their own
// suggestion" and returned 200. A context per person cannot mix them up.
let therapistCtx: APIRequestContext;
let therapistBCtx: APIRequestContext;
let patientCtx: APIRequestContext;
let patientBCtx: APIRequestContext;

async function contextFor(email: string): Promise<APIRequestContext> {
  return playwrightRequest.newContext({
    extraHTTPHeaders: { cookie: await cookieHeaderFor(email) },
  });
}

// Every suggested slot is unique across the whole file.
//
// Accepting a suggestion books a real appointment (unassigned now, waiting
// in the admin's queue with the QA therapist pre-picked), and the suggest
// route refuses a slot that therapist is already busy for. Tests that shared
// a slot with an earlier assigned one got a 409 and no suggestion id, then
// failed later on a 400 that had nothing to do with what they were
// asserting. A counter costs nothing and removes the coupling.
let slotCursor = 3;
function nextSlot(): string {
  slotCursor += 1;
  return slotInDays(slotCursor);
}

/** A slot comfortably outside the 12-hour booking lead time. */
function slotInDays(days: number, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function freshPurchase(admin: SupabaseClient, sessionCount = 4) {
  const { data } = await admin
    .from("patient_package_purchases")
    .insert({
      patient_id: patientId,
      package_id: packageId,
      category_id: categoryId,
      session_count: sessionCount,
      sessions_used: 0,
      amount_paid_paise: 400000,
      payment_status: "paid",
      status: "active",
      locked_therapist_id: therapistId,
      expires_at: slotInDays(120),
    })
    .select("id")
    .single();
  return data?.id as string;
}

// A note unique to one test, used to find that test's own card on a
// dashboard that may be showing several.
function uniqueNote(testId: string): string {
  return `${testId} ${Date.now().toString(36)}`;
}

/**
 * The suggestion card carrying `note`.
 *
 * .last() of the filtered divs is the innermost element containing the note
 * -- the card itself rather than one of its ancestors -- which keeps the
 * button and status assertions inside this test's own card.
 */
function cardFor(page: Page, note: string) {
  return page.locator("div").filter({ hasText: note }).last();
}

// A therapist may only suggest a time inside their own working hours (the
// suggest route runs the admin assign's roster check up front, because an
// accepted suggestion goes to the admin's queue with them pre-picked). The QA
// therapist has no weekly schedule, so each suggested hour is opened as a
// one-off exception first and closed again in afterAll.
const closeHours: Array<() => Promise<void>> = [];
async function openHourFor(slotTime: unknown) {
  if (typeof slotTime !== "string" || Number.isNaN(new Date(slotTime).getTime())) return;
  closeHours.push(await openTherapistHour(adminClient(), therapistId, slotTime));
}

async function suggest(body: Record<string, unknown>, as: APIRequestContext = therapistCtx) {
  await openHourFor(body.slotTime);
  return as.post(`${BASE}/api/therapist/suggest-session`, { data: body });
}

async function respond(body: Record<string, unknown>, as: APIRequestContext = patientCtx) {
  return as.post(`${BASE}/api/patient/respond-suggestion`, { data: body });
}

test.describe("Therapist-suggested sessions", () => {
  test.beforeAll(async () => {
    const admin = adminClient();
    therapistId = await profileIdFor(admin, QA_EMAILS.therapistA);
    patientId = await profileIdFor(admin, QA_EMAILS.patientA);
    therapistCtx = await contextFor(QA_EMAILS.therapistA);
    therapistBCtx = await contextFor(QA_EMAILS.therapistB);
    patientCtx = await contextFor(QA_EMAILS.patientA);
    patientBCtx = await contextFor(QA_EMAILS.patientB);

    const { data: category } = await admin
      .from("treatment_categories")
      .insert({
        title: CATEGORY_TITLE,
        points: [],
        price_paise: 120000,
        duration_minutes: 60,
        active: true,
      })
      .select("id")
      .single();
    categoryId = category?.id ?? "";

    const { data: pkg } = await admin
      .from("treatment_category_packages")
      .insert({
        category_id: categoryId,
        title: PACKAGE_TITLE,
        session_count: 4,
        price_paise: 400000,
        active: true,
        therapist_locked: true,
      })
      .select("id")
      .single();
    packageId = pkg?.id ?? "";

    expect(categoryId, "seeded category").not.toBe("");
    expect(packageId, "seeded package").not.toBe("");

    await admin
      .from("site_settings")
      .update({ therapist_suggestions_enabled: true })
      .not("id", "is", null);

    // Anything a previous run left behind. An aborted run never reaches its
    // afterAll, so its pending suggestions stay on the QA patient's
    // dashboard -- and a browser test that picks "the first card" would
    // then answer a stale one and assert against a purchase it never
    // touched. Purged here so each run starts from a known dashboard.
    const { data: stale } = await admin
      .from("session_suggestions")
      .select("purchase_id")
      .eq("patient_id", patientId);
    for (const row of stale ?? []) {
      await admin.from("appointments").delete().eq("package_purchase_id", row.purchase_id);
    }
    await admin.from("session_suggestions").delete().eq("patient_id", patientId);
    for (const row of stale ?? []) {
      await admin.from("patient_package_purchases").delete().eq("id", row.purchase_id);
    }

    // The patient dashboard opens a modal welcome tour for anyone who has
    // not seen it, and its backdrop covers the page -- every click in the
    // browser tests below lands on that instead of the card. Marking it seen
    // is what a returning patient's row looks like anyway; these tests are
    // about the suggestion, not about first-run onboarding.
    await admin
      .from("profiles")
      .update({ onboarding_seen_at: new Date().toISOString() })
      .eq("id", patientId);
  });

  test.afterAll(async () => {
    for (const ctx of [therapistCtx, therapistBCtx, patientCtx, patientBCtx]) {
      await ctx?.dispose();
    }
    for (const close of closeHours.splice(0)) await close();
    const admin = adminClient();
    // Purchases cascade their suggestions; appointments created by accepted
    // ones are removed first so nothing is left pointing at them.
    const { data: purchases } = await admin
      .from("patient_package_purchases")
      .select("id")
      .eq("package_id", packageId);
    for (const p of purchases ?? []) {
      await admin.from("appointments").delete().eq("package_purchase_id", p.id);
    }
    await admin.from("patient_package_purchases").delete().eq("package_id", packageId);
    if (packageId) await admin.from("treatment_category_packages").delete().eq("id", packageId);
    if (categoryId) await admin.from("treatment_categories").delete().eq("id", categoryId);
    await admin
      .from("site_settings")
      .update({ therapist_suggestions_enabled: false })
      .not("id", "is", null);
  });

  // ---------------------------------------------------------------- happy path

  test("SS-001: suggesting spends nothing; accepting is what books", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);

    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    expect(created.status()).toBe(200);
    const { suggestionId } = await created.json();

    // The claim this whole design rests on: a suggestion is not a claim.
    const { data: afterSuggest } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(afterSuggest?.sessions_used, "suggesting must not consume a session").toBe(0);
    const { count: apptCount } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    expect(apptCount, "suggesting must not create an appointment").toBe(0);

    const accepted = await respond({ suggestionId, answer: "accept" });
    expect(accepted.status()).toBe(200);
    const acceptedBody = await accepted.json();
    expect(acceptedBody.appointmentId).toBeTruthy();

    const { data: afterAccept } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(afterAccept?.sessions_used, "accepting claims exactly one session").toBe(1);
  });

  test("SS-002: declining leaves the package untouched", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();

    const declined = await respond({ suggestionId, answer: "decline" });
    expect(declined.status()).toBe(200);

    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(purchase?.sessions_used).toBe(0);
    const { count } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    expect(count).toBe(0);
  });

  // ------------------------------------------------------------ button spam

  test("SS-003: spamming Suggest creates exactly one pending suggestion", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);

    // One slot for all six: they are meant to be the same suggestion arriving
    // repeatedly. Fired together, not in sequence -- a sequential loop would
    // pass on a SELECT-then-INSERT check that a real double tap defeats.
    const sharedSlot = nextSlot();
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => suggest({ purchaseId, slotTime: sharedSlot }))
    );
    // Printed on failure: this case once failed under full-suite load with
    // "5 refusals expected, 4 received" and nothing saying what the sixth
    // was. It was a read inside the route failing and being reported as a
    // refusal of a different kind ("Forbidden", "no longer exists"); the
    // route now answers those with an explicit 503 instead.
    const statuses = responses.map((r) => r.status());
    const ok = statuses.filter((s) => s === 200);
    expect(ok, `exactly one suggestion should be created; statuses ${statuses.join(",")}`).toHaveLength(1);
    // Every other tap is refused without writing anything: a duplicate
    // (409), or -- under load -- a read the route could not complete (503,
    // which says so and writes nothing). Anything else is a wrong answer.
    const others = responses.filter((r) => r.status() !== 200);
    for (const r of others) {
      expect([409, 503], `unexpected status; all statuses ${statuses.join(",")}`).toContain(r.status());
      if (r.status() === 503) expect((await r.json()).retryable).toBe(true);
    }

    const { count } = await admin
      .from("session_suggestions")
      .select("id", { count: "exact", head: true })
      .eq("purchase_id", purchaseId)
      .eq("status", "pending");
    expect(count).toBe(1);
  });

  test("SS-004: spamming Accept books exactly one session", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => respond({ suggestionId, answer: "accept" }))
    );
    // Every one succeeds -- a repeated accept is the same intent, not an
    // error the patient should have to read.
    for (const r of responses) expect(r.status()).toBe(200);

    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(purchase?.sessions_used, "six taps must still spend one session").toBe(1);

    const { count } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    expect(count, "six taps must still book one appointment").toBe(1);
  });

  test("SS-005: accept and decline racing each other settle on one answer", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();

    await Promise.all([
      respond({ suggestionId, answer: "accept" }),
      respond({ suggestionId, answer: "decline" }),
    ]);

    const { data: row } = await admin
      .from("session_suggestions")
      .select("status, appointment_id")
      .eq("id", suggestionId)
      .single();
    expect(["accepted", "declined"]).toContain(row?.status);

    const { count } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    // Whichever won, the two states must agree: an appointment exists if and
    // only if the suggestion says accepted.
    expect(count).toBe(row?.status === "accepted" ? 1 : 0);
    if (row?.status === "accepted") expect(row.appointment_id).toBeTruthy();
  });

  test("SS-006: withdraw racing accept never leaves a session half-booked", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();

    await Promise.all([
      respond({ suggestionId, answer: "accept" }),
      therapistCtx.post(`${BASE}/api/therapist/withdraw-suggestion`, {
        data: { suggestionId },
      }),
    ]);

    const { data: row } = await admin
      .from("session_suggestions")
      .select("status")
      .eq("id", suggestionId)
      .single();
    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(purchase?.sessions_used).toBe(row?.status === "accepted" ? 1 : 0);
  });

  // ------------------------------------------------------- authorization

  test("SS-007: a therapist cannot suggest against someone else's programme", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const res = await suggest({ purchaseId, slotTime: nextSlot() }, therapistBCtx);
    expect(res.status()).toBe(403);
  });

  test("SS-008: a patient cannot answer someone else's suggestion", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();

    const res = await respond({ suggestionId, answer: "accept" }, patientBCtx);
    expect(res.status()).toBe(403);
  });

  test("SS-009: a patient cannot suggest, and a therapist cannot answer", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);

    const asPatient = await suggest({ purchaseId, slotTime: nextSlot() }, patientCtx);
    expect(asPatient.status()).toBe(403);

    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();
    const asTherapist = await respond({ suggestionId, answer: "accept" }, therapistCtx);
    expect(asTherapist.status()).toBe(403);
  });

  test("SS-010: the admin switch refuses new suggestions", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    await admin
      .from("site_settings")
      .update({ therapist_suggestions_enabled: false })
      .not("id", "is", null);
    try {
      const res = await suggest({ purchaseId, slotTime: nextSlot() });
      expect(res.status()).toBe(403);
    } finally {
      await admin
        .from("site_settings")
        .update({ therapist_suggestions_enabled: true })
        .not("id", "is", null);
    }
  });

  // ------------------------------------------------------------ stale state

  test("SS-011: a slot inside the lead time is refused, at both ends", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);

    // Suggesting one is refused outright.
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const refused = await suggest({ purchaseId, slotTime: soon });
    expect(refused.status()).toBe(400);

    // And one that goes stale while the patient sits on it cannot be
    // accepted -- moved directly, since waiting out the lead time is not a
    // test.
    const created = await suggest({ purchaseId, slotTime: nextSlot() });
    const { suggestionId } = await created.json();
    await admin.from("session_suggestions").update({ slot_time: soon }).eq("id", suggestionId);

    const late = await respond({ suggestionId, answer: "accept" });
    expect(late.status()).toBe(409);

    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(purchase?.sessions_used, "a lapsed accept must spend nothing").toBe(0);

    // Still pending, not silently rewritten -- nothing sweeps these.
    const { data: row } = await admin
      .from("session_suggestions")
      .select("status")
      .eq("id", suggestionId)
      .single();
    expect(row?.status).toBe("pending");
  });

  test("SS-012: an exhausted or expired programme cannot be suggested against", async () => {
    const admin = adminClient();

    const exhausted = await freshPurchase(admin, 1);
    await admin
      .from("patient_package_purchases")
      .update({ sessions_used: 1 })
      .eq("id", exhausted);
    const noneLeft = await suggest({ purchaseId: exhausted, slotTime: nextSlot() });
    expect(noneLeft.status()).toBe(400);

    const expired = await freshPurchase(admin);
    await admin
      .from("patient_package_purchases")
      .update({ status: "expired" })
      .eq("id", expired);
    const gone = await suggest({ purchaseId: expired, slotTime: nextSlot() });
    expect(gone.status()).toBe(400);
  });

  test("SS-013: a slot after the programme expires is refused", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    await admin
      .from("patient_package_purchases")
      .update({ expires_at: slotInDays(2) })
      .eq("id", purchaseId);

    // Explicitly after the two-day expiry set above -- that relationship is
    // the assertion, so this one slot is not taken from the counter.
    const res = await suggest({ purchaseId, slotTime: slotInDays(10) });
    expect(res.status()).toBe(400);
  });

  test("SS-014: garbage input is rejected without touching anything", async () => {
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);

    for (const body of [
      {},
      { purchaseId },
      { purchaseId, slotTime: "not-a-date" },
      { purchaseId: "00000000-0000-4000-8000-000000000000", slotTime: nextSlot() },
      { purchaseId, slotTime: nextSlot(), note: "x".repeat(501) },
    ]) {
      const res = await suggest(body);
      expect(res.status(), `${JSON.stringify(body)} should be rejected`).toBeGreaterThanOrEqual(
        400
      );
    }

    const { count } = await admin
      .from("session_suggestions")
      .select("id", { count: "exact", head: true })
      .eq("purchase_id", purchaseId);
    expect(count, "no bad request should have created a row").toBe(0);
  });

  // ------------------------------------------------------------------- UI

  test("SS-015: the patient sees the card, accepts it, and the package advances", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const note = uniqueNote("SS-015");
    // Sent from the therapist's own context, never page.context().request:
    // that shares the browser's cookie jar, so the therapist's session would
    // be written into it and then mixed with the patient cookies injected
    // below -- Supabase chunks its auth cookie, so the two sets merge into
    // something unparseable and the proxy bounces the page to login.
    await suggest({ purchaseId, slotTime: nextSlot(), note });

    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    // Suggested Sessions, not Overview. A therapist's proposed time used to
    // render on the Overview alone, which made it invisible from every other
    // screen and gave it no history; it now lives on its own screen beside
    // the recommendations, which is where a patient looking for "what needs
    // me" finds both.
    await page.goto(`${BASE}/patient/dashboard/suggested`);
    // Scoped to this test's own card by its note, never .first(): the
    // dashboard can legitimately show more than one suggestion, and
    // "Booked" appears elsewhere on the page as a session status.
    const card = cardFor(page, note);
    await expect(card).toBeVisible({ timeout: 60_000 });

    await card.getByRole("button", { name: /Accept this time/i }).click();
    // The card disappears rather than settling on a confirmation: accepting
    // refreshes the dashboard, and the refreshed render no longer lists the
    // suggestion as pending, so the component unmounts. The durable evidence
    // is the card going away and the package advancing, asserted below.
    await expect(card).toHaveCount(0, { timeout: 60_000 });

    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(purchase?.sessions_used).toBe(1);
  });

  // Accept all (owner-approved UX change, Dec 2026): one tap books every
  // proposed time, each through the same route as its own Accept. A
  // programme holds one waiting suggestion at a time (a unique index), so
  // several waiting means several programmes.
  test("SS-020: Accept all books every proposed time in one tap", async ({ page }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const purchaseIds = [await freshPurchase(admin), await freshPurchase(admin)];
    const notes = [uniqueNote("SS-020 a"), uniqueNote("SS-020 b")];
    for (let i = 0; i < notes.length; i++) {
      const res = await suggest({ purchaseId: purchaseIds[i], slotTime: nextSlot(), note: notes[i] });
      expect(res.status(), await res.text()).toBe(200);
    }
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    await page.goto(`${BASE}/patient/dashboard/suggested`);
    await expect(cardFor(page, notes[0])).toBeVisible({ timeout: 60_000 });
    const bar = page.getByTestId("accept-all-suggestions");
    await bar.getByRole("button", { name: /^Accept all \d+$/ }).click();
    await expect(bar.getByRole("status")).toContainText("booked", { timeout: 60_000 });
    for (const note of notes) await expect(cardFor(page, note)).toHaveCount(0, { timeout: 60_000 });
    const { data: purchases } = await admin.from("patient_package_purchases").select("sessions_used").in("id", purchaseIds);
    expect((purchases ?? []).map((p) => p.sessions_used)).toEqual([1, 1]);
  });

  test("SS-016: a dropped connection leaves the card answerable, and retry books once", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const note = uniqueNote("SS-016");
    // Sent from the therapist's own context, never page.context().request:
    // that shares the browser's cookie jar, so the therapist's session would
    // be written into it and then mixed with the patient cookies injected
    // below -- Supabase chunks its auth cookie, so the two sets merge into
    // something unparseable and the proxy bounces the page to login.
    await suggest({ purchaseId, slotTime: nextSlot(), note });

    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    // Suggested Sessions, not Overview. A therapist's proposed time used to
    // render on the Overview alone, which made it invisible from every other
    // screen and gave it no history; it now lives on its own screen beside
    // the recommendations, which is where a patient looking for "what needs
    // me" finds both.
    await page.goto(`${BASE}/patient/dashboard/suggested`);
    const card = cardFor(page, note);
    const accept = card.getByRole("button", { name: /Accept this time/i });
    await expect(accept).toBeVisible({ timeout: 60_000 });

    // The first attempt never reaches the server.
    await page.route("**/api/patient/respond-suggestion", (route) => route.abort("failed"));
    await accept.click();
    await expect(card.getByText(/Couldn't reach the server/i)).toBeVisible({ timeout: 30_000 });
    // The card must still be answerable -- nothing was hidden optimistically.
    await expect(accept).toBeVisible();

    const { data: mid } = await admin
      .from("patient_package_purchases")
      .select("sessions_used")
      .eq("id", purchaseId)
      .single();
    expect(mid?.sessions_used, "a failed request must book nothing").toBe(0);

    // Connection returns; the retry books exactly one session.
    await page.unroute("**/api/patient/respond-suggestion");
    await accept.click();
    await expect(card).toHaveCount(0, { timeout: 60_000 });

    const { count } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    expect(count).toBe(1);
  });

  test("SS-017: a slow response cannot be double-submitted from the UI", async ({ page }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const note = uniqueNote("SS-017");
    // Sent from the therapist's own context, never page.context().request:
    // that shares the browser's cookie jar, so the therapist's session would
    // be written into it and then mixed with the patient cookies injected
    // below -- Supabase chunks its auth cookie, so the two sets merge into
    // something unparseable and the proxy bounces the page to login.
    await suggest({ purchaseId, slotTime: nextSlot(), note });

    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    // Suggested Sessions, not Overview. A therapist's proposed time used to
    // render on the Overview alone, which made it invisible from every other
    // screen and gave it no history; it now lives on its own screen beside
    // the recommendations, which is where a patient looking for "what needs
    // me" finds both.
    await page.goto(`${BASE}/patient/dashboard/suggested`);
    const card = cardFor(page, note);

    // Held long enough that a person would tap again, and counted at the
    // network so the assertion is about requests sent, not clicks handled.
    let sent = 0;
    await page.route("**/api/patient/respond-suggestion", async (route) => {
      sent += 1;
      await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });

    // The locator matches the busy label too. Matching only the idle label
    // would stop resolving the moment the button says "Booking…", so each
    // retry would wait for the previous request to *finish* and then fire a
    // legitimate second one -- measuring patience, not the double-tap guard.
    const accept = card.locator("button").filter({ hasText: /Accept this time|Booking…/ });
    await expect(accept).toBeVisible({ timeout: 60_000 });
    await accept.click();
    // Inside the held response, which is what a real double tap looks like.
    for (let i = 0; i < 4; i++) {
      await accept.click({ force: true, timeout: 250 }).catch(() => {});
    }
    await expect(card).toHaveCount(0, { timeout: 60_000 });

    expect(sent, "five taps should send one request").toBe(1);
    const { count } = await admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("package_purchase_id", purchaseId);
    expect(count).toBe(1);
  });

  test("SS-018: the therapist sees the waiting state and can withdraw it", async ({ page }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    // Sent from the therapist's own context, never page.context().request:
    // that shares the browser's cookie jar, so the therapist's session would
    // be written into it and then mixed with the patient cookies injected
    // below -- Supabase chunks its auth cookie, so the two sets merge into
    // something unparseable and the proxy bounces the page to login.
    await suggest({ purchaseId, slotTime: nextSlot() });

    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
    // My Patients, then its Programmes view. A therapist's programme list
    // used to be its own sidebar entry and is now a Patients/Programmes
    // toggle on the same screen -- the same rows arranged differently earns
    // a view switch, not a nav entry.
    await page.goto(`${BASE}/therapist/dashboard/health-profile`);
    await page.getByRole("button", { name: /^Programmes/ }).first().click();
    await expect(page.getByText("Waiting on the patient").first()).toBeVisible({
      timeout: 60_000,
    });

    await page.getByRole("button", { name: /Withdraw suggestion/i }).first().click();
    // Asserted in the database rather than by counting cards on screen: the
    // therapist may legitimately have other programmes waiting, so "no card
    // anywhere" is not the same claim as "this one is withdrawn".
    await expect(async () => {
      const { data: check } = await admin
        .from("session_suggestions")
        .select("status")
        .eq("purchase_id", purchaseId)
        .single();
      expect(check?.status).toBe("withdrawn");
    }).toPass({ timeout: 60_000 });

    const { data: row } = await admin
      .from("session_suggestions")
      .select("status")
      .eq("purchase_id", purchaseId)
      .single();
    expect(row?.status).toBe("withdrawn");
  });

  test("SS-019: a time outside the therapist's own working hours is refused up front", async () => {
    // An accepted suggestion goes to the admin's queue with this therapist
    // pre-picked, and the admin's assign refuses an hour they are not
    // working -- so the suggestion is refused here instead, before the
    // patient is asked anything. The hour is closed explicitly (a one-off
    // exception) so the test does not depend on the QA therapist's template.
    const admin = adminClient();
    const purchaseId = await freshPurchase(admin);
    const slot = nextSlot();
    const ist = new Date(new Date(slot).getTime() + 5.5 * 3_600_000);
    const date = ist.toISOString().slice(0, 10);
    const hour = ist.getUTCHours();
    await admin
      .from("therapist_availability_override")
      .upsert(
        { therapist_id: therapistId, date, hour, available: false, note: "e2e" },
        { onConflict: "therapist_id,date,hour" }
      );
    try {
      // Straight to the route, not suggest(): that helper opens the hour.
      const res = await therapistCtx.post(`${BASE}/api/therapist/suggest-session`, {
        data: { purchaseId, slotTime: slot },
      });
      expect(res.status()).toBe(409);
      const body = await res.json();
      expect(body.error).toMatch(/inside your own working hours/i);
      // The second sentence names the reason, which depends on the fixture's
      // roster (no weekly hours at all, or not working that hour).
      expect(body.error).toMatch(/You're not working|haven't filled in your working hours/);
      const { count } = await admin
        .from("session_suggestions")
        .select("id", { count: "exact", head: true })
        .eq("purchase_id", purchaseId);
      expect(count, "nothing was sent to the patient").toBe(0);
    } finally {
      await admin
        .from("therapist_availability_override")
        .delete()
        .eq("therapist_id", therapistId)
        .eq("date", date)
        .eq("hour", hour)
        .eq("note", "e2e");
    }
  });
});
