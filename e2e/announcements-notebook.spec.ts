import { test, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  markDashboardTourSeen,
  profileIdFor,
  rlsClientFor,
  waitForSplashToClear,
} from "./helpers";

/**
 * Announcements -- the notifications under the bell on the patient,
 * therapist and hospital dashboards, which can pop up once first and can
 * also be the banner on Home -- and the notebook (every account's private
 * diary).
 *
 * The rules are unit-tested where they live (src/lib/announcements.test.ts,
 * src/lib/notebook.test.ts, src/lib/richText.test.ts). What needs a server
 * and a browser is the part nothing else can see: that a published row
 * really lands on the right role's dashboard and no other's, that closing
 * one sticks for that person only, that the pop-up draws the admin's table
 * and button, and that a notebook page written by one account cannot be
 * read by another -- or by an admin.
 *
 * Every announcement here carries the `[e2e]` title prefix and is removed
 * afterwards; the notebook cases write only to the two QA patients' own
 * notebooks, which are emptied before and after.
 */

const PREFIX = "[e2e]";

const BODY_WITH_TABLE = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Timings change this week." }] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Day" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Video" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Friday" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "10 AM to 4 PM" }] }] },
          ],
        },
      ],
    },
  ],
};

async function asAdmin(request: APIRequestContext, path: string, data: unknown) {
  return request.post(`${BASE}${path}`, {
    headers: { cookie: await cookieHeaderFor(QA_EMAILS.admin) },
    data,
  });
}

