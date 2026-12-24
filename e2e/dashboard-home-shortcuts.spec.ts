// Home's shortcuts into booking, Chat to book, and the therapist's Today list.
//
// The choices are unit-tested where they live (src/lib/patientHomeCards.test.ts,
// src/lib/chatToBook.test.ts, src/lib/therapistToday.test.ts). What needs a
// server and a browser is that the real loaders feed them: a patient with
// nothing booked is offered their first session, a patient with a past session
// is offered the same care again with the same physiotherapist, Chat to book
// ends on a link into the real wizard, and the therapist's Home lists today.
import { test, expect } from "@playwright/test";
import { currentTermsVersion } from "../src/lib/policyAcceptance";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  insertPastFixtureAppointment,
  profileIdFor,
  waitForSplashToClear,
} from "./helpers";

const db = adminClient();
const HOUR = 3_600_000;

let fresh: { id: string; email: string; name: string };
let returning: { id: string; email: string; name: string };
let booked: { id: string; email: string; name: string };
let category: { id: string; title: string };
/** How Chat to book's link names the category: its readable slug, or its id
 *  on a database without the slug column yet (serviceOptions.ts). */
let categoryLinkKey: string;
let pastSessionId: string;

test.beforeAll(async () => {
  fresh = await createFixtureAccount("home shortcuts fresh");
  returning = await createFixtureAccount("home shortcuts returning");
  booked = await createFixtureAccount("home shortcuts booked");
  const { data: cats, error: catError } = await db
    .from("treatment_categories")
    .select("id, title")
    .eq("active", true)
    .order("title")
    .limit(1);
  if (catError || !cats?.[0]) throw new Error(`no active category to book: ${catError?.message ?? "none"}`);
  category = cats[0];
  // Its own read, as the dashboard's is, so a missing column leaves the id.
  const { data: slugRow } = await db.from("treatment_categories").select("slug").eq("id", category.id).maybeSingle();
  categoryLinkKey = (slugRow as { slug?: string | null } | null)?.slug || category.id;
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const slot = new Date(Date.now() - 50 * HOUR);
  slot.setMinutes(0, 0, 0);
  const { data: past, error } = await db.from("appointments").insert({
    patient_id: returning.id,
    therapist_id: therapistId,
    category_id: category.id,
    slot_time: slot.toISOString(),
    status: "confirmed",
    payment_status: "paid",
    paid_at: new Date(slot.getTime() - 72 * HOUR).toISOString(),
    amount_paid_paise: 120000,
    visit_mode: "online",
    duration_minutes: 30,
    concern: "E2E home shortcuts",
  }).select("id").single();
  if (error || !past) throw new Error(`could not seed the past session: ${error?.message ?? "no row"}`);
  pastSessionId = past.id as string;
  const { error: aheadError } = await db.from("appointments").insert({
    patient_id: booked.id,
    therapist_id: therapistId,
    // No category: a session Home cannot offer again (no "Need another
    // session?" card), the one case that used to say "your first".
    slot_time: new Date(slot.getTime() + 98 * HOUR).toISOString(),
    status: "confirmed",
    payment_status: "paid",
    paid_at: new Date().toISOString(),
    amount_paid_paise: 120000,
    visit_mode: "online",
    duration_minutes: 30,
    concern: "E2E home shortcuts ahead",
  });
  if (aheadError) throw new Error(`could not seed the booked session: ${aheadError.message}`);
});

test.afterAll(async () => {
  await deleteFixtureAccount(fresh?.id);
  await deleteFixtureAccount(returning?.id);
  await deleteFixtureAccount(booked?.id);
});

