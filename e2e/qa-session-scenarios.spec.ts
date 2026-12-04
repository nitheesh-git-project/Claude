import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  adminClient,
  BASE,
  browserCookiesFor,
  chooseAnyServiceOnStepOne,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  openTherapistHour,
  profileIdFor,
  QA_EMAILS,
  settleNetwork,
  tickBookingAgreements,
  TEST_PASSWORD,
  waitForSplashToClear,
  wholeHourFromNow,
} from "./helpers";
import { capturedEvent, checkoutSignature, fakeGatewaySkipReason, gateway, postWebhook } from "./fakeGateway";
import { apiAs, createSessionOrder, insertBooking, paymentsForOrder, verifySession } from "./moneyFixtures";

/**
 * The rows of QA-Session-Scenarios that needed a browser zone, a phone, a slow
 * or failing picker, or a moved clock (docs/audit/QA-Session-Scenarios-Results.pdf).
 *
 *  - Picker rows (A2, A3, A9, A10) answer /api/appointments/open-hours
 *    themselves, so the roster does not have to be in a particular shape.
 *  - Zone rows (A11, K2) open /book in Playwright browser zones.
 *  - Phone rows (B24, B25) use a 360 px touch viewport.
 *
 * Nothing here writes to the database.
 */

const OPEN_HOURS = "**/api/appointments/open-hours**";

async function openBook(page: Page) {
  await page.goto(`${BASE}/book`);
  await waitForSplashToClear(page).catch(() => {});
  await settleNetwork(page);
}

test.describe("QA scenarios: the booking pickers", () => {
  test("QSS-A9 no weekly hours anywhere: every hour is offered and the label says Time", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route(OPEN_HOURS, (route) => route.fulfill({ json: { checked: false } }));
    await openBook(page);
    await expect(page.getByRole("radiogroup", { name: "Time", exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("radiogroup", { name: "Available times" })).toHaveCount(0);
    expect(await page.getByRole("radiogroup", { name: "Time", exact: true }).getByRole("radio").count()).toBeGreaterThan(0);
  });

  test("QSS-A10a a slow open-hours answer dims the calendar, then offers every hour", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route(OPEN_HOURS, async (route) => {
      await new Promise((r) => setTimeout(r, 15_000));
      await route.fulfill({ json: { checked: false } }).catch(() => {});
    });
    await page.goto(`${BASE}/book`);
    await waitForSplashToClear(page).catch(() => {});
    await expect(page.getByTestId("booking-hours-checking")).toBeVisible({ timeout: 30_000 });
    // After the 6 s wait it stops saying "checking" and fails open.
    await expect(page.getByTestId("booking-hours-checking")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("radiogroup", { name: "Time", exact: true })).toBeVisible({ timeout: 20_000 });
  });

  test("QSS-A10b a failing open-hours route fails open", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route(OPEN_HOURS, (route) => route.fulfill({ status: 500, body: "boom" }));
    await openBook(page);
    await expect(page.getByTestId("booking-hours-checking")).toHaveCount(0);
    await expect(page.getByRole("radiogroup", { name: "Time", exact: true })).toBeVisible({ timeout: 60_000 });
  });

  test("QSS-A2/A3 a changed date keeps the hour only where it is still offered", async ({ page }) => {
    test.setTimeout(150_000);
    // Day +3 and +4 offer 10:00; day +5 offers only 11:00.
    const ten = (d: number) => Date.parse(clinicSlot(d, 10));
    const eleven = (d: number) => Date.parse(clinicSlot(d, 11));
    await page.route(OPEN_HOURS, (route) =>
      route.fulfill({ json: { checked: true, open: [ten(3), ten(4), eleven(5)] } })
    );
    await openBook(page);
    const times = page.getByRole("radiogroup", { name: "Available times" });
    await expect(times).toBeVisible({ timeout: 60_000 });
    const dateButtons = page.getByRole("group").getByRole("button", { pressed: false }).filter({ hasNot: page.locator("[disabled]") });
    const enabled = page.locator('button[aria-pressed]:not([disabled])');
    await expect(enabled.first()).toBeVisible();
    const labels = await enabled.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
    expect(labels.length).toBeGreaterThanOrEqual(3);
    void dateButtons;
    // The first bookable date is day +3 (10:00 only). Pick 10:00.
    await enabled.nth(0).click();
    await times.getByRole("radio").first().click();
    await expect(times.getByRole("radio", { checked: true })).toHaveCount(1);
    // Day +4 also offers 10:00: the choice is kept (A2).
    await enabled.nth(1).click();
    await expect(times.getByRole("radio", { checked: true })).toHaveCount(1);
    // Day +5 offers only 11:00: the choice is cleared, not moved (A3).
    await enabled.nth(2).click();
    await expect(times.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(page.getByTestId("booking-continue-reason")).toHaveText("Pick a time to continue");
  });
});

/** Zones the clinic's patients can really be in, plus the awkward ones:
 *  half-hour offset, the far side of the date line, a DST zone. */