async function publish(request: APIRequestContext, overrides: Record<string, unknown>): Promise<string> {
  const res = await asAdmin(request, "/api/admin/announcements", {
    title: `${PREFIX} Festival timings`,
    audiences: ["patient", "therapist"],
    body: BODY_WITH_TABLE,
    ctaLabel: "Book a session",
    ctaTargets: {
      patient: { kind: "screen", key: "book" },
      therapist: { kind: "screen", key: "availability" },
    },
    durationMinutes: 60,
    dismissible: true,
    autoOpen: false,
    // The banner is opt-in; these cases are about it, so they opt in.
    showBanner: true,
    publish: true,
    ...overrides,
  });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

async function pageFor(browser: Browser, email: string, viewport = { width: 1280, height: 800 }): Promise<Page> {
  const context = await browser.newContext({ viewport });
  await context.addCookies(await browserCookiesFor(email));
  return context.newPage();
}

async function clearFixtures() {
  const admin = adminClient();
  await admin.from("announcements").delete().like("title", `${PREFIX}%`);
  for (const email of [QA_EMAILS.patientA, QA_EMAILS.patientB]) {
    const id = await profileIdFor(admin, email);
    await admin.from("notebook_pages").delete().eq("user_id", id);
  }
}

test.describe("announcements and the notebook", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    await clearFixtures();
    // Warm the route first. On the gate's cold dev server the first request
    // to it once came back 404 while it was still compiling (next.js 803ms,
    // handler 114ms), which this route cannot answer to a signed-in patient,
    // and ANN-001 failed on it. An admin's GET only reads. If it never stops
    // answering 404, the route really is missing, and this says so.
    const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
    let warm = 0;
    for (let i = 0; i < 5; i++) {
      warm = (await fetch(`${BASE}/api/admin/announcements`, { headers: { cookie: adminCookie } })).status;
      if (warm !== 404) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    expect(warm, "GET /api/admin/announcements as admin").toBe(200);
    for (const email of [QA_EMAILS.patientA, QA_EMAILS.patientB, QA_EMAILS.therapistA, QA_EMAILS.hospital]) {
      await markDashboardTourSeen(email);
    }
  });

  test.afterAll(async () => {
    await clearFixtures();
  });

  test("ANN-001: only an admin may publish, and what cannot work is refused", async ({ request }) => {
    const asPatient = await request.post(`${BASE}/api/admin/announcements`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.patientA) },
      data: { title: `${PREFIX} not allowed`, audiences: ["patient"], durationMinutes: 60 },
    });
    expect(asPatient.status()).toBe(403);

    const anonymous = await request.post(`${BASE}/api/admin/announcements`, {
      data: { title: `${PREFIX} not allowed`, audiences: ["patient"], durationMinutes: 60 },
    });
    expect(anonymous.status()).toBe(403);

    const noAudience = await asAdmin(request, "/api/admin/announcements", {
      title: `${PREFIX} nobody`,
      audiences: [],
      durationMinutes: 60,
    });
    expect(noAudience.status()).toBe(400);
    expect(((await noAudience.json()) as { error: string }).error).toMatch(/at least one dashboard/i);

    // A button needs somewhere real to go for every dashboard it is shown on.
    const badLink = await asAdmin(request, "/api/admin/announcements", {
      title: `${PREFIX} bad link`,
      audiences: ["patient"],
      ctaLabel: "Open",
      ctaTargets: { patient: { kind: "web", url: "http://insecure.example.test" } },
      durationMinutes: 60,
    });
    expect(badLink.status()).toBe(400);
    expect(((await badLink.json()) as { error: string }).error).toMatch(/https/i);

    const wrongScreen = await asAdmin(request, "/api/admin/announcements", {
      title: `${PREFIX} wrong screen`,
      audiences: ["therapist"],
      ctaLabel: "Open",
      // A patient screen is not a place a therapist's button may lead.
      ctaTargets: { therapist: { kind: "screen", key: "book" } },
      durationMinutes: 60,
    });
    expect(wrongScreen.status()).toBe(400);

    const noEnd = await asAdmin(request, "/api/admin/announcements", {
      title: `${PREFIX} for ever`,
      audiences: ["patient"],
    });
    expect(noEnd.status()).toBe(400);

    const { count } = await adminClient()
      .from("announcements")
      .select("id", { count: "exact", head: true })
      .like("title", `${PREFIX}%`);
    expect(count).toBe(0);
  });

  test("ANN-002: a published announcement is on its roles' dashboards, with its pop-up, and on no other role's", async ({
    browser,
    request,
  }) => {
    await publish(request, {});

    const patient = await pageFor(browser, QA_EMAILS.patientA);
    await patient.goto(`${BASE}/patient/dashboard`);
    const banner = patient.getByTestId("announcement-banner").first();
    await expect(banner).toBeVisible({ timeout: 60_000 });
    await expect(banner).toContainText("Festival timings");
    await waitForSplashToClear(patient);
    await patient.screenshot({ path: "e2e/screenshots/announcements/patient-banner-desktop.png" });

    await banner.click();
    const dialog = patient.getByTestId("announcement-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /Festival timings/ })).toBeVisible();
    // The admin's table arrives as a table, header row and all.
    await expect(dialog.getByRole("columnheader", { name: "Video" })).toBeVisible();
    await expect(dialog.getByRole("cell", { name: "10 AM to 4 PM" })).toBeVisible();
    const cta = dialog.getByTestId("announcement-dialog-cta");
    await expect(cta).toHaveText(/Book a session/);
    await expect(cta).toHaveAttribute("href", "/patient/dashboard/book");
    await patient.screenshot({ path: "e2e/screenshots/announcements/patient-popup-desktop.png" });

    // Escape closes it, and focus goes back to the banner that opened it.
    await patient.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // On another screen there is no banner -- the bell carries it. (The
    // one-line strip it used to have there is gone.)
    await patient.goto(`${BASE}/patient/dashboard/book`);
    // Visible only: the phone bar's bell is in the page too, hidden by CSS,
    // and while the page streams in Next can hold a hidden copy of the same
    // content (the FIND-003 / RT-002 race).
    const bell = patient.getByTestId("notification-bell").filter({ visible: true });
    await expect(bell).toBeVisible({ timeout: 60_000 });
    await expect(patient.getByTestId("announcement-bar")).toHaveCount(0);
    await expect(patient.getByTestId("announcement-strip")).toHaveCount(0);
    await bell.click();
    const panel = patient.getByTestId("notification-panel").filter({ visible: true });
    await expect(panel.getByTestId("notification-item").filter({ hasText: "Festival timings" })).toHaveCount(1);
    await expect(panel).toContainText("All patients");
    await patient.screenshot({ path: "e2e/screenshots/announcements/patient-bell-desktop.png" });
    await patient.context().close();

    // The therapist's button leads to a therapist screen.
    const therapist = await pageFor(browser, QA_EMAILS.therapistA);
    await therapist.goto(`${BASE}/therapist/dashboard`);
    await therapist.getByTestId("announcement-banner").first().click({ timeout: 60_000 });
    await expect(therapist.getByTestId("announcement-dialog-cta")).toHaveAttribute(
      "href",
      "/therapist/dashboard/availability"
    );
    await therapist.context().close();

    // Not ticked for hospitals, so not on a hospital's dashboard.
    const hospital = await pageFor(browser, QA_EMAILS.hospital);
    await hospital.goto(`${BASE}/hospital/dashboard`);
    await expect(hospital.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(hospital.getByTestId("announcement-bar")).toHaveCount(0);
    // Exactly one, waited for: once, on a local dev run, two matched for a
    // moment while the page swapped in (a strict-mode failure); a duplicate
    // that stays still fails here.
    await expect(hospital.getByTestId("notebook-button")).toHaveCount(1);
    await expect(hospital.getByTestId("notebook-button")).toBeVisible();
    await hospital.context().close();
  });

  test("ANN-003: closing a banner sticks for that person, and only for them", async ({ browser }) => {
    const patient = await pageFor(browser, QA_EMAILS.patientA, { width: 390, height: 844 });
    await patient.goto(`${BASE}/patient/dashboard`);
    await expect(patient.getByTestId("announcement-banner").first()).toBeVisible({ timeout: 60_000 });
    await waitForSplashToClear(patient);
    await patient.screenshot({ path: "e2e/screenshots/announcements/patient-banner-phone.png" });
    await patient.getByTestId("announcement-close").first().click();
    await expect(patient.getByTestId("announcement-bar")).toHaveCount(0);
    // Closing the banner dismisses the notice: the bell drops it too.
    await patient.getByTestId("notification-bell").filter({ visible: true }).click();
    await expect(
      patient.getByTestId("notification-panel").filter({ visible: true }).getByTestId("notification-item").filter({ hasText: "Festival timings" })
    ).toHaveCount(0);

    // Straight away, before the close has been recorded: it stays closed.
    await patient.reload();
    await expect(patient.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(patient.getByTestId("announcement-bar")).toHaveCount(0);

    // And once recorded it is closed for the account, not just this tab: a
    // fresh browser with the same sign-in does not show it either.
    const patientId = await profileIdFor(adminClient(), QA_EMAILS.patientA);
    await expect
      .poll(async () => {
        const { data } = await adminClient()
          .from("announcement_receipts")
          .select("dismissed_at")
          .eq("user_id", patientId)
          .maybeSingle();
        return !!data?.dismissed_at;
      })
      .toBe(true);
    await patient.context().close();
    const patient2 = await pageFor(browser, QA_EMAILS.patientA);
    await patient2.goto(`${BASE}/patient/dashboard`);
    await expect(patient2.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(patient2.getByTestId("announcement-bar")).toHaveCount(0);
    await patient2.context().close();

    // Somebody else's banner is untouched.
    const other = await pageFor(browser, QA_EMAILS.patientB);
    await other.goto(`${BASE}/patient/dashboard`);
    await expect(other.getByTestId("announcement-banner").first()).toBeVisible({ timeout: 60_000 });
    await other.context().close();
  });

  test("ANN-004: a notice that cannot be closed has no close button, and its pop-up opens once by itself", async ({
    browser,
    request,
  }) => {
    await adminClient().from("announcements").delete().like("title", `${PREFIX}%`);
    const id = await publish(request, {
      title: `${PREFIX} Clinic closed tomorrow`,
      audiences: ["patient"],
      ctaLabel: "",
      ctaTargets: {},
      dismissible: false,
      autoOpen: true,
    });

    const patient = await pageFor(browser, QA_EMAILS.patientB);
    await patient.goto(`${BASE}/patient/dashboard`);
    const dialog = patient.getByTestId("announcement-dialog");
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole("heading", { name: /Clinic closed tomorrow/ })).toBeVisible();
    await expect(dialog.getByTestId("announcement-dialog-cta")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    // Closed, it is kept under the bell -- read, and pinned with a lock.
    await expect(patient.getByText(/Kept under the bell/)).toBeVisible();
    await expect(patient.getByTestId("announcement-banner").first()).toBeVisible();
    await expect(patient.getByTestId("announcement-close")).toHaveCount(0);
    await patient.getByTestId("notification-bell").filter({ visible: true }).click();
    const pinned = patient
      .getByTestId("notification-panel")
      .filter({ visible: true })
      .getByTestId("notification-item")
      .filter({ hasText: "Clinic closed tomorrow" });
    await expect(pinned).toHaveAttribute("data-read", "true");
    await expect(pinned.getByTestId("notification-dismiss")).toHaveCount(0);
    await expect(pinned).toContainText("Pinned by the clinic");
    await patient.keyboard.press("Escape");

    // Once is once: the next visit shows the banner and leaves the pop-up shut.
    await expect
      .poll(async () => {
        const { data } = await adminClient()
          .from("announcement_receipts")
          .select("popup_seen_at")
          .eq("announcement_id", id)
          .maybeSingle();
        return !!data?.popup_seen_at;
      })
      .toBe(true);
    await patient.reload();
    await expect(patient.getByTestId("announcement-banner").first()).toBeVisible({ timeout: 60_000 });
    await patient.waitForTimeout(2500);
    await expect(dialog).toHaveCount(0);

    // And the route refuses a "close" it was told not to accept.
    const refused = await request.post(`${BASE}/api/announcements/receipt`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.patientB) },
      data: { id, action: "dismiss" },
    });
    expect(refused.status()).toBe(403);
    await patient.context().close();
  });

  test("ANN-005: End now takes it off the dashboard, and a hospital cannot write a receipt for a patient notice", async ({
    browser,
    request,
  }) => {
    const { data: live } = await adminClient()
      .from("announcements")
      .select("id")
      .like("title", `${PREFIX}%`)
      .limit(1)
      .single();
    const id = live?.id as string;

    const wrongRole = await request.post(`${BASE}/api/announcements/receipt`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.hospital) },
      data: { id, action: "seen" },
    });
    expect(wrongRole.status()).toBe(404);

    const ended = await asAdmin(request, "/api/admin/announcements/end", { id });
    expect(ended.status()).toBe(200);

    const patient = await pageFor(browser, QA_EMAILS.patientB);
    await patient.goto(`${BASE}/patient/dashboard`);
    await expect(patient.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(patient.getByTestId("announcement-bar")).toHaveCount(0);
    await patient.context().close();

    // Ending twice is refused rather than silently moving the end again.
    const again = await asAdmin(request, "/api/admin/announcements/end", { id });
    expect(again.status()).toBe(409);
  });

  test("ANN-006: the admin screen lists it, and the form builds a table and previews the banner", async ({ browser }) => {
    const page = await pageFor(browser, QA_EMAILS.admin, { width: 1440, height: 900 });
    await page.goto(`${BASE}/admin/dashboard?section=settings&tab=announcements`);
    const manager = page.getByTestId("announcements-manager");
    await expect(manager).toBeVisible({ timeout: 60_000 });
    await expect(
      page.getByTestId("announcements-ended").getByTestId("announcement-row").filter({ hasText: "Clinic closed tomorrow" })
    ).toHaveCount(1);

    await manager.getByRole("button", { name: "New notification" }).click();
    const form = page.getByTestId("announcement-form");
    await expect(form).toBeVisible();
    await form.getByLabel("Title").fill(`${PREFIX} Diwali wishes`);
    await expect(page.getByTestId("announcement-preview")).toContainText("Diwali wishes");

    const editor = page.getByTestId("announcement-body-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await editor.click();
    await page.keyboard.type("Wishing you a bright festival.");
    await page.keyboard.press("Enter");
    await form.getByRole("button", { name: "Insert table" }).click();
    await expect(editor.locator("table")).toHaveCount(1);
    await expect(form.getByRole("toolbar", { name: "Table tools" })).toBeVisible();
    await page.keyboard.type("Day");
    await page.screenshot({ path: "e2e/screenshots/announcements/admin-form.png", fullPage: true });

    await form.getByLabel("Therapists").check();
    await form.getByLabel("Words on the button").fill("Book a session");
    await expect(form.getByLabel("Patients", { exact: true }).last()).toBeVisible();
    await expect(page.getByTestId("announcement-window")).toContainText(/7 days later/);

    // Bell only, no banner: the defaults.
    await expect(form.getByLabel("The bell only")).toBeChecked();
    await expect(page.getByTestId("announcement-show-banner")).not.toBeChecked();
    await expect(page.getByTestId("announcement-preview-bell")).toContainText("Diwali wishes");

    await page.getByTestId("announcement-publish").click();
    await expect(
      page.getByTestId("announcements-live").getByTestId("announcement-row").filter({ hasText: "Diwali wishes" })
    ).toHaveCount(1, { timeout: 60_000 });
    await page.screenshot({ path: "e2e/screenshots/announcements/admin-list.png", fullPage: true });

    const { data: row } = await adminClient()
      .from("announcements")
      .select("audiences, body, cta_label, cta_targets, duration_minutes, published_at, auto_open, show_banner, recipient_mode")
      .eq("title", `${PREFIX} Diwali wishes`)
      .single();
    expect(row?.audiences).toEqual(["patient", "therapist"]);
    expect(row?.body).toContain('"table"');
    expect(row?.cta_label).toBe("Book a session");
    expect(row?.cta_targets).toMatchObject({ patient: { kind: "screen", key: "book" } });
    expect(row?.duration_minutes).toBe(7 * 24 * 60);
    expect(row?.published_at).not.toBeNull();
    expect(row).toMatchObject({ auto_open: false, show_banner: false, recipient_mode: "roles" });
    await page.context().close();
  });

  test("ANN-007: a notice to one named person reaches only them, counts until read, and can be dismissed", async ({
    browser,
    request,
  }) => {
    const admin = adminClient();
    const patientA = await profileIdFor(admin, QA_EMAILS.patientA);
    const id = await publish(request, {
      title: `${PREFIX} Please finish your health profile`,
      audiences: ["hospital"], // ignored: named people's own roles decide it
      recipientMode: "people",
      recipientIds: [patientA],
      ctaLabel: "",
      ctaTargets: {},
      showBanner: false,
    });

    const { data: saved } = await admin.from("announcements").select("audiences, recipient_mode").eq("id", id).single();
    expect(saved).toMatchObject({ audiences: ["patient"], recipient_mode: "people" });

    // The database says the same as the dashboards: B, a patient too, cannot
    // read it under their own session; A can.
    const asA = await rlsClientFor(QA_EMAILS.patientA);
    const asB = await rlsClientFor(QA_EMAILS.patientB);
    expect((await asA.from("announcements").select("id").eq("id", id)).data).toHaveLength(1);
    expect((await asB.from("announcements").select("id").eq("id", id)).data).toHaveLength(0);

    // Nor may B write a receipt against it.
    const bReceipt = await request.post(`${BASE}/api/announcements/receipt`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.patientB) },
      data: { id, action: "read" },
    });
    expect(bReceipt.status()).toBe(404);

    const other = await pageFor(browser, QA_EMAILS.patientB);
    await other.goto(`${BASE}/patient/dashboard`);
    await other.getByTestId("notification-bell").filter({ visible: true }).click({ timeout: 60_000 });
    await expect(other.getByTestId("notification-panel").filter({ visible: true })).not.toContainText("health profile");
    await other.context().close();

    // A: no pop-up (bell only), counted, "Only you".
    const page = await pageFor(browser, QA_EMAILS.patientA, { width: 390, height: 844 });
    await page.goto(`${BASE}/patient/dashboard`);
    const bell = page.getByTestId("notification-bell").filter({ visible: true });
    await expect(bell.getByTestId("notification-badge")).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("announcement-dialog")).toHaveCount(0);
    await bell.click();
    const item = page
      .getByTestId("notification-panel")
      .filter({ visible: true })
      .getByTestId("notification-item")
      .filter({ hasText: "Please finish your health profile" });
    await expect(item).toHaveAttribute("data-read", "false");
    await expect(item).toContainText("Only you");
    await page.screenshot({ path: "e2e/screenshots/announcements/patient-bell-phone.png" });

    // Opening it reads it, for the account.
    await item.getByRole("button", { name: "Read more" }).click();
    await expect(page.getByTestId("announcement-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(item).toHaveAttribute("data-read", "true");
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("announcement_receipts")
          .select("read_at")
          .eq("announcement_id", id)
          .eq("user_id", patientA)
          .maybeSingle();
        return !!data?.read_at;
      })
      .toBe(true);

    // Dismissed, it leaves the bell, and stays gone after a reload.
    await item.getByTestId("notification-dismiss").click();
    await expect(item).toHaveCount(0);
    await page.reload();
    await page.getByTestId("notification-bell").filter({ visible: true }).click({ timeout: 60_000 });
    await expect(
      page.getByTestId("notification-panel").filter({ visible: true }).getByTestId("notification-item").filter({ hasText: "health profile" })
    ).toHaveCount(0);
    await page.context().close();
  });

  test("NB-001: the notebook opens from its button with three tips, saves by itself, and keeps what was written", async ({ browser }) => {
    const page = await pageFor(browser, QA_EMAILS.patientA);
    await page.goto(`${BASE}/patient/dashboard`);
    await page.getByTestId("notebook-button").filter({ visible: true }).click({ timeout: 60_000 });
    const notebook = page.getByTestId("notebook");
    await expect(notebook).toBeVisible({ timeout: 30_000 });
    await expect(notebook).toHaveAttribute("data-stage", "open", { timeout: 15_000 });
    await expect(notebook.getByText("Only you can read this")).toBeVisible();

    // First time open: three short tips, each ringing the control it names.
    const tour = page.getByTestId("notebook-tour");
    await expect(tour).toContainText("Write anything");
    await tour.getByRole("button", { name: "Next" }).click();
    await expect(tour).toContainText("Pages, like a real notebook");
    await tour.getByRole("button", { name: "Next" }).click();
    await expect(tour).toContainText("It saves itself");
    await tour.getByRole("button", { name: "Got it" }).click();
    await expect(tour).toHaveCount(0);

    const editor = page.getByTestId("notebook-editor");
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await editor.click();
    await page.keyboard.type("Knee felt better after the stretches.");
    await expect(page.getByTestId("notebook-save-state")).toHaveText("Saved", { timeout: 20_000 });
    await expect(page.getByTestId("notebook-page-number")).toHaveText("Page 1 of 1");
    await page.screenshot({ path: "e2e/screenshots/announcements/notebook-desktop.png" });

    await notebook.getByRole("button", { name: "New page" }).click();
    await expect(page.getByTestId("notebook-page-number")).toHaveText("Page 2 of 2", { timeout: 20_000 });
    // One blank page at the end is enough.
    await notebook.getByRole("button", { name: "New page" }).click();
    await expect(page.getByTestId("notebook-page-number")).toHaveText("Page 2 of 2");

    // The tips do not come back on their own; "?" replays them.
    await page.getByTestId("notebook-tour-replay").click();
    await expect(tour).toContainText("Write anything");
    await tour.getByRole("button", { name: "Skip" }).click();
    await expect(tour).toHaveCount(0);

    await page.getByTestId("notebook-close").click();
    await expect(notebook).toHaveCount(0);

    // A fresh visit, on a phone: the page is still there.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByTestId("notebook-button").filter({ visible: true }).click({ timeout: 60_000 });
    await expect(page.getByTestId("notebook")).toHaveAttribute("data-stage", "open", { timeout: 15_000 });
    // Through the list of pages, which is how an old page is found again.
    await page.getByTestId("notebook").getByRole("button", { name: "All pages" }).click();
    await page.getByTestId("notebook-index").getByRole("button", { name: /Page 1/ }).click();
    await expect(page.getByTestId("notebook-editor")).toContainText("Knee felt better after the stretches.", {
      timeout: 30_000,
    });
    await page.screenshot({ path: "e2e/screenshots/announcements/notebook-phone.png" });
    await page.context().close();
  });

  test("NB-003: the notebook button is small, puts no tip over a phone page, and stays clear of the bottom of the screen", async ({ browser }) => {
    const page = await pageFor(browser, QA_EMAILS.patientB, { width: 390, height: 844 });
    await page.goto(`${BASE}/patient/dashboard`);
    await page.evaluate(() => window.localStorage.removeItem("mr-notebook-hint-v1"));
    await page.reload();
    // Visible only: while the page streams in, Next holds the new markup in
    // a hidden copy for a moment, and a strict lookup would find both.
    const button = page.getByTestId("notebook-button").filter({ visible: true });
    await expect(button).toBeVisible({ timeout: 60_000 });

    // On a laptop the tip appears beside it on a first visit. On a phone it
    // lay over the page being read, so there is none: seen on the laptop
    // first, so its absence below is not a tip that had yet to arrive.
    const tip = page.getByRole("note").filter({ hasText: "Use me for quick notes" });
    // On a page with room beside the notebook: it never lies over something
    // to read or tap (Chat to book ends well above it).
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/patient/dashboard/chat`);
    await expect(tip).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => window.localStorage.removeItem("mr-notebook-hint-v1"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/patient/dashboard`);
    await expect(button).toBeVisible({ timeout: 60_000 });
    await expect(tip).toBeHidden();

    // Above the phone's tab bar, never on it.
    const bar = await page.locator("[data-tabbar]").filter({ visible: true }).boundingBox();
    let box = await button.boundingBox();
    expect(box && bar && box.y + box.height <= bar.y).toBe(true);
    // 44 x 52, tilted a few degrees.
    expect(box!.width).toBeLessThanOrEqual(56);

    // Anything else that claims the bottom of the screen pushes it up.
    await page.evaluate(() => {
      const bar = document.querySelector("[data-tabbar]")!.getBoundingClientRect();
      const pinned = document.createElement("div");
      pinned.setAttribute("data-notebook-avoid", "");
      pinned.id = "e2e-pinned";
      Object.assign(pinned.style, { position: "fixed", left: "0", right: "0", height: "80px", bottom: `${window.innerHeight - bar.top}px`, background: "#eee" });
      document.body.appendChild(pinned);
    });
    const pinned = await page.locator("#e2e-pinned").boundingBox();
    await expect
      .poll(async () => {
        box = await button.boundingBox();
        return box ? box.y + box.height : Infinity;
      }, { timeout: 5_000 })
      .toBeLessThanOrEqual(pinned!.y);
    await page.screenshot({ path: "e2e/screenshots/announcements/notebook-lifted-phone.png" });
    await page.evaluate(() => document.getElementById("e2e-pinned")!.remove());

    // Words under it: it steps into the edge, so they can be read, and stays
    // one tap away. Still page, so the settle time has passed.
    await page.evaluate(() => {
      const words = document.createElement("p");
      words.id = "e2e-words";
      words.textContent = "Words someone is reading. ".repeat(80);
      Object.assign(words.style, { position: "fixed", inset: "auto 0 0 0", height: "60vh", overflow: "hidden", zIndex: "20", background: "#fff", margin: "0" });
      document.body.appendChild(words);
    });
    const slid = page.locator("[data-edge-tucked]");
    await expect(slid).toHaveCount(1, { timeout: 5_000 });
    await expect.poll(async () => 390 - ((await button.boundingBox())?.x ?? 0), { timeout: 5_000 }).toBeLessThanOrEqual(20);
    await button.click();
    await expect(page.getByRole("dialog").first()).toBeVisible({ timeout: 30_000 });
    await page.context().close();
  });

  test("NB-002: a notebook page is read by its owner and by nobody else", async ({ request }) => {
    const admin = adminClient();
    const ownerId = await profileIdFor(admin, QA_EMAILS.patientA);
    const { data: pages } = await admin
      .from("notebook_pages")
      .select("id, body")
      .eq("user_id", ownerId)
      .order("created_at", { ascending: true });
    expect(pages?.length).toBe(2);
    const pageId = pages?.[0].id as string;
    expect(pages?.[0].body).toContain("Knee felt better");

    // Another patient, asking for that page by id through the route.
    const cookie = await cookieHeaderFor(QA_EMAILS.patientB);
    const read = await request.get(`${BASE}/api/notebook?page=${pageId}`, { headers: { cookie } });
    expect(read.status()).toBe(404);
    const overwrite = await request.post(`${BASE}/api/notebook`, {
      headers: { cookie },
      data: { action: "save", id: pageId, content: { type: "doc", content: [] } },
    });
    expect(overwrite.status()).toBe(404);
    const remove = await request.post(`${BASE}/api/notebook`, {
      headers: { cookie },
      data: { action: "delete", id: pageId },
    });
    expect(remove.status()).toBe(200);
    const { count: still } = await admin
      .from("notebook_pages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ownerId);
    expect(still).toBe(2);

    // Nobody signed in at all.
    expect((await request.get(`${BASE}/api/notebook`)).status()).toBe(401);
    // An admin account has no notebook, and no way to list anybody's.
    const asAdminRead = await request.get(`${BASE}/api/notebook`, {
      headers: { cookie: await cookieHeaderFor(QA_EMAILS.admin) },
    });
    expect(asAdminRead.status()).toBe(403);

    // And the database says the same without the route: with their own
    // session and RLS, another patient and an admin both read zero rows.
    for (const email of [QA_EMAILS.patientB, QA_EMAILS.admin, QA_EMAILS.therapistA]) {
      const client = await rlsClientFor(email);
      const { data, error } = await client.from("notebook_pages").select("id").eq("user_id", ownerId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
      const write = await client.from("notebook_pages").insert({ user_id: ownerId, body: null }).select("id");
      expect(write.error).not.toBeNull();
    }
    const own = await (await rlsClientFor(QA_EMAILS.patientA)).from("notebook_pages").select("id");
    expect(own.data?.length).toBe(2);
  });
});