test("HS-001: nothing booked yet -- Home offers the first session and Chat to book", async ({ page }) => {
  test.setTimeout(90_000);
  await page.context().addCookies(await browserCookiesFor(fresh.email));
  await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  await expect(page.getByRole("heading", { name: "Book your first session" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: /Chat to book/ }).first()).toBeVisible();
  await expect(page.getByText("Same again?")).toHaveCount(0);
  // One booking button on the page itself, and no list of links the phone
  // bar and the sidebar already hold.
  await expect(page.getByRole("main").locator('a[href^="/book"]').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Quick actions" })).toHaveCount(0);
  // Nothing has happened yet, so nothing says that nothing has happened.
  await expect(page.getByRole("heading", { name: "What's happening" })).toHaveCount(0);
  await expect(page.getByTestId("home-progress")).toHaveCount(0);
});

test("HS-009: a first session already booked -- Home shows it, not Book your first session", async ({ page }) => {
  test.setTimeout(90_000);
  await page.context().addCookies(await browserCookiesFor(booked.email));
  await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  await expect(page.getByRole("link", { name: /Book another/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Book your first session")).toHaveCount(0);
});

test("HS-002: a past session -- Home offers the same care with the same physiotherapist", async ({ page }) => {
  test.setTimeout(90_000);
  await page.context().addCookies(await browserCookiesFor(returning.email));
  await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const card = page.getByRole("region", { name: category.title });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toContainText("Same again?");
  // That session was never marked completed, so it is not counted as done.
  await expect(page.getByTestId("home-progress")).toHaveCount(0);
  const book = card.getByRole("link", { name: "Another time" });
  await expect(book).toHaveAttribute("href", new RegExp(`^/book\\?from=dashboard&category=${category.id}&therapist=[^&]+$`));
  // Same day and time: the last slot rides along, and the wizard opens on
  // the same weekday and hour with the time already chosen.
  const same = card.getByRole("link", { name: "Same day and time" });
  await expect(same).toHaveAttribute("href", new RegExp(`^/book\\?from=dashboard&category=${category.id}&therapist=[^&]+&again=[^&]+(&lang=[^&]+)?&go=pay$`));
  await same.click();
  await expect(page).toHaveURL(/\/book\?.*again=/, { timeout: 30_000 });
  // The hour itself is chosen only when the roster has someone free then
  // (the wizard clears one nobody can take), so this checks the picker opened.
  await expect(page.getByRole("radiogroup", { name: /Available times|^Time$/ })).toBeVisible({ timeout: 30_000 });
});

test("HS-008: consent given on an earlier booking of this service is not asked again", async ({ page, request }) => {
  test.setTimeout(120_000);
  const url = `${BASE}/api/appointments/consent-on-file?categoryId=${category.id}`;
  // Signed out: we cannot check, which is not "no" (401).
  expect((await request.get(url, { headers: { cookie: "" } })).status()).toBe(401);
  const cookie = await cookieHeaderFor(returning.email);
  expect((await request.get(`${BASE}/api/appointments/consent-on-file`, { headers: { cookie } })).status()).toBe(400);
  // Nothing on file yet: the past session was booked before this existed.
  let res = await request.get(url, { headers: { cookie } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ onFile: false });

  const { error } = await db.from("policy_acceptances").insert({
    user_id: returning.id,
    document: "telehealth_consent",
    version: currentTermsVersion(),
    context: "booking",
    appointment_id: pastSessionId,
  });
  if (error) throw new Error(`could not record the earlier consent: ${error.message}`);
  res = await request.get(url, { headers: { cookie } });
  expect(await res.json()).toEqual({ onFile: true });
  // An agreement for an older terms date does not carry (unit-tested in
  // policyAcceptance.test.ts), nor one for another service.
  res = await request.get(`${BASE}/api/appointments/consent-on-file?categoryId=00000000-0000-4000-8000-000000000000`, { headers: { cookie } });
  expect(await res.json()).toEqual({ onFile: false });

  // From Home, "Same day and time" goes straight to the pay screen when the
  // hour is still open and a language is set; otherwise it stops on Step 1
  // with what is left to answer. Either way the consent box never returns.
  await page.context().addCookies(await browserCookiesFor(returning.email));
  await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const card = page.getByRole("region", { name: category.title });
  await card.getByRole("link", { name: "Same day and time" }).click();
  const payScreen = page.getByTestId("summary-for");
  const stepOne = page.getByRole("radiogroup", { name: /Available times|^Time$/ });
  await expect(payScreen.or(stepOne)).toBeVisible({ timeout: 60_000 });
  // The jump to the pay screen waits for the open hours; give it the chance.
  await payScreen.waitFor({ timeout: 15_000 }).catch(() => {});
  if (!(await payScreen.isVisible())) {
    // Stopped on Step 1 (the hour was taken or no language was set): answer
    // it. Choosing can itself complete the jump, so take whichever comes.
    if ((await stepOne.getByRole("radio", { checked: true }).count()) === 0) {
      await stepOne.getByRole("radio").first().click();
    }
    const lang = page.getByRole("radiogroup", { name: "Language" });
    if ((await lang.count()) > 0 && (await lang.getByRole("radio", { checked: true }).count()) === 0) {
      await lang.getByRole("radio").first().click();
    }
    const cont = page.getByRole("button", { name: /Continue to your details/ });
    await expect(payScreen.or(cont)).toBeVisible({ timeout: 30_000 });
    if (!(await payScreen.isVisible())) await cont.click();
  }
  await expect(payScreen).toBeVisible({ timeout: 30_000 });
  await expect(payScreen).toHaveText("You");
  await expect(page.getByRole("button", { name: /^(Request Booking|Pay .* Now|Confirm booking)/ })).toBeVisible();
  await expect(page.locator("#bw-consent")).toHaveCount(0);
});

test("HS-003: Chat to book ends on a link into the real booking wizard", async ({ page }) => {
  test.setTimeout(90_000);
  await page.context().addCookies(await browserCookiesFor(fresh.email));
  await page.goto(`${BASE}/patient/dashboard/chat`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const care = page.getByRole("group", { name: "What do you need help with?" });
  await expect(care).toBeVisible({ timeout: 60_000 });
  await care.getByRole("button", { name: category.title }).click();
  // Only asked when this care can also be a home visit. The reply arrives
  // after a short typing beat, so wait for whichever comes next -- the
  // question or the link -- rather than checking once (`isVisible` does not
  // wait, whatever timeout it is given).
  const mode = page.getByRole("group", { name: "Video consultation or home visit?" });
  const pick = page.getByRole("link", { name: "Pick a time" });
  await expect(mode.or(pick)).toBeVisible({ timeout: 10_000 });
  if (await mode.isVisible()) {
    await mode.getByRole("button", { name: /Video consultation/ }).click();
  }
  await expect(pick).toBeVisible({ timeout: 10_000 });
  await expect(pick).toHaveAttribute("href", `/book?from=dashboard&category=${categoryLinkKey}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "e2e/screenshots/home-shortcuts/chat-to-book-phone.png" });
});

test("HS-004: the therapist's Home lists today", async ({ page }) => {
  test.setTimeout(90_000);
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  await page.goto(`${BASE}/therapist/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const today = page.getByRole("region", { name: "Today" });
  await expect(today).toBeVisible({ timeout: 60_000 });
  await expect(today.getByRole("link", { name: "All sessions" })).toHaveAttribute("href", "/therapist/dashboard/sessions");
});

// What waits on a therapist is one card, said once, and each line in it goes
// to the place where the job is done.
test("HS-012: the therapist's To do card opens the notes still to write", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const patient = await createFixtureAccount("home todo patient");
  try {
    const tid = await profileIdFor(db, QA_EMAILS.therapistA);
    const id = await insertPastFixtureAppointment(
      db,
      { patient_id: patient.id, therapist_id: tid, status: "completed", payment_status: "paid", amount_paid_paise: 100000, concern: "e2e home todo" },
      { daysAgo: 2 }
    );
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
    await page.goto(`${BASE}/therapist/dashboard`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    const job = page.getByTestId("therapist-jobs").filter({ visible: true }).locator('[data-job="notes"]');
    await expect(job).toContainText(/session notes? to write/, { timeout: 60_000 });
    await expect(page.getByText("Quick actions")).toHaveCount(0);
    // Nothing in the feed asks for the same thing again.
    await expect(page.getByText("mark it complete")).toHaveCount(0);

    await job.getByRole("link").first().click();
    await expect(page).toHaveURL(/\/sessions\?show=notes/, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: /^To write/ })).toHaveAttribute("aria-pressed", "true", { timeout: 60_000 });

    // One session on its own, with a way back to the list.
    await page.goto(`${BASE}/therapist/dashboard/sessions?session=${id}`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    const card = page.locator("div.rounded-xl", { hasText: "e2e home todo" }).filter({ visible: true });
    await expect(card).toHaveCount(1, { timeout: 60_000 });
    // The note is the card's job; the rating waits behind a line.
    await expect(card.getByRole("button", { name: "Add session note" })).toBeVisible();
    await expect(card.getByRole("form", { name: "Rate this session" })).toBeHidden();
    await page.getByRole("button", { name: "All sessions" }).click();
    await expect(page.getByRole("button", { name: /^To write/ })).toBeVisible();
  } finally {
    await deleteFixtureAccount(patient.id);
  }
});

// Every tab opens with its answer (TabSummary). The summary's figures are
// unit-tested in src/lib/tabSummaries.test.ts; here, that each tab's real
// page renders one, on a phone, without pushing the page sideways.
const PATIENT_TABS: [string, string | null][] = [
  ["/patient/dashboard/sessions", "sessions-summary"],
  ["/patient/dashboard/payments", "payments-summary"],
  ["/patient/dashboard/health-profile", "progress-summary"],
  // My programme only summarises a programme that exists. This patient owns
  // none, and the tab says so instead of a title over a blank page.
  ["/patient/dashboard/packages", "programme-empty"],
  ["/patient/dashboard/profile", null],
];

test("HS-005: each patient tab opens with its answer", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies(await browserCookiesFor(returning.email));
  for (const [path, testId] of PATIENT_TABS) {
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    if (testId) await expect(page.getByTestId(testId).filter({ visible: true }), path).toBeVisible({ timeout: 60_000 });
    // The profile is a list of rows, each saying what is on file.
    else await expect(page.locator("details#personal-details, #personal-details").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways, `${path} scrolls sideways`).toBeLessThanOrEqual(1);
  }
  // The Sessions card counts the returning patient's past session as done
  // only once it is completed; it is confirmed and past, so it is Past, not
  // Upcoming, on both the card and the list (sessionBucket).
  await page.goto(`${BASE}/patient/dashboard/sessions`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const summary = page.getByTestId("sessions-summary").filter({ visible: true });
  await expect(summary).toContainText("Nothing coming up", { timeout: 60_000 });
  // The counts are on the list's tabs, once, and it opens where the session is.
  await expect(summary.locator("dl")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Past\s*1$/ })).toHaveAttribute("aria-pressed", "true");
});

test("HS-006: each therapist tab opens with its answer", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
  for (const [path, testId] of [
    // The next session's own card when there is one, or a line saying none.
    ["/therapist/dashboard/sessions", /^(therapist-sessions-summary|next-session)$/],
    ["/therapist/dashboard/availability", "availability-summary"],
    ["/therapist/dashboard/earnings", "earnings-summary"],
    ["/therapist/dashboard/health-profile", "patients-summary"],
  ] as const) {
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    await expect(page.getByTestId(testId).filter({ visible: true }), path).toBeVisible({ timeout: 60_000 });
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways, `${path} scrolls sideways`).toBeLessThanOrEqual(1);
  }
  await page.goto(`${BASE}/therapist/dashboard/profile`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  // The profile is a list of closed rows, each saying what is on file; a row
  // opens to read, and its fields come only after Edit.
  const row = page.locator("details#credentials").filter({ visible: true });
  await expect(row).not.toHaveAttribute("open", "", { timeout: 60_000 });
  await row.locator("summary").click();
  await expect(row.getByText("Years of experience")).toBeVisible();
  await expect(row.getByRole("textbox")).toHaveCount(0);
  await row.getByRole("button", { name: "Edit" }).click();
  await expect(row.getByRole("textbox", { name: "Full name" })).toBeVisible();
  // Arriving from another page at one part of the profile opens its row.
  await page.goto(`${BASE}/therapist/dashboard/earnings`, { waitUntil: "domcontentloaded" });
  await page.goto(`${BASE}/therapist/dashboard/profile#account-security`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  await expect(page.locator("details#account-security").filter({ visible: true })).toHaveAttribute("open", "", { timeout: 60_000 });
});

// A new patient has no Sessions entry. The phone bar used to be Home, Book,
// My progress, More: four slots, so the raised Book button sat second of
// four and its label lower than the others. Now a stand-in fills the gap,
// Book is in the exact middle of five, and every label starts on one line.
test("HS-007: a new patient's phone tab bar keeps Book in the middle, labels in line", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.context().addCookies(await browserCookiesFor(fresh.email));
  await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const bar = page.locator("[data-tabbar]").filter({ visible: true });
  await expect(bar).toBeVisible({ timeout: 60_000 });
  const entries = bar.locator(":scope > a, :scope > button");
  await expect(entries).toHaveCount(5);
  const book = bar.getByRole("link", { name: "Book a Session" });
  const [barBox, bookBox] = [await bar.boundingBox(), await book.boundingBox()];
  expect(Math.abs(bookBox!.x + bookBox!.width / 2 - (barBox!.x + barBox!.width / 2))).toBeLessThanOrEqual(1);
  // Every label's first line starts at the same height.
  const tops = await entries.evaluateAll((els) =>
    els.map((el) => Math.round(el.querySelector("[data-tab-label]")!.getBoundingClientRect().top))
  );
  expect(new Set(tops).size, `label tops ${tops.join(",")}`).toBe(1);
});

test("HS-010: with a session booked, it leads Sessions, empty tabs point to it, and rows open", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies(await browserCookiesFor(booked.email));

  // Sessions: the next one is the first card, marked, and no summary repeats it.
  await page.goto(`${BASE}/patient/dashboard/sessions`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  await expect(page.getByTestId("next-session").filter({ visible: true })).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId("sessions-summary")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Book another" }).filter({ visible: true })).toHaveCount(1);
  // Nothing was cancelled, so there is no empty tab for it.
  await expect(page.getByRole("button", { name: /^Cancelled/ })).toHaveCount(0);

  // An empty tab sends them to the session they have, never to another empty tab.
  for (const [path, testId] of [["packages", "programme-empty"], ["suggested", "recommendations-empty"]]) {
    await page.goto(`${BASE}/patient/dashboard/${path}`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    const card = page.getByTestId(testId).filter({ visible: true });
    await expect(card.getByRole("link", { name: "See your session" })).toHaveAttribute("href", "/patient/dashboard/sessions", { timeout: 60_000 });
  }

  // Payments: one line each, details on a tap.
  await page.goto(`${BASE}/patient/dashboard/payments`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const receipt = page.getByTestId("receipt-row").filter({ visible: true });
  await expect(receipt).toHaveCount(1, { timeout: 60_000 });
  await expect(receipt).toContainText("Paid");
  await expect(async () => {
    await receipt.click();
    await expect(page.getByRole("dialog")).toContainText("Session time", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  // Profile: read first; the fields come with Edit.
  await page.goto(`${BASE}/patient/dashboard/profile#personal-details`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page);
  const personal = page.locator("#personal-details").filter({ visible: true }).first();
  await expect(personal.getByRole("button", { name: "Edit" })).toBeVisible({ timeout: 60_000 });
  await expect(personal.getByLabel("Full name")).toHaveCount(0);
  await expect(async () => {
    await personal.getByRole("button", { name: "Edit" }).click({ timeout: 2_000 });
    await expect(personal.getByLabel("Full name")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});

test("HS-011: sessions already paid for are said once, with one button, and Home never sells another first", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = await createFixtureAccount("home shortcuts owner");
  const madePackages: { table: "treatment_category_packages" | "home_visit_packages"; id: string }[] = [];
  const seedPackage = async (table: (typeof madePackages)[number]["table"], row: Record<string, unknown>) => {
    const { data, error } = await db.from(table).insert(row).select("id").single();
    if (error || !data) throw new Error(`could not seed ${table}: ${error?.message ?? "no row"}`);
    madePackages.push({ table, id: data.id as string });
    return data.id as string;
  };
  try {
    const paidAt = new Date().toISOString();
    const visitPackage = await seedPackage("home_visit_packages", {
      title: "E2E home shortcuts visits", visit_count: 3, price_paise: 300000, active: false,
    });
    const { error: visitError } = await db.from("home_visit_package_purchases").insert({
      patient_id: owner.id, package_id: visitPackage, visit_count: 3, visits_used: 1, amount_paid_paise: 300000,
      travel_fee_paise: 0, payment_mode: "prepaid", payment_status: "paid", status: "active", paid_at: paidAt,
    });
    if (visitError) throw new Error(`could not seed the visits: ${visitError.message}`);

    // Only home visits left: Home offers those, not a new booking.
    await page.context().addCookies(await browserCookiesFor(owner.email));
    await page.goto(`${BASE}/patient/dashboard`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    const home = page.getByTestId("home-booking").filter({ visible: true });
    await expect(home.getByRole("heading", { name: "2 home visits left to book" })).toBeVisible({ timeout: 60_000 });
    await expect(home.getByRole("link", { name: "Book your next visit" })).toHaveAttribute("href", "/patient/dashboard/packages#your-packages");
    await expect(home.locator('a[href="/book?from=dashboard"]')).toHaveCount(0);

    const onlinePackage = await seedPackage("treatment_category_packages", {
      category_id: category.id, title: "E2E home shortcuts programme", session_count: 5, price_paise: 500000, active: false, recommendable: false,
    });
    const { error: onlineError } = await db.from("patient_package_purchases").insert({
      patient_id: owner.id, package_id: onlinePackage, category_id: category.id, session_count: 5, amount_paid_paise: 500000,
      payment_status: "paid", paid_at: paidAt,
    });
    if (onlineError) throw new Error(`could not seed the programme: ${onlineError.message}`);

    // A programme: its count is on Home's card and nowhere else on the page.
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    await expect(home.getByText("5 paid sessions left to book")).toBeVisible({ timeout: 60_000 });
    // By the name My programme gives it.
    await expect(home.getByRole("heading", { name: "E2E home shortcuts programme" })).toBeVisible();
    await expect(page.locator("main").getByText(/left to book|still to book/).filter({ visible: true })).toHaveCount(1);

    // My programme: a card each, each count and each booking button once.
    await page.goto(`${BASE}/patient/dashboard/packages`, { waitUntil: "domcontentloaded" });
    await waitForSplashToClear(page);
    const main = page.locator("main");
    await expect(page.getByTestId("owned-programme").filter({ visible: true })).toHaveCount(2, { timeout: 60_000 });
    await expect(main.getByText("E2E home shortcuts programme", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(main.getByText("5 sessions left to book").filter({ visible: true })).toHaveCount(1);
    await expect(main.getByText("2 visits left to book").filter({ visible: true })).toHaveCount(1);
    await expect(main.getByRole("button", { name: "Book your next session" })).toHaveCount(1);
    await expect(main.getByRole("button", { name: "Book your next visit" })).toHaveCount(1);
  } finally {
    await db.from("patient_package_purchases").delete().eq("patient_id", owner.id);
    await db.from("home_visit_package_purchases").delete().eq("patient_id", owner.id);
    for (const made of madePackages) await db.from(made.table).delete().eq("id", made.id);
    await deleteFixtureAccount(owner.id);
  }
});
