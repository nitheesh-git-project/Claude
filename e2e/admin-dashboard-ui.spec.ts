// Suites A, B, C and K driven through a real browser: the reorganised
// dashboard's structure, its URL state, what a double-click does to a real
// button, and whether the page holds together on a phone.
//
// This is the only spec in the suite that opens a page -- everything else
// talks to the API directly, per this project's original QA scope decision.
// It exists because the reorganisation's whole risk surface *is* the UI.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, profileIdFor } from "./helpers";
import { ADMIN_SECTIONS } from "../src/lib/adminNav";
import { openFold } from "./foldHelpers";

async function signInAsAdmin(page: Page) {
  // The session is minted in Node and injected, rather than typed into the
  // login form -- see browserCookiesFor(). What is under test here is the
  // dashboard, not the login page.
  await page.context().addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await page.goto(`${BASE}/admin/dashboard`);
  await expect(page.getByRole("heading", { level: 1, name: /Today/ })).toBeVisible({
    timeout: 60_000,
  });
}

// Every test signs in afresh in its own browser context and none reads what
// another wrote (the one save it clicks writes the value already there), so
// the quality gate divides this file across the admin runner's shards
// (scripts/ci/runner-shards.json, splitFiles). Locally, with one worker, it
// still runs top to bottom.
test.describe.configure({ mode: "parallel" });