const ZONES = [
  "UTC",
  "Asia/Dubai",
  "America/Los_Angeles",
  "Pacific/Kiritimati", // UTC+14, ahead of the date line
  "Pacific/Pago_Pago", // UTC-11, behind it
  "Australia/Lord_Howe", // 30-minute DST
  "Asia/Kathmandu", // +5:45
];

async function bookInZone(browser: Browser, timezoneId: string) {
  const context = await browser.newContext({ timezoneId });
  const page = await context.newPage();
  await page.goto(`${BASE}/book`);
  await waitForSplashToClear(page).catch(() => {});
  await settleNetwork(page);
  return { context, page };
}

test.describe("QA scenarios: browsers in other zones", () => {
  for (const zone of ZONES) {
    test(`QSS-A11/K2 ${zone}: dates are bookable, hours are whole, both clocks shown`, async ({ browser }) => {
      test.setTimeout(150_000);
      const { context, page } = await bookInZone(browser, zone);
      try {
        const times = page.getByRole("radiogroup", { name: /^(Time|Available times)$/ });
        await expect(times).toBeVisible({ timeout: 60_000 });
        // Dates are not greyed out wholesale.
        expect(await page.locator('button[aria-pressed]:not([disabled])').count()).toBeGreaterThan(5);
        const radios = times.getByRole("radio");
        expect(await radios.count()).toBeGreaterThan(0);
        const first = (await radios.first().innerText()).trim();
        const off = zone !== "Asia/Kolkata";
        if (off) {
          expect(first, `${zone}: ${first}`).toMatch(/\(\d{1,2}:\d{2}\s?(am|pm)\s+IST\)/i);
          await expect(page.getByText(/The clinic works in India time \(IST\)/)).toBeVisible();
        }
        // Hours are whole on the browser's own clock ("4 PM - 5 PM") with the
        // clinic's clock beside them, however odd the offset (+5:45, +14, -11).
        const texts = await radios.allInnerTexts();
        for (const t of texts) {
          expect(t, `${zone}: ${t}`).toMatch(/^\d{1,2}\s?(AM|PM)\s?[–-]\s?\d{1,2}\s?(AM|PM)/i);
          if (off) expect(t, `${zone}: ${t}`).toMatch(/\(\d{1,2}:\d{2}\s?(am|pm)\s+IST\)/i);
        }
      } finally {
        await context.close();
      }
    });
  }
});

