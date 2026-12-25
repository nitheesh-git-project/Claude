// Every case here opens the admin dashboard, which this sandbox serves in
// 8-12s a render -- and CFG-003 and CFG-007 open it several times each (two
// Settings screens, and three separate desks signing in). The 30s test budget
// is tuned for a developer's machine; here it produced red lines describing a
// working product, so these take real headroom. Same treatment as
// HV-OFF-001 and A-045.
// Suite CFG -- the shape of Settings, and the settings that reach a feature.
//
// Settings had grown to nine screens in one flat list, with three things on
// it that an audit found were not settings problems but product ones:
//
//  * two sign-out rules sat on **Booking Rules**, whose own header promises
//    "when a patient may book, cancel, and join a video session";
//  * a data-migration cutover ("which record the app trusts for a patient's
//    remaining sessions") sat between two rules about how a programme is
//    sold, with help text sending the reader to System Health to decide it;
//  * the Clinical Questions screen printed 27 storage keys -- `chief_complaint`,
//    `rom`, `special_test` -- as the label above each box.
//
// And one that no amount of reading the settings screen could have caught:
// `/book` filtered its own calendar on the hardcoded twelve-hour lead time
// while `/api/appointments/create` had read the admin setting since it became
// one. A clinic that widened its window was offered a slot by its own picker
// and had the booking refused at the last step of checkout.
//
// Unit tests hold the first three at the module level (adminNav, painMap).
// What only a browser can show is that the screens are wired to them, that
// the moved controls moved, and -- CFG-005 -- that a number typed into
// Settings changes which dates a patient is offered.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor } from "./helpers";
import { openFold } from "./foldHelpers";

const SETTINGS = `${BASE}/admin/dashboard?section=settings`;

/** Only what is on screen: AdminShell keeps every opened screen mounted behind
 *  `hidden`, so a bare getByText matches controls on screens nobody opened. */
function onScreen(page: Page, text: string | RegExp) {
  return page.getByText(text).filter({ visible: true });
}

async function openSettings(page: Page, tab: string) {
  await page.goto(`${SETTINGS}&tab=${tab}`, { waitUntil: "domcontentloaded" });
  // The heading by role, not `locator("h1")`: the dashboard streams, and
  // React first parks the page in a hidden <div id="S:0"> before swapping it
  // in, so for a moment the document holds two h1s and a bare locator fails
  // strict mode (a red staging run on a commit that never touched Settings).
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Settings", { timeout: 60_000 });
}

/**
 * Type into a field and keep at it until the page reacts. The Settings
 * heading is server-rendered and shows well before the admin dashboard has
 * hydrated (its first client requests went out 3.3s after the document on
 * the gate), and a value typed or a Save clicked in that window is dropped:
 * React resets the field to its state and the button has no handler yet.
 */
async function untilItTakes(attempt: () => Promise<void>) {
  await expect(attempt).toPass({ intervals: [500, 1_000, 2_000], timeout: 60_000 });
}

async function readSetting<T>(column: string): Promise<T> {
  const { data } = await adminClient().from("site_settings").select(column).maybeSingle();
  return (data as Record<string, T> | null)?.[column] as T;
}


// The day buttons are drawn on the client after the page's own text, so a read
// right after "at least N hours" shows can catch the calendar half-drawn (two
// days against twenty-nine). Reads the count once it has stopped changing.
async function settledOpenDays(page: Page): Promise<number> {
  const days = () =>
    page.locator("button:not([disabled])").filter({ hasText: /^\d{1,2}$/ }).count();
  let last = await days();
  let since = Date.now();
  await expect
    .poll(
      async () => {
        const now = await days();
        if (now !== last) {
          last = now;
          since = Date.now();
        }
        return last > 0 && Date.now() - since > 1500;
      },
      { timeout: 30_000 }
    )
    .toBe(true);
  return last;
}

/** The earliest date the calendar lets a patient pick, as a timestamp. */
async function firstOpenDate(page: Page): Promise<number> {
  const label = await page
    .locator("button:not([disabled])")
    .filter({ hasText: /^\d{1,2}$/ })
    .first()
    .getAttribute("aria-label");
  const at = Date.parse(`${label ?? ""} 12:00`);
  expect(Number.isFinite(at), `the first open day's label (${label}) reads as a date`).toBe(true);
  return at;
}