test.describe("Suites A/B/C/K: the admin dashboard in a browser", () => {
  test.beforeAll(async () => {
    // Every test here walks all eight sections, which only a full-access admin
    // can see. Stated as a precondition so a narrowed scope fails loudly
    // here instead of surfacing as "the Money button doesn't exist".
    const admin = adminClient();
    const id = await profileIdFor(admin, QA_EMAILS.admin);
    await admin.from("profiles").update({ admin_scope: "full" }).eq("id", id);
  });

  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await signInAsAdmin(page);
  });

  test("B-001: every section and sub-tab opens and writes itself to the URL", async ({ page }) => {
    for (const section of ADMIN_SECTIONS) {
      await page
        .getByRole("button", { name: new RegExp(`^${section.label}`) })
        .first()
        .click();
      for (const tab of section.tabs) {
        // Today -> Activity is limitedScopesOnly: a Master Admin reads the
        // whole log in the Logs section and deliberately does not get this
        // entry, so the button this loop waits for is correctly absent.
        // Signed in as the full admin, skipping it is the test agreeing with
        // the nav rather than being weakened.
        if (tab.limitedScopesOnly) continue;
        // The first sub-tab is already selected by opening the section; the
        // rest are clicked. Both paths must end with the same URL contract.
        if (tab !== section.tabs[0]) {
          await page
            .getByRole("button", { name: new RegExp(`^${tab.label}`) })
            .first()
            .click();
        }
        await expect(page).toHaveURL(
          new RegExp(`section=${section.key}&tab=${tab.key}`),
          { timeout: 10_000 }
        );
        // Something rendered -- a section heading is always present.
        await expect(
          page.getByRole("heading", { level: 1, name: new RegExp(section.label) })
        ).toBeVisible();
      }
    }
  });

  test("B-002/B-004: a deep link lands on that screen, and a reload keeps it", async ({ page }) => {
    await page.goto(`${BASE}/admin/dashboard?section=money&tab=payouts`);
    await expect(page.getByRole("heading", { level: 1, name: /Money/ })).toBeVisible();
    await expect(page.getByTestId("pay-therapists")).toBeVisible();

    await page.reload();
    // This is the fix for the old behaviour, where every action bounced the
    // admin back to the first tab.
    await expect(page).toHaveURL(/section=money&tab=payouts/);
    await expect(page.getByTestId("pay-therapists")).toBeVisible();
  });

  test("B-003: Back walks the tab history", async ({ page }) => {
    await page.getByRole("button", { name: /^Sessions/ }).first().click();
    await page.getByRole("button", { name: /^Therapist rota/ }).first().click();
    await page.getByRole("button", { name: /^Prices & areas/ }).first().click();
    await expect(page).toHaveURL(/section=catalog/);

    await page.goBack();
    await expect(page).toHaveURL(/section=sessions&tab=roster/);
    await page.goBack();
    await expect(page).toHaveURL(/section=sessions&tab=schedule/);
  });

  test("B-006/B-007: a nonsense URL falls back instead of rendering nothing", async ({ page }) => {
    await page.goto(`${BASE}/admin/dashboard?section=nonsense&tab=alsononsense`);
    await expect(page.getByRole("heading", { level: 1, name: /Today/ })).toBeVisible();

    // A real section with a sub-tab that doesn't belong to it.
    await page.goto(`${BASE}/admin/dashboard?section=money&tab=roster`);
    await expect(page.getByRole("heading", { level: 1, name: /Money/ })).toBeVisible();
    await expect(page).toHaveURL(/section=money/);
  });

  test("A-011/A-032: All Sessions shows both modes and filters to one", async ({ page }) => {
    await page.goto(`${BASE}/admin/dashboard?section=sessions&tab=all`);
    await expect(page.getByRole("heading", { level: 2, name: /^All Sessions/ })).toBeVisible();

    const rowCountText = await page.locator("h2", { hasText: "All Sessions" }).innerText();
    expect(rowCountText).toMatch(/\d+ of \d+/);

    // Filtering to home visits must not error and must keep the table.
    await page.getByRole("combobox", { name: "Filter by delivery mode" }).selectOption("home_visit");
    await expect(page.getByRole("table")).toBeVisible();
    await page.getByRole("combobox", { name: "Filter by delivery mode" }).selectOption("all");

    // The unassigned filter is the one an admin actually reaches for.
    await page.getByRole("combobox", { name: "Filter by status" }).first().selectOption("unassigned");
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("A-045: a patient opens as an overlay, and direct navigation renders the page", async ({
    page,
  }) => {
    // A *direct* load of a detail route renders the whole dashboard (~49
    // queries) and the overlay on top -- by design, so the two ways in are
    // pixel-identical. On a machine that serves a plain dashboard in 8-12s
    // that does not fit the 20s expect budget, and this failed at 21.1s three
    // runs running: a red line describing a working product.
    test.setTimeout(180_000);
    const admin = adminClient();
    const patientId = await profileIdFor(admin, QA_EMAILS.patientA);

    await page.goto(`${BASE}/admin/dashboard/patients/${patientId}`);
    // Located by role and name, never by bare text. This page now renders the
    // *real* dashboard behind the overlay (see AdminDetailDashboard), and the
    // dashboard mounts all 34 screens at once behind `hidden` -- so a loose
    // `getByText("Health Profile")` also matches the scope blurbs and the
    // Health Profile chips, and fails on a strict-mode violation describing a
    // working page.
    await expect(
      page.getByRole("link", { name: /The patient.s answers, who can see the profile/ })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Personal Details" })
    ).toBeVisible();
  });

  test("C-001/C-002: spamming a save button produces exactly one request", async ({ page }) => {
    await page.goto(`${BASE}/admin/dashboard?section=settings&tab=booking`);
    const card = await openFold(page, "booking-when");

    const requests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/admin/update-setting") && r.method() === "POST") {
        requests.push(r.url());
      }
    });

    // Save has nothing to do until a box changes. Put back what was there.
    const box = card.getByLabel("Online booking lead time, in hours");
    const before = await box.inputValue();
    await box.fill(String(Number(before) + 1));
    const save = card.getByRole("button", { name: /^Sav/ });
    await expect(save).toBeEnabled();
    // Ten clicks as fast as Playwright will issue them.
    await Promise.all(
      Array.from({ length: 10 }, () => save.click({ force: true, noWaitAfter: true }))
    );
    await page.waitForTimeout(3_000);

    expect(
      requests.length,
      `${requests.length} save requests were sent by a burst of clicks`
    ).toBe(1);
    await box.fill(before);
    await save.click();
    await expect(card.getByText("Saved.")).toBeVisible({ timeout: 30_000 });
  });

  test("K-004: the page does not scroll sideways on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const url of [
      `${BASE}/admin/dashboard?section=sessions&tab=all`,
      `${BASE}/admin/dashboard?section=money&tab=summary`,
      `${BASE}/admin/dashboard?section=programmes&tab=all`,
    ]) {
      await page.goto(url);
      await page.waitForTimeout(1_000);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      // Wide tables scroll inside their own container; the body must not.
      expect(overflow, `${url} overflows the viewport by ${overflow}px`).toBeLessThanOrEqual(2);
    }
  });

  test("approvals are their own screen, and the patients screen is a directory", async ({
    page,
  }) => {
    await page.goto(`${BASE}/admin/dashboard?section=today&tab=approvals`);
    await expect(page.getByRole("heading", { name: "Pending Approvals" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: "Profile Change Requests" })).toBeVisible();
    // The duplicate session list that used to sit under the approvals is
    // gone -- sessions live in Sessions, and nowhere else.
    await expect(page.getByRole("heading", { name: "All Bookings" })).toHaveCount(0);

    await page.goto(`${BASE}/admin/dashboard?section=people&tab=patients`);
    await expect(page.getByRole("heading", { level: 2, name: /^Patients/ })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Pending Approvals" }).filter({ visible: true })
    ).toHaveCount(0);
  });

  test("All Sessions remembers its filters and bounds what it paints", async ({ page }) => {
    await page.goto(`${BASE}/admin/dashboard?section=sessions&tab=all`);
    await expect(page.getByRole("heading", { level: 2, name: /^All Sessions/ })).toBeVisible();

    // A choice made before React has hydrated the select is dropped (the
    // controlled value snaps back), so choose until the screen says a filter
    // is active -- only React's own state draws "Clear filters".
    const mode = page.getByRole("combobox", { name: "Filter by delivery mode" });
    await expect(async () => {
      await mode.selectOption("home_visit");
      await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    // A reload is the test: a filter an admin has to re-set on every visit is
    // the friction this removes.
    await page.reload();
    await expect(page.getByRole("heading", { level: 2, name: /^All Sessions/ })).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      page.getByRole("combobox", { name: "Filter by delivery mode" })
    ).toHaveValue("home_visit");

    // Clearing puts it back, and the cleared state is what persists next.
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.reload();
    await expect(page.getByRole("combobox", { name: "Filter by delivery mode" })).toHaveValue(
      "all"
    );

    // Never more rows in the DOM than the cap, however many match.
    const painted = await page.getByRole("row").count();
    expect(painted).toBeLessThanOrEqual(201 + 1);
  });

  // Home is one To-do list. Every link out of it has to land somewhere that
  // can actually action the work.
  test("Home's To-do links land on a screen that can act on them", async ({ page }) => {
    // One full admin dashboard load per screen Today links to, each 5-10s
    // against a hosted project.
    test.setTimeout(300_000);
    await page.goto(`${BASE}/admin/dashboard?section=today&tab=overview`);
    await expect(page.getByRole("heading", { name: "To do" })).toBeVisible();

    // Every in-page link, not just the first: a dead tab key silently falls
    // back to the section's first screen, so a broken link looks like a
    // working one unless the destination is actually checked. Two of these
    // pointed at tabs that had never existed.
    const hrefs = [
      ...new Set(
        await page
          .locator('a[href*="section="]')
          .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))
      ),
    ].filter(Boolean);
    expect(hrefs.length).toBeGreaterThan(0);

    // One visit per screen: Today links the same section/tab many times with
    // different filters, and against a hosted project each admin load is
    // 5-10s, so visiting every link outran the timeout without testing more.
    const byScreen = new Map<string, string>();
    for (const href of hrefs) {
      const p = new URL(href, BASE).searchParams;
      const key = `${p.get("section")}/${p.get("tab")}`;
      if (!byScreen.has(key)) byScreen.set(key, href);
    }

    for (const href of byScreen.values()) {
      const target = new URL(href, BASE).searchParams;
      // Only the address it settles on is checked, so there is no need to
      // wait for every image on a dashboard to load.
      await page.goto(`${BASE}${href}`, { waitUntil: "domcontentloaded" });
      const landed = new URL(page.url()).searchParams;
      expect(
        `${landed.get("section")}/${landed.get("tab")}`,
        `${href} did not land on the screen it names`
      ).toBe(`${target.get("section")}/${target.get("tab")}`);
    }
  });

  test("K-HPL:  every option on Settings -> Health Profile layout explains itself with a sample preview", async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin/dashboard?section=settings&tab=profile-layout`);
    const open = page.getByRole("button", { name: "What is this? See a preview" });
    await expect(open.first()).toBeVisible({ timeout: 60_000 });
    // One per option on the kind shown, locked ones included.
    await page.getByTestId("graph-lines").locator("> summary").click();
    const rows = await page.locator("li[data-widget]").count();
    expect(await open.count()).toBe(rows);
    await open.first().click();
    const guide = page.getByTestId("widget-guide");
    await expect(guide).toHaveCount(1);
    await expect(guide).toContainText("What it is");
    await expect(guide).toContainText("Why it helps");
    await expect(guide).toContainText("How it gets filled in");
    await expect(guide).toContainText("What the patient sees · sample");
    // One at a time: opening another closes the first.
    await open.nth(1).click();
    await expect(guide).toHaveCount(1);
    await page.getByRole("button", { name: "Hide the explanation" }).click();
    await expect(guide).toHaveCount(0);
    await ctx.close();
  });
});