test.describe("QA scenarios: on a phone", () => {
  test("QSS-B24/B25 text is at least 16 px, targets 44 px+, and each step lands at its top", async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
    await context.addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}/book`);
      await waitForSplashToClear(page).catch(() => {});
      await chooseAnyServiceOnStepOne(page);
      // Inputs are 16 px or larger so iOS does not zoom on focus.
      // The staging-only debug bar (K5) is 12 px by design and is not on the live site.
      const small = await page
        .locator("input:visible, select:visible, textarea:visible")
        .evaluateAll((els) =>
          els
            .map((e) => ({ id: (e as HTMLElement).id || e.getAttribute("aria-label") || e.tagName, px: parseFloat(getComputedStyle(e).fontSize) }))
            .filter((x) => x.px < 16 && !/^(Jump to page|Simulate the current|Test as a visitor)/.test(x.id))
        );
      expect(small, JSON.stringify(small)).toEqual([]);
      const cont = page.getByRole("button", { name: /Continue to your details/ });
      const box = await cont.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      await cont.click();
      // Step 2 starts at the top, with its heading in view (B25).
      await expect(page.getByText("Step 2 of 3")).toBeInViewport({ timeout: 30_000 });
      expect(await page.evaluate(() => window.scrollY)).toBeLessThan(400);
      await tickBookingAgreements(page);
      const inputs = await page
        .locator("input:visible:not([type=checkbox]):not([type=radio]):not([type=datetime-local]), select:visible:not([aria-label='Jump to page']):not([aria-label^='Test as']), textarea:visible")
        .evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
      for (const px of inputs) expect(px).toBeGreaterThanOrEqual(16);
      await page.getByRole("button", { name: /Review Booking/ }).click();
      await expect(page.getByText("Step 3 of 3")).toBeInViewport({ timeout: 30_000 });
      expect(await page.evaluate(() => window.scrollY)).toBeLessThan(600);
      // The pay action is on screen without scrolling to the footer.
      await expect(page.getByRole("button", { name: /Request Booking|Pay .* Now/i })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe("QA scenarios: the debug bar", () => {
  test("QSS-K5 the debug bar is on in this (staging-style) run", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(`${BASE}/book`);
    await waitForSplashToClear(page).catch(() => {});
    await settleNetwork(page);
    // The bar carries the simulated clock; its storage key is how the specs move time.
    const has = await page.evaluate(() => {
      try {
        localStorage.setItem("debugNowOffsetMs", "0");
        return true;
      } catch {
        return false;
      }
    });
    expect(has).toBe(true);
    await expect(page.getByLabel("Simulate the current date and time")).toBeVisible({ timeout: 30_000 });
  });
});

// ---------------------------------------------------------------------------
// Rows driven through the routes and the database, on fixture patients that
// are removed afterwards. The QA therapists and admin are only read.
// ---------------------------------------------------------------------------

const db = adminClient();
const fixtureIds: string[] = [];
const undo: (() => Promise<void>)[] = [];
let hourCursor = 0;

async function fixturePatient(label: string) {
  const p = await createFixtureAccount(`qss ${label}`);
  fixtureIds.push(p.id);
  return { ...p, cookie: await cookieHeaderFor(p.email) };
}

/** A session at its own hour, far enough ahead for every rule. */
async function seedSession(patientId: string, extra: Record<string, unknown> = {}) {
  // A random day and hour: sessions that were completed leave append-only rows behind, so a fixed sequence would collide with an earlier run.
  const slot = clinicSlot(60 + Math.floor(Math.random() * 300), 7 + (hourCursor++ % 14));
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      slot_time: slot,
      timezone: "Asia/Kolkata",
      concern: "QSS fixture",
      duration_minutes: 60,
      status: "requested",
      payment_status: "unpaid",
      visit_mode: "online",
      ...extra,
    })
    .select("id, slot_time")
    .single();
  if (error) throw new Error(`could not seed a session: ${error.message}`);
  return { id: data!.id as string, slot: data!.slot_time as string };
}

async function call(cookie: string | null, method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
}

test.afterAll(async () => {
  for (const u of undo) await u().catch(() => {});
  for (const id of fixtureIds) await deleteFixtureAccount(id);
});

test.describe("QA scenarios: routes and rows", () => {
  test.describe.configure({ mode: "serial" });

  test("QSS-E6 a session being moved does not block its own hour in the picker", async () => {
    test.setTimeout(120_000);
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const p = await fixturePatient("e6");
    const mine = await seedSession(p.id, { status: "confirmed", payment_status: "paid", therapist_id: therapistId });
    undo.push(await openTherapistHour(db, therapistId, mine.slot));
    // On a stack whose roster is empty (the quality gate's fresh database) the
    // picker answers "not checked" for a named therapist, which would make this
    // case assert on nothing. Give the therapist that one weekly hour for the
    // case and take it away straight afterwards, only if it was added here: a
    // roster with any weekly hour is "in use", which would close every other
    // hour for the cases that follow.
    const ist = new Date(Date.parse(mine.slot) + 5.5 * 3_600_000);
    const weekly = { therapist_id: therapistId, day_of_week: ist.getUTCDay(), hour: ist.getUTCHours() };
    const { data: hadWeekly } = await db.from("therapist_availability_template").select("id").match(weekly).maybeSingle();
    if (!hadWeekly) {
      const { error: weeklyError } = await db.from("therapist_availability_template").insert(weekly);
      if (weeklyError) throw new Error(`could not add the weekly hour: ${weeklyError.message}`);
    }
    try {
      const from = new Date(mine.slot).toISOString().slice(0, 10);
      const without = await call(p.cookie, "GET", `/api/appointments/open-hours?from=${from}&days=2&therapistId=${therapistId}`);
      const withExclude = await call(p.cookie, "GET", `/api/appointments/open-hours?from=${from}&days=2&therapistId=${therapistId}&exclude=${mine.id}`);
      expect(without.status).toBe(200);
      expect(withExclude.status).toBe(200);
      const at = Date.parse(mine.slot);
      expect(without.json.open ?? []).not.toContain(at);
      expect(withExclude.json.open).toContain(at);
    } finally {
      if (!hadWeekly) await db.from("therapist_availability_template").delete().match(weekly);
    }
  });

  test("QSS-D7 another person's session cannot be cancelled, moved, resumed or paid, and no link leaks", async () => {
    test.setTimeout(120_000);
    const owner = await fixturePatient("d7 owner");
    const other = await fixturePatient("d7 other");
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const s = await seedSession(owner.id, {
      status: "confirmed",
      payment_status: "paid",
      therapist_id: therapistId,
      meet_link: "https://meet.google.com/qss-secret-link",
    });
    const attempts: [string, unknown][] = [
      ["/api/appointments/cancel", { appointmentId: s.id }],
      ["/api/appointments/reschedule", { appointmentId: s.id, slotTime: clinicSlot(52, 11), timezone: "Asia/Kolkata" }],
      ["/api/appointments/resume", { appointmentId: s.id }],
      ["/api/razorpay/create-order", { appointmentId: s.id }],
      ["/api/appointments/quote", { appointmentId: s.id }],
      ["/api/appointments/confirm-free", { appointmentId: s.id }],
    ];
    for (const [path, body] of attempts) {
      const r = await call(other.cookie, "POST", path, body);
      expect([401, 403, 404, 409], `${path}: ${r.status} ${r.text}`).toContain(r.status);
      expect(r.text, path).not.toContain("qss-secret-link");
    }
    const anon = await call(null, "POST", "/api/appointments/cancel", { appointmentId: s.id });
    expect([401, 403]).toContain(anon.status);
    const { data: row } = await db.from("appointments").select("status, slot_time").eq("id", s.id).single();
    expect(row).toMatchObject({ status: "confirmed" });
    expect(new Date(row!.slot_time as string).toISOString()).toBe(new Date(s.slot).toISOString());
  });

  test("QSS-C2/C7 Assign & Confirm confirms the session; a Calendar failure is recorded and retryable, never silent", async () => {
    test.setTimeout(120_000);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistB);
    const p = await fixturePatient("c2");
    const s = await seedSession(p.id, { status: "requested", payment_status: "paid" });
    undo.push(await openTherapistHour(db, therapistId, s.slot));
    const res = await call(adminCookie, "POST", "/api/admin/assign-appointment", { appointmentId: s.id, therapistId });
    expect(res.status, res.text).toBe(200);
    const { data: row } = await db
      .from("appointments")
      .select("status, therapist_id, meet_link, google_calendar_sync_error")
      .eq("id", s.id)
      .single();
    expect(row).toMatchObject({ status: "confirmed", therapist_id: therapistId });
    // Either a link exists (Google connected) or the failure is written down
    // where System Health reads it: never a silent nothing.
    expect(Boolean(row!.meet_link) || Boolean(row!.google_calendar_sync_error), JSON.stringify(row)).toBe(true);
    // The admin can retry from Settings. It either works (200) or says what
    // Google answered (502 with the reason): never a bare 500, never silent.
    const retry = await call(adminCookie, "POST", "/api/admin/retry-meet-sync", { appointmentId: s.id });
    expect([200, 502], retry.text).toContain(retry.status);
    if (retry.status === 502) expect(String(retry.json?.error ?? "").length).toBeGreaterThan(0);
    // A patient cannot.
    const denied = await call(p.cookie, "POST", "/api/admin/retry-meet-sync", { appointmentId: s.id });
    expect([401, 403]).toContain(denied.status);
  });

  test("QSS-C9/C10/C11 admin booking: that therapist's hour, inside-window only with the override, credited to the admin", async () => {
    test.setTimeout(150_000);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const adminId = await profileIdFor(db, QA_EMAILS.admin);
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const p = await fixturePatient("c9");
    const { data: category } = await db.from("treatment_categories").select("id").eq("active", true).limit(1).single();
    const base = { patientId: p.id, categoryId: category!.id, timezone: "Asia/Kolkata", paymentMode: "unpaid" as const };

    // C10: an hour a few hours away is refused without the override...
    const nearIso = wholeHourFromNow(3);
    const refused = await call(adminCookie, "POST", "/api/admin/create-booking", { ...base, slotTime: nearIso });
    expect(refused.status, refused.text).toBe(409);
    expect(refused.json.needsLeadTimeOverride).toBe(true);
    const { count: none } = await db.from("appointments").select("id", { count: "exact", head: true }).eq("patient_id", p.id);
    expect(none).toBe(0);
    // ...and accepted with it.
    const allowed = await call(adminCookie, "POST", "/api/admin/create-booking", { ...base, slotTime: nearIso, overrideLeadTime: true });
    expect(allowed.status, allowed.text).toBe(200);

    // C9: with a therapist chosen, the session is theirs and confirmed; a
    // second booking at the same hour for that therapist loses and leaves no orphan.
    const slot = clinicSlot(40, 15);
    undo.push(await openTherapistHour(db, therapistId, slot));
    const p2 = await fixturePatient("c9b");
    const first = await call(adminCookie, "POST", "/api/admin/create-booking", { ...base, patientId: p.id, slotTime: slot, therapistId });
    expect(first.status, first.text).toBe(200);
    expect(first.json.status).toBe("confirmed");
    const second = await call(adminCookie, "POST", "/api/admin/create-booking", { ...base, patientId: p2.id, slotTime: slot, therapistId });
    expect(second.status, second.text).toBe(409);
    const { count: orphans } = await db.from("appointments").select("id", { count: "exact", head: true }).eq("patient_id", p2.id);
    expect(orphans).toBe(0);

    // C11: the activity row is credited to the admin who made it, not the patient.
    const { data: log } = await db
      .from("admin_activity_log")
      .select("actor_id, action")
      .eq("target_id", first.json.appointmentId)
      .eq("action", "session.create");
    expect(log).toHaveLength(1);
    expect(log![0].actor_id).toBe(adminId);
    expect(log![0].actor_id).not.toBe(p.id);
  });

  test("QSS-A7 a changed lead time reaches /book on the next load, not the built-in constant", async ({ page }) => {
    test.setTimeout(150_000);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const { data: before } = await db.from("site_settings").select("online_booking_lead_time_hours").single();
    const original = before!.online_booking_lead_time_hours as number;
    const changed = original === 17 ? 19 : 17;
    try {
      const set = await call(adminCookie, "POST", "/api/admin/update-setting", { key: "online_booking_lead_time_hours", value: changed });
      expect(set.status, set.text).toBe(200);
      await page.goto(`${BASE}/book`);
      await waitForSplashToClear(page).catch(() => {});
      await expect(page.getByText(`(at least ${changed} hours from now)`)).toBeVisible({ timeout: 60_000 });
    } finally {
      await call(adminCookie, "POST", "/api/admin/update-setting", { key: "online_booking_lead_time_hours", value: original });
    }
  });

  test("QSS-K4 a rate limit answers 429 with a plain message, and the picker still offers hours", async ({ page }) => {
    test.setTimeout(150_000);
    // A made-up client address keeps this bucket apart from every other test.
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
    let last = 0;
    let body = "";
    for (let i = 0; i < 70 && last !== 429; i++) {
      const r = await call(null, "GET", `/api/appointments/open-hours?from=${clinicSlot(1, 10).slice(0, 10)}&days=1`, undefined, { "x-forwarded-for": ip });
      last = r.status;
      body = r.text;
    }
    expect(last, "open-hours never limited").toBe(429);
    expect(body).toMatch(/couldn't check the open times|try again/i);
    expect(body).not.toMatch(/unavailable/i);
    // The picker treats a 429 like an unreadable roster: every hour, not a dead end.
    await page.route(OPEN_HOURS, (route) => route.fulfill({ status: 429, json: { error: "slow down" } }));
    await openBook(page);
    await expect(page.getByRole("radiogroup", { name: "Time", exact: true })).toBeVisible({ timeout: 60_000 });
  });
});

// ---------------------------------------------------------------------------
// The funnel itself, through the fake gateway (e2e/fake-razorpay.mjs).
// ---------------------------------------------------------------------------

/** A Razorpay sheet that pays at once: the order is captured on the fake
 *  gateway and the signed callback is handed back, as the real sheet does. */
async function stubRazorpayThatPays(page: Page) {
  await page.exposeFunction("__qssPay", async (orderId: string) => {
    const payment = await gateway.pay(orderId);
    return { paymentId: payment.id, signature: checkoutSignature(orderId, payment.id) };
  });
  await page.route("https://checkout.razorpay.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.Razorpay = function (options) {
        this.on = function () {};
        this.open = function () {
          window.__qssPay(options.order_id).then(function (r) {
            options.handler({ razorpay_order_id: options.order_id, razorpay_payment_id: r.paymentId, razorpay_signature: r.signature });
          });
        };
      };`,
    })
  );
}