test.describe("CFG -- Settings information architecture", () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  });

  test("CFG-001 Settings is three short tabs, and one list of the screens rarely opened", async ({ page }) => {
    // Six dashboard loads, each a full server render.
    test.setTimeout(300_000);
    // Eight screens an owner changes, as the chips of three tabs.
    const tabs: Record<string, string[]> = {
      website: ["Brand & contact", "Public site"],
      clinic: ["Booking rules", "Programme & visit rules", "Clinical questions", "Send a notification"],
      access: ["User access", "Sign-in & security"],
    };
    await openSettings(page, "website");
    for (const label of ["Your website", "How the clinic runs", "Who gets in", "Rarely used"]) {
      await expect(page.getByRole("button", { name: new RegExp(`^${label}`) }).filter({ visible: true }).first()).toBeVisible();
    }
    for (const [tab, chips] of Object.entries(tabs)) {
      await openSettings(page, tab);
      const row = page.getByTestId("admin-sub-chips").filter({ visible: true });
      await expect(row.getByRole("button")).toHaveCount(chips.length);
      for (const chip of chips) {
        await expect(row.getByRole("button", { name: new RegExp(`^${chip}`) }), `${tab}: ${chip}`).toBeVisible();
      }
    }

    // The other ten: a list with what each is for, one tap in and one back.
    await openSettings(page, "more");
    const menu = page.getByTestId("screen-menu").filter({ visible: true });
    for (const name of [
      "System health", "All activity", "Signed in as", "Cookie consent", "Emails", "WhatsApp",
      "Health Profile layout", "Advanced", "Developer messages", "Archive & clear",
    ]) {
      await expect(menu.getByRole("button", { name: new RegExp(`^${name}`) }), name).toBeVisible();
    }
    await expect(page.getByTestId("admin-sub-chips").filter({ visible: true })).toHaveCount(0);
    await menu.getByRole("button", { name: /^Emails/ }).click();
    await expect(page).toHaveURL(/section=settings&tab=more&sub=emails/);
    await expect(page.getByTestId("email-controls").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Back to Rarely used" }).click();
    await expect(menu).toBeVisible();

    // An address from before the list still opens its own screen.
    await page.goto(`${SETTINGS}&tab=history&sub=signed-in-as`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("impersonation-log").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    await expect(page).toHaveURL(/tab=more&sub=signed-in-as/);
  });

  test("CFG-002 the sign-out rules are on Sign-in & Security, not Booking Rules", async ({
    page,
  }) => {
    await openSettings(page, "security");
    await openFold(page, "access-sign-out");
    const timeout = page.getByLabel("Session timeout of inactivity, in minutes");
    await expect(timeout).toBeVisible();
    await expect(onScreen(page, "Show “You are signed out” for")).toBeVisible();

    await openSettings(page, "booking");
    // Scoped to the visible screen: the control still exists in the DOM on
    // the hidden Sign-in & Security screen, which is the point of `onScreen`.
    await expect(onScreen(page, "Signing people out")).toHaveCount(0);
    // Hindi in the booking steps is a booking rule (booking.md, BWC-007).
    await openFold(page, "booking-languages");
    await expect(onScreen(page, "Hindi in the booking steps")).toBeVisible();
    await expect(page.getByTestId("booking-hindi-toggle")).toBeVisible();
  });

  test("CFG-003 the session-balance cutover is quarantined on Advanced", async ({ page }) => {
    test.setTimeout(180_000);
    await openSettings(page, "programmes");
    await expect(onScreen(page, /remaining sessions are counted/)).toHaveCount(0);

    await openSettings(page, "advanced");
    await expect(onScreen(page, "These do not change what the clinic sells")).toBeVisible();

    const before = await readSetting<boolean>("entitlement_ledger_authoritative");
    const toggle = page.getByRole("button", { name: before ? "Session history" : "Running total" });
    await toggle.click();
    await expect
      .poll(() => readSetting<boolean>("entitlement_ledger_authoritative"), { timeout: 20_000 })
      .toBe(!before);
    // Put it back: this switch decides which number every balance surface
    // shows, so a spec must not leave it moved.
    await page
      .getByRole("button", { name: !before ? "Session history" : "Running total" })
      .click();
    await expect
      .poll(() => readSetting<boolean>("entitlement_ledger_authoritative"), { timeout: 20_000 })
      .toBe(before);
  });

  test("CFG-004 Clinical Questions names its questions, never their storage keys", async ({
    page,
  }) => {
    await openSettings(page, "clinical");
    await openFold(page, "clinical-profile");
    await openFold(page, "clinical-pain-map");
    await expect(onScreen(page, "Main issue").first()).toBeVisible();
    const body = await page.locator("main").innerText();
    for (const key of [
      "chief_complaint",
      "since_when",
      "area_pain",
      "rest_pain",
      "special_test",
      "movement_note",
    ]) {
      expect(body, `storage key "${key}" is on screen`).not.toContain(key);
    }
    // The exam questions are grouped the way the clinician who answers them
    // sees them, rather than listed twenty deep.
    await expect(onScreen(page, "What they describe").first()).toBeVisible();
    await expect(onScreen(page, "Your findings").first()).toBeVisible();
  });

  test("CFG-005 the booking lead time reaches the patient's own picker", async ({
    page,
    context,
  }) => {
    const db = adminClient();
    const original = await readSetting<number>("online_booking_lead_time_hours");
    try {
      await openSettings(page, "booking");
      const when = await openFold(page, "booking-when");
      // Saving 72 twice is harmless; a Save clicked before hydration sent
      // nothing at all, and the value stayed 12.
      await untilItTakes(async () => {
        await when.getByLabel("Online booking lead time, in hours").fill("72");
        await when.getByRole("button", { name: "Save" }).click();
        await expect
          .poll(() => readSetting<number>("online_booking_lead_time_hours"), { timeout: 5_000 })
          .toBe(72);
      });

      // A patient's own session, on the page the setting is about.
      const patient = await context.browser()!.newContext();
      await patient.addCookies(await browserCookiesFor(QA_EMAILS.patientA));
      const book = await patient.newPage();
      await book.goto(`${BASE}/book`, { waitUntil: "domcontentloaded" });
      // The note under "Date" quotes the rule in force, and the
      // calendar filters on the same value -- it printed the constant and
      // filtered on the constant before this.
      await expect(book.getByText(/at least 72 hours from now/)).toBeVisible({ timeout: 60_000 });
      await settledOpenDays(book);
      const farthest = await firstOpenDate(book);

      await db.from("site_settings").update({ online_booking_lead_time_hours: 12 }).eq("id", true);
      await book.reload({ waitUntil: "domcontentloaded" });
      await expect(book.getByText(/at least 12 hours from now/)).toBeVisible({ timeout: 60_000 });
      await settledOpenDays(book);
      const nearer = await firstOpenDate(book);

      // The first date a patient can pick moves with the rule. Counting open
      // days failed in the last days of a month: the calendar shows one month,
      // so a short lead time left three days there while a long one had
      // already moved on to the next month's thirty-one.
      expect(nearer).toBeLessThan(farthest);
      await patient.close();
    } finally {
      await db
        .from("site_settings")
        .update({ online_booking_lead_time_hours: original })
        .eq("id", true);
    }
  });

  test("CFG-006 a cutoff that swallows the grace period says so", async ({ page }) => {
    await openSettings(page, "booking");
    await openFold(page, "booking-joining");
    const warning = onScreen(page, /none of it can be used/);
    await expect(warning).toHaveCount(0);
    // Typed, not saved: the warning is about the combination being chosen,
    // and it has to appear while the owner is still deciding.
    await untilItTakes(async () => {
      await page.getByLabel("Session Completed cutoff, in minutes after slot time").fill("5");
      await expect(warning.first()).toBeVisible({ timeout: 3_000 });
    });
    await page.getByLabel("Session Completed cutoff, in minutes after slot time").fill("60");
    await expect(warning).toHaveCount(0);
  });

  test("CFG-007 a limited desk reaches none of it, at the screen or the route", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    for (const email of [
      "qa.admin.ops@example.test",
      "qa.admin.finance@example.test",
      "qa.admin.clinical@example.test",
    ]) {
      const ctx = await browser.newContext();
      await ctx.addCookies(await browserCookiesFor(email));
      const page = await ctx.newPage();
      await page.goto(`${SETTINGS}&tab=advanced`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
      await expect(onScreen(page, "These do not change what the clinic sells")).toHaveCount(0);
      const status = await page.evaluate(async () => {
        const r = await fetch("/api/admin/update-setting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: "entitlement_ledger_authoritative", value: true }),
        });
        return r.status;
      });
      expect(status, `${email} may not write a setting`).toBe(403);
      await ctx.close();
    }
  });
});