test.describe("QA scenarios: the funnel", () => {
  test.skip(
    process.env.E2E_ALLOW_APPEND_ONLY_WRITES !== "1" && process.env.CI_LOCAL_STACK !== "1",
    "writes append-only payment rows; set E2E_ALLOW_APPEND_ONLY_WRITES=1 on a disposable project"
  );

  test("QSS-B1/C1/B5 a new patient books and pays: account made, one payment, a request waiting for a therapist", async ({ page }) => {
    test.setTimeout(300_000);
    const skip = await fakeGatewaySkipReason();
    test.skip(!!skip, skip ?? "");
    await stubRazorpayThatPays(page);
    const email = `e2e.qss.b1.${Date.now()}@example.test`;
    await page.goto(`${BASE}/book`);
    await settleNetwork(page);
    await chooseAnyServiceOnStepOne(page);
    await page.getByRole("button", { name: /Continue to your details/i }).click();
    await page.getByLabel("Your name").fill("E2E QSS Newcomer");
    await page.getByLabel("Phone number", { exact: false }).first().fill("9876543210");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/Create a password/).fill(TEST_PASSWORD);
    await tickBookingAgreements(page);
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect(page.getByText("Step 3 of 3")).toBeVisible({ timeout: 60_000 });
    const pay = page.getByRole("button", { name: /Request Booking|Pay .* Now/i });
    await pay.click();
    // The screen never promises more than a request, and says the payment went through.
    await expect(page.getByRole("heading", { name: "Payment Confirmed" })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("booking-next-steps")).toContainText("The clinic confirms your time");
    await expect(page.getByTestId("add-to-calendar")).toBeVisible();
    const href = await page.getByTestId("add-to-calendar").getAttribute("href");
    expect(decodeURIComponent(href ?? "")).toContain("BEGIN:VCALENDAR");
    expect(decodeURIComponent(href ?? "")).toMatch(/request/i);

    const { data: profile } = await db.from("profiles").select("id").eq("email", email).single();
    expect(profile?.id).toBeTruthy();
    fixtureIds.push(profile!.id);
    // Exactly one account, one payment, and a request nobody is on yet.
    const { data: rows } = await db
      .from("appointments")
      .select("id, status, payment_status, therapist_id, razorpay_order_id")
      .eq("patient_id", profile!.id);
    expect(rows).toHaveLength(1);
    expect(rows![0]).toMatchObject({ status: "requested", payment_status: "paid", therapist_id: null });
    expect(await paymentsForOrder(db, rows![0].razorpay_order_id as string)).toHaveLength(1);
    // It waits in the clinic's queue, not as a confirmed session.
    const { data: unassigned } = await db
      .from("appointments")
      .select("id")
      .eq("id", rows![0].id)
      .eq("status", "requested")
      .is("therapist_id", null)
      .eq("payment_status", "paid");
    expect(unassigned).toHaveLength(1);
  });

  test("QSS-B23/K8 a payment is applied once whichever of the browser or the webhook arrives first", async () => {
    test.setTimeout(180_000);
    const skip = await fakeGatewaySkipReason({ webhook: true });
    test.skip(!!skip, skip ?? "");
    const p = await fixturePatient("b23");
    const ctx = await apiAs(p.email);
    try {
      // Browser first, then the webhook for the same capture.
      const a = await insertBooking(db, { patient_id: p.id }, { daysAhead: 55 });
      const orderA = await createSessionOrder(ctx, a.id);
      const payA = await gateway.pay(orderA.orderId);
      const verifiedA = await verifySession(ctx, a.id, orderA.orderId, payA.id);
      expect(verifiedA.status).toBe(200);
      const hookA = await postWebhook(capturedEvent(payA), { eventId: `evt_qss_a_${Date.now()}` });
      expect(hookA.status).toBeLessThan(300);
      expect(await paymentsForOrder(db, orderA.orderId)).toHaveLength(1);

      // Webhook first (the tab closed or the network dropped), then the browser retries.
      const b = await insertBooking(db, { patient_id: p.id }, { daysAhead: 57 });
      const orderB = await createSessionOrder(ctx, b.id);
      const payB = await gateway.pay(orderB.orderId);
      const hookB = await postWebhook(capturedEvent(payB), { eventId: `evt_qss_b_${Date.now()}` });
      expect(hookB.status).toBeLessThan(300);
      const { data: afterHook } = await db.from("appointments").select("payment_status").eq("id", b.id).single();
      expect(afterHook!.payment_status).toBe("paid");
      const verifiedB = await verifySession(ctx, b.id, orderB.orderId, payB.id);
      expect(verifiedB.status).toBeLessThan(300);
      expect(await paymentsForOrder(db, orderB.orderId)).toHaveLength(1);
    } finally {
      await ctx.dispose();
    }
  });

  test("QSS-B22 a 100% promo books without the gateway; an unearned 'free' is refused", async () => {
    test.setTimeout(180_000);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const p = await fixturePatient("b22");
    const code = `QSSFREE${String(Date.now()).slice(-6)}`;
    const { data: settings } = await db.from("site_settings").select("promo_codes_enabled").single();
    const wasEnabled = settings?.promo_codes_enabled === true;
    const { data: promo, error } = await db
      .from("promo_codes")
      .insert({ code, kind: "percent_off", value: 100, active: true })
      .select("id")
      .single();
    expect(error, error?.message).toBeNull();
    try {
      await db.from("site_settings").update({ promo_codes_enabled: true }).not("id", "is", null);
      const { data: category } = await db.from("treatment_categories").select("id").eq("active", true).gt("price_paise", 0).limit(1).single();
      // 80 hours from now can land outside the roster's 06:00-23:00 whenever the suite runs late, so book a clinic hour four days out and open it for a QA therapist.
      const slot = clinicSlot(4, 11);
      undo.push(await openTherapistHour(db, await profileIdFor(db, QA_EMAILS.therapistA), slot));
      const created = await call(p.cookie, "POST", "/api/appointments/create", {
        categoryId: category!.id,
        timezone: "Asia/Kolkata",
        slotTime: slot,
        bookingFor: { who: "me" },
      });
      expect(created.status, created.text).toBe(200);
      const id = created.json.appointmentId as string;
      // No code: not free, refused rather than booked for nothing.
      const unearned = await call(p.cookie, "POST", "/api/appointments/confirm-free", { appointmentId: id });
      expect(unearned.status, unearned.text).toBe(409);
      const { data: still } = await db.from("appointments").select("payment_status").eq("id", id).single();
      expect(still!.payment_status).toBe("unpaid");
      // With the code: confirmed with no payment row and the giveaway recorded.
      const free = await call(p.cookie, "POST", "/api/appointments/confirm-free", { appointmentId: id, promoCode: code });
      expect(free.status, free.text).toBe(200);
      const { data: row } = await db
        .from("appointments")
        .select("payment_status, amount_paid_paise, discount_paise, razorpay_order_id")
        .eq("id", id)
        .single();
      expect(row).toMatchObject({ payment_status: "paid", amount_paid_paise: 0 });
      expect(row!.discount_paise).toBeGreaterThan(0);
      const { count: payments } = await db.from("payments").select("id", { count: "exact", head: true }).eq("patient_id", p.id);
      expect(payments).toBe(0);
      // A second tap is a success, not a second confirmation.
      const again = await call(p.cookie, "POST", "/api/appointments/confirm-free", { appointmentId: id, promoCode: code });
      expect(again.status).toBe(200);
      void adminCookie;
    } finally {
      await db.from("promo_codes").delete().eq("id", promo!.id);
      await db.from("site_settings").update({ promo_codes_enabled: wasEnabled }).not("id", "is", null);
    }
  });

  test("QSS-B3/B4 a registered email with the right password signs in; with a wrong one the wizard says so and stays editable", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(`${BASE}/book`);
    await settleNetwork(page);
    await chooseAnyServiceOnStepOne(page);
    await page.getByRole("button", { name: /Continue to your details/i }).click();
    const fill = async (password: string) => {
      await page.getByLabel("Your name").fill("E2E QSS Patient A");
      await page.getByLabel("Phone number", { exact: false }).first().fill("9876543210");
      await page.getByLabel("Email").fill(QA_EMAILS.patientA);
      await page.getByLabel(/Create a password/).fill(password);
    };
    await fill("definitely-the-wrong-1");
    await tickBookingAgreements(page);
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect(page.locator("[data-form-error]")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeEditable();
    await expect(page.getByLabel("Your name")).toBeEditable();
    // The right password signs the patient in rather than saying the address is taken.
    await fill(TEST_PASSWORD);
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect(page.getByText("Step 3 of 3")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/already (registered|taken|in use)/i)).toHaveCount(0);
  });

  test("QSS-B6 an unticked consent blocks Review; the terms link opens the dialog without ticking the box", async ({ page }) => {
    test.setTimeout(150_000);
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    await page.goto(`${BASE}/book`);
    await settleNetwork(page);
    await chooseAnyServiceOnStepOne(page);
    await page.getByRole("button", { name: /Continue to your details/i }).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible({ timeout: 60_000 });
    const consent = page.getByRole("checkbox", { name: /I agree to the Consent terms/ });
    await expect(consent).not.toBeChecked();
    await page.getByRole("button", { name: /Review Booking/i }).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await expect(page.getByText("Step 3 of 3")).toHaveCount(0);
    // The link inside the label opens the terms and leaves the box as it was.
    await page.getByRole("button", { name: /Consent terms/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(consent).not.toBeChecked();
  });

  test("QSS-K9 a reload on Step 2 recovers cleanly instead of breaking", async ({ page }) => {
    test.setTimeout(150_000);
    await page.context().addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    await page.goto(`${BASE}/book`);
    await settleNetwork(page);
    await chooseAnyServiceOnStepOne(page);
    await page.getByRole("button", { name: /Continue to your details/i }).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible({ timeout: 60_000 });
    await page.reload();
    await settleNetwork(page);
    // Either the wizard is back at a step or it starts again at Step 1: never an error page.
    await expect(page.getByText(/Application error|Something went wrong|500/)).toHaveCount(0);
    await expect(page.getByText(/Step [123] of 3/).first()).toBeVisible({ timeout: 60_000 });
    await page.goBack().catch(() => {});
    await expect(page.getByText(/Application error|Something went wrong/)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Part 2: the no-show policy as built (owner delegated the decision; see
// docs/audit/NO-SHOW-POLICY.md). Time is moved with the debug clock header.
// ---------------------------------------------------------------------------
test.describe("QA scenarios: no-show", () => {
  test.describe.configure({ mode: "serial" });

  test("QSS-L1/L2/L4 a no-show needs the therapist's reason; the session stays paid, no refund, share payable", async () => {
    test.setTimeout(150_000);
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
    const p = await fixturePatient("l1");
    // A paid, confirmed session about to start; the clock is moved past start + grace.
    const s = await seedSession(p.id, {
      status: "confirmed",
      payment_status: "paid",
      amount_paid_paise: 50000,
      therapist_id: therapistId,
    });
    const offset = String(Date.parse(s.slot) - Date.now() + 60 * 60_000);
    const headers = { "x-debug-now-offset-ms": offset };
    // Before the grace has run out the route says not yet (clock at slot - 1h).
    const early = await call(therapistCookie, "POST", "/api/appointments/complete-session", { appointmentId: s.id, noShow: true, noShowReason: "Waited and called" }, { "x-debug-now-offset-ms": String(Date.parse(s.slot) - Date.now() - 3_600_000) });
    expect(early.status, early.text).toBe(409);
    // No reason, a blank one and a one-word one are refused, and nothing changes.
    for (const bad of [undefined, "", "   ", "no", 42]) {
      const r = await call(therapistCookie, "POST", "/api/appointments/complete-session", { appointmentId: s.id, noShow: true, noShowReason: bad }, headers);
      expect(r.status, `${JSON.stringify(bad)}: ${r.text}`).toBe(400);
    }
    const { data: untouched } = await db.from("appointments").select("status, no_show").eq("id", s.id).single();
    expect(untouched).toMatchObject({ status: "confirmed", no_show: false });
    // With a reason it is recorded.
    const ok = await call(therapistCookie, "POST", "/api/appointments/complete-session", { appointmentId: s.id, noShow: true, noShowReason: "  Waited 15 minutes and called twice  " }, headers);
    expect(ok.status, ok.text).toBe(200);
    const { data: row } = await db
      .from("appointments")
      .select("status, no_show, no_show_reason, payment_status, refund_status, refund_amount_paise")
      .eq("id", s.id)
      .single();
    expect(row).toMatchObject({ status: "completed", no_show: true, no_show_reason: "Waited 15 minutes and called twice", payment_status: "paid" });
    // L2: no refund is issued.
    expect(row!.refund_amount_paise ?? 0).toBe(0);
    // L1: the therapist's share is payable like any completed session (a settlement row exists).
    const { data: settlement } = await db.from("session_settlements").select("appointment_id").eq("appointment_id", s.id);
    expect(settlement).toHaveLength(1);
  });

  test("QSS-DEF02 a reopened session supersedes its settlement and the next completion records its own", async () => {
    test.setTimeout(150_000);
    const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
    const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    const p = await fixturePatient("def02");
    const s = await seedSession(p.id, { status: "confirmed", payment_status: "paid", amount_paid_paise: 50000, therapist_id: therapistId });
    const headers = { "x-debug-now-offset-ms": String(Date.parse(s.slot) - Date.now() + 60 * 60_000) };
    const body = { appointmentId: s.id, noShow: true, noShowReason: "Waited and called twice" };
    expect((await call(therapistCookie, "POST", "/api/appointments/complete-session", body, headers)).status).toBe(200);
    const rows = async () =>
      (await db.from("session_settlements").select("id, superseded_at").eq("appointment_id", s.id).order("created_at")).data ?? [];
    expect(await rows()).toHaveLength(1);
    const reopen = await call(adminCookie, "POST", "/api/admin/reopen-session", { appointmentId: s.id });
    expect(reopen.status, reopen.text).toBe(200);
    const afterReopen = await rows();
    expect(afterReopen).toHaveLength(1);
    expect(afterReopen[0].superseded_at).not.toBeNull();
    expect((await call(therapistCookie, "POST", "/api/appointments/complete-session", body, headers)).status).toBe(200);
    const afterSecond = await rows();
    expect(afterSecond).toHaveLength(2);
    expect(afterSecond.filter((r) => r.superseded_at === null)).toHaveLength(1);
  });

  test("QSS-B10 the same home visit booked twice, one after another or at once, is 'already booked', never an overlap", async () => {
    test.setTimeout(150_000);
    const p = await fixturePatient("b10");
    const { data: pkg } = await db.from("home_visit_packages").select("id").eq("title", "4-Visit Home Recovery Programme").single();
    const { data: area } = await db.from("home_visit_areas").select("id, travel_fee_paise").eq("pincode", "600017").single();
    const { data: addr } = await db
      .from("patient_addresses")
      .insert({ patient_id: p.id, label: "Home", line1: "1 QA Road", city: "Chennai", state: "Tamil Nadu", pincode: "600017", area_id: area!.id })
      .select("id")
      .single();
    const { data: purchase } = await db
      .from("home_visit_package_purchases")
      .insert({
        patient_id: p.id,
        package_id: pkg!.id,
        visit_count: 4,
        travel_fee_paise: area!.travel_fee_paise,
        payment_mode: "prepaid",
        payment_status: "paid",
        status: "active",
        default_address_id: addr!.id,
        expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      })
      .select("id")
      .single();
    undo.push(async () => {
      await db.from("appointments").delete().eq("patient_id", p.id);
      await db.from("home_visit_package_purchases").delete().eq("id", purchase!.id);
      await db.from("patient_addresses").delete().eq("id", addr!.id);
    });
    const slot = clinicSlot(20 + Math.floor(Math.random() * 100), 10);
    const book = async () => {
      const r = await call(p.cookie, "POST", "/api/home-visit/book-visits", {
        homeVisitPurchaseId: purchase!.id,
        slots: [{ slotDateTime: slot, timezone: "Asia/Kolkata" }],
      });
      return r.json!.results[0] as { success: boolean; error?: string };
    };
    expect((await book()).success).toBe(true);
    const again = await book();
    expect(again.success).toBe(false);
    expect(again.error).toBe("This visit is already booked for that time.");
    const [x, y] = await Promise.all([book(), book()]);
    for (const r of [x, y]) {
      expect(r.success).toBe(false);
      expect(r.error ?? "").not.toMatch(/already have a session/i);
    }
    const { count } = await db.from("appointments").select("id", { count: "exact", head: true }).eq("home_visit_purchase_id", purchase!.id);
    expect(count).toBe(1);
    const { data: used } = await db.from("home_visit_package_purchases").select("visits_used").eq("id", purchase!.id).single();
    expect(used!.visits_used).toBe(1);
  });
});
