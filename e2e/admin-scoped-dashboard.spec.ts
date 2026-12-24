// Suite S -- the scoped admin dashboards.
//
// Four admin scopes have existed since access was split up, but for a long
// time only one dashboard did: operations, finance and clinical all landed
// on a Today screen built for a full admin. The sidebar hid the sections
// they could not open, and everything else on that screen carried on as if
// it were a full admin's -- quick actions linking into sections they cannot
// reach (findTab silently redirects, so the link looks like it worked), a
// "needs a person" figure summing queues the list beneath it had already
// filtered out, and four headline figures asking a full admin's questions.
//
// src/lib/adminHome.ts decides all of that now, once, for all four scopes,
// and src/lib/adminHome.test.ts holds the invariants without a browser.
// What only a browser can check is that the page is actually wired to it --
// that the scope in the database reaches the rendered screen at all.
import { test, expect, type Page } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  adminClient,
  browserCookiesFor,
  cookieHeaderFor,
  profileIdFor,
  rlsClientFor,
  setQaAdminScope,
} from "./helpers";

/** The ?section= a link on the dashboard points at -- the only part of a
 *  dashboard href that scope decides. */
function sectionOf(href: string): string | null {
  return new URL(href, BASE).searchParams.get("section");
}

/**
 * Only what is actually on screen.
 *
 * Two things make a bare getByText useless on this dashboard, and both look
 * like product bugs when they bite. Every opened screen stays mounted behind
 * `hidden` (AdminShell keeps a half-typed filter alive across tab changes),
 * so "Owed to therapists" also matches the Money glossary's own term list.
 * And the navigation is rendered once per width -- phone top bar and
 * shortcuts, laptop rail, desktop sidebar -- so the *first* match for the
 * dashboard's name is the phone top bar, which is `lg:hidden` at this
 * viewport.
 */
function onScreen(page: Page, text: string) {
  return page.getByText(text, { exact: true }).filter({ visible: true });
}

async function quickActionSections(page: Page): Promise<string[]> {
  const links = page.locator('section:has(h2:has-text("Quick actions")) a').filter({ visible: true });
  await expect(links.first()).toBeVisible({ timeout: 60_000 });
  const hrefs = await links.evaluateAll((els) =>
    els.map((e) => (e as HTMLAnchorElement).getAttribute("href") ?? "")
  );
  return hrefs.map(sectionOf).filter((s): s is string => s !== null);
}

// What each scope's sidebar offers. Finance carries Sessions at `view`:
// they open it and read it, and every mutating control is absent while the
// routes refuse them regardless -- so it belongs in this list (the sidebar
// does show it) even though S-004 below proves they cannot change anything
// in it.
const SECTIONS_BY_SCOPE: Record<string, string[]> = {
  operations: ["today", "sessions", "programmes", "people", "catalog"],
  // Programmes at view: the list, never the approval queue (S-00x below).
  finance: ["today", "sessions", "programmes", "people", "money"],
  clinical: ["today", "sessions", "programmes", "people"],
};

// The figure each scope's Today leads with -- its own work, not a full
// admin's. A finance admin used to open on "Sessions today".
const LEAD_FIGURE: Record<string, string> = {
  operations: "Unassigned sessions",
  finance: "Owed to therapists",
  clinical: "Recommendations",
};

// What each dashboard calls itself, in the sidebar brand and the header
// eyebrow (ADMIN_SCOPE_LABELS). Four dashboards that all said "Admin Panel"
// left an admin working out which one they were on from which sidebar
// entries were missing.
const DASHBOARD_NAME: Record<string, string> = {
  full: "Master Admin",
  operations: "Operations",
  finance: "Finance",
  clinical: "Clinical",
};

/** A WebSocket-connection console error naming a host this sandbox blocks.
 *
 *  The browser here reaches Supabase through an egress proxy whose CA it does
 *  not trust for WebSockets (`ERR_CERT_AUTHORITY_INVALID`), and an offline
 *  sandbox gives `ERR_CONNECTION_RESET` instead -- either way it is the
 *  environment, not the app. Matched on the URL's host rather than on the
 *  error text, so a genuine app-origin socket failure is never swallowed.
 */
function isBlockedExternalSocketError(text: string): boolean {
  if (!/WebSocket connection to/.test(text)) return false;
  const url = text.match(/wss?:\/\/[^'"\s]+/)?.[0];
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    return host !== "localhost" && host !== "127.0.0.1" && host !== "::1";
  } catch {
    return false;
  }
}

test.describe("Suite S: scoped admin dashboards", () => {
  for (const scope of ["operations", "finance", "clinical"]) {
    test(`S-00${["operations", "finance", "clinical"].indexOf(scope) + 1}: a ${scope} admin opens on their own work, with nowhere dead to tap`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      const admin = adminClient();
      const adminId = await profileIdFor(admin, QA_EMAILS.admin);
      const context = await browser.newContext();

      try {
        await setQaAdminScope(admin, adminId, scope);
        await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
        const page = await context.newPage();
        await page.goto(`${BASE}/admin/dashboard`);

        // The scope reached the render at all: its own lead figure is on
        // screen. Deliberately not an exact count -- clinical's lead figure
        // and its primary quick action are both called "Recommendations",
        // which is correct and would make an exact count a trap. *Which*
        // figure a scope leads with is asserted without a browser, in
        // src/lib/adminHome.test.ts.
        await expect(onScreen(page, LEAD_FIGURE[scope]).first()).toBeVisible({ timeout: 60_000 });

        // ...and the dashboard says which one it is, in both places: the
        // sidebar brand and the header eyebrow above the section title. A
        // Queues group can carry the same word (the Clinical queue, when
        // clinical work is waiting) and is not either of them.
        await expect(
          onScreen(page, DASHBOARD_NAME[scope]).and(page.locator(":not([data-queue-group])"))
        ).toHaveCount(2);

        // Every quick action lands somewhere this scope may go. Before, they
        // were hardcoded at Sessions and Money for everybody.
        const targets = await quickActionSections(page);
        expect(targets.length).toBeGreaterThan(0);
        for (const target of targets) {
          expect(SECTIONS_BY_SCOPE[scope], `${scope} was offered ${target}`).toContain(target);
        }

        // ...and the screen says why the sidebar is shorter than a
        // colleague's, rather than leaving a missing section reading as a
        // fault.
        await expect(page.getByRole("heading", { name: "Your access" })).toBeVisible();
      } finally {
        await context.close();
        // Explicitly back to full rather than to whatever was read a moment
        // ago -- an interrupted earlier run must not make a narrowing
        // permanent for every later spec. Same reasoning as F-004.
        await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      }
    });
  }

  test("S-004: a full admin is told nothing about access, and keeps every action", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    const context = await browser.newContext();

    try {
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const page = await context.newPage();
      await page.goto(`${BASE}/admin/dashboard`);

      await expect(onScreen(page, "Sessions today")).toHaveCount(1, { timeout: 60_000 });
      // A full admin's dashboard names itself too -- "Master Admin", not a
      // generic "Admin Panel" that says nothing about which of the four
      // this is. Two on screen; the copy in Team & Access's scope picker is
      // on a screen nobody has opened and does not count.
      await expect(onScreen(page, DASHBOARD_NAME.full)).toHaveCount(2);
      // Nothing is withheld, so there is nothing to account for -- a card
      // saying "you can open everything" is a line nobody needs to read.
      await expect(page.getByRole("heading", { name: "Your access" })).toHaveCount(0);
      expect(await quickActionSections(page)).toContain("money");
    } finally {
      await context.close();
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
    }
  });

  test("S-005: spamming the sidebar leaves the dashboard saying the same thing", async ({
    browser,
  }) => {
    // Nothing this feature added is a button that writes -- the Today screen
    // is a render. What it can still get wrong is identity under churn: the
    // header eyebrow and the sidebar brand re-render on every tab change
    // (AdminShell keeps every opened screen mounted and swaps which is hidden), so
    // a name that duplicated or vanished after enough navigations would be
    // a real defect nobody would find by clicking twice.
    test.setTimeout(180_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    const context = await browser.newContext();

    const consoleErrors: string[] = [];
    try {
      await setQaAdminScope(admin, adminId, "operations");
      await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const page = await context.newPage();
      // A duplicate React key -- two stat cells sharing a label, two quick
      // actions sharing href+label -- is a console error and nothing else.
      // It renders three figures where four were computed and says so only
      // here.
      //
      // Requests are split by host rather than ignored wholesale. This
      // sandbox blocks the *browser* from reaching Supabase (AGENTS.md's
      // third environment note), so RealtimeRefresh's socket dies with
      // ERR_CONNECTION_RESET on every run and says nothing about the app.
      // A failed request to the app's own origin is a real fault and still
      // fails this test -- unless it is a prefetch the click spam itself
      // cancelled, which the handler below is careful to tell apart.
      const blockedExternal: string[] = [];
      page.on("requestfailed", (req) => {
        const host = new URL(req.url()).hostname;
        if (host !== "localhost" && host !== "127.0.0.1") {
          blockedExternal.push(req.url());
          return;
        }
        // A cancelled request is not a failed one. `requestfailed` fires for
        // both, and Next prefetches an RSC payload (`?_rsc=`) for every Link
        // that enters the viewport -- then aborts the ones a navigation or a
        // screen swap supersedes. Clicking the sidebar two dozen times
        // without settling is exactly that, by design: this test spams it on
        // purpose, so every run produces a handful of ERR_ABORTED prefetches
        // and none of them describes anything a person would ever see. A
        // genuine app-origin failure -- a 500, a connection reset, a script
        // that did not load -- still fails this test, and so does an aborted
        // request that is not a prefetch.
        const errorText = req.failure()?.errorText ?? "";
        const isSupersededPrefetch =
          errorText === "net::ERR_ABORTED" && req.url().includes("_rsc=");
        if (isSupersededPrefetch) {
          blockedExternal.push(req.url());
          return;
        }
        consoleErrors.push(`request failed: ${req.url()} - ${errorText}`);
      });
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        const text = m.text();
        // "Failed to load resource" is the console half of a requestfailed
        // that the listener above has already judged on its host.
        if (text.startsWith("Failed to load resource")) return;
        // A WebSocket that never opens arrives on the console channel only --
        // it is not a `requestfailed` -- so the host split above never saw
        // it, and RealtimeRefresh's socket dying took this test red on every
        // run in a sandbox that cannot reach Supabase from the browser. The
        // same host rule is applied here rather than ignoring the message
        // wholesale: a socket to the app's own origin failing is a real
        // fault and still fails this test.
        if (isBlockedExternalSocketError(text)) {
          blockedExternal.push(text);
          return;
        }
        consoleErrors.push(text);
      });
      page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));

      await page.goto(`${BASE}/admin/dashboard`);
      await expect(onScreen(page, "Unassigned sessions").first()).toBeVisible({ timeout: 60_000 });

      // The nav is in the DOM once per width (phone shortcuts, laptop rail,
      // desktop sidebar), so a bare .first() picks one that is hidden at
      // this width and the click waits for it forever. Only one is visible.
      const sidebar = page.locator("nav").filter({ visible: true }).first();
      // Anchored regex, not an exact name: a section carrying a queue badge
      // reads "Sessions\n1" to the accessibility tree, so an exact match
      // finds nothing the moment the clinic has work waiting -- which is
      // every real dashboard. `.first()` then takes the section button
      // rather than the same-named sub-tab below it.
      const sectionButton = (label: string) =>
        sidebar.getByRole("button", { name: new RegExp(`^${label}\\b`) }).first();

      const sections = ["Sessions", "People", "Prices & areas", "Home"];
      for (let round = 0; round < 6; round++) {
        for (const label of sections) {
          // No awaiting settle between clicks on purpose: this is the
          // double- and triple-tap a person actually does on a slow page.
          await sectionButton(label).click({ timeout: 15_000 });
        }
      }

      // Back on a known screen, the dashboard still names itself exactly
      // twice -- not zero (unmounted), not four (duplicated).
      await sectionButton("Home").click({ timeout: 15_000 });
      await expect(onScreen(page, "Operations")).toHaveCount(2);
      await expect(onScreen(page, "Unassigned sessions").first()).toBeVisible();

      // The URL agrees with what is on screen, rather than trailing the
      // clicks -- navigate() writes it with pushState on every change.
      expect(new URL(page.url()).searchParams.get("section")).toBe("today");

      // ...and a spammed section a scope cannot open is still not reachable
      // by typing it, after all that churn.
      await page.goto(`${BASE}/admin/dashboard?section=money&tab=payouts`);
      await expect(onScreen(page, "Unassigned sessions").first()).toBeVisible({ timeout: 60_000 });

      if (blockedExternal.length > 0) {
        console.log(
          `note: ${blockedExternal.length} request(s) to hosts this sandbox blocks (browser -> Supabase), ignored`
        );
      }
      expect(consoleErrors, `console errors:\n${consoleErrors.join("\n")}`).toEqual([]);
    } finally {
      await context.close();
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
    }
  });

  test("S-007: finance reads Sessions and cannot change one", async ({ browser }) => {
    // The one grant that is neither all nor nothing. Two halves have to hold
    // together: the screen opens (or the level is a lie), and every route
    // under it refuses (or the level is decoration that a forgotten button
    // could undo). requireAdminScope asks for `manage`, which is what makes
    // the second half true at every route rather than only the ones a screen
    // remembered to gate.
    test.setTimeout(120_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    const context = await browser.newContext();

    try {
      await setQaAdminScope(admin, adminId, "finance");
      await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const page = await context.newPage();
      await page.goto(`${BASE}/admin/dashboard?section=sessions&tab=all`);

      // It opens and stays open: a section this scope could not reach would
      // fall back to Today rather than render.
      await expect(onScreen(page, "All sessions").first()).toBeVisible({ timeout: 60_000 });

      // The screens that are nothing but actions are not offered at all --
      // hiding every control on those leaves a heading over an empty page.
      const hrefs = await page
        .locator('[href*="section=sessions"]')
        .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
      for (const href of hrefs) {
        expect(href, "finance was offered an action-only Sessions screen").not.toContain("tab=new");
        expect(href, "finance was offered an action-only Sessions screen").not.toContain(
          "tab=recommendations"
        );
      }
      // Programmes is read-only for finance too: the list, never the
      // approval queue, which is nothing but decisions.
      const programmeHrefs = await page
        .locator('[href*="tab=programmes"], [href*="section=programmes"]')
        .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
      for (const href of programmeHrefs) {
        expect(href, "finance was offered the approval queue").not.toMatch(/(sub|tab)=review/);
      }
      // ...and the chip row under Programmes has no Recommendations chip.
      await expect(page.getByRole("button", { name: /^Recommendations/ }).filter({ visible: true })).toHaveCount(0);

      // And the routes refuse regardless of what any screen shows.
      const cookie = await cookieHeaderFor(QA_EMAILS.admin);
      for (const route of [
        "/api/admin/assign-appointment",
        "/api/admin/update-appointment",
        "/api/admin/create-booking",
      ]) {
        const res = await fetch(`${BASE}${route}`, {
          method: "POST",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        expect(res.status, `${route} let a view-only finance admin through`).toBe(403);
      }
    } finally {
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      await context.close();
    }
  });

  test("S-009: finance reads People and is shown no button it cannot press", async ({ browser }) => {
    // The other half of S-007 for People. Finance holds People at `view`:
    // every control that changes a person is requireAdminScope("people"), so
    // the patient's page shows their status as text and a sentence saying
    // who can change it, the Approvals count is not theirs to work, and the
    // routes refuse regardless of what any screen draws.
    test.setTimeout(180_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    const patientId = await profileIdFor(admin, QA_EMAILS.patientA);
    const context = await browser.newContext();

    try {
      await setQaAdminScope(admin, adminId, "finance");
      await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const page = await context.newPage();
      await page.goto(`${BASE}/admin/dashboard/patients/${patientId}`);

      await expect(
        page.getByTestId("read-only-desk-note").filter({ visible: true }).first()
      ).toContainText("Your desk can read this page. Operations or Clinical make changes.", {
        timeout: 90_000,
      });
      await expect(page.getByTestId("patient-status-text").filter({ visible: true })).toBeVisible();
      // "Reset password (send sign-in link)" -- not the pre-launch debug bar's
      // "Reset data" above every page, which the server gates on its own.
      for (const name of ["Suspend Account", "Reactivate Account", /Reset password|sign-in link/i]) {
        await expect(
          page.getByRole("button", { name }).filter({ visible: true }),
          `finance was offered ${String(name)} on a patient`
        ).toHaveCount(0);
      }

      // Today's Approvals are not finance's work, so they are not in the
      // queues it is told are waiting.
      await page.goto(`${BASE}/admin/dashboard?section=today&tab=overview`);
      await expect(onScreen(page, "Queues").first()).toBeVisible({ timeout: 60_000 });
      await expect(onScreen(page, "Accounts waiting to be approved")).toHaveCount(0);
      await expect(onScreen(page, "Health Profile answers to review")).toHaveCount(0);

      // The Health Profile reviews screen opens for reading, with no buttons.
      await page.goto(`${BASE}/admin/dashboard?section=today&tab=health-reviews`);
      await expect(
        page.getByTestId("health-profile-reviews").filter({ visible: true })
      ).toBeVisible({ timeout: 60_000 });
      await expect(
        page.getByTestId("health-profile-reviews").getByRole("button", { name: "Approve" })
      ).toHaveCount(0);

      // And the routes refuse regardless.
      const cookie = await cookieHeaderFor(QA_EMAILS.admin);
      for (const route of [
        "/api/admin/approve-account",
        "/api/admin/set-patient-active",
        "/api/admin/update-patient-contact",
        "/api/admin/condition-requests/decide",
        "/api/admin/condition-access/decide",
      ]) {
        const res = await fetch(`${BASE}${route}`, {
          method: "POST",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        expect(res.status, `${route} let a view-only finance admin through`).toBe(403);
      }
    } finally {
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      await context.close();
    }
  });

  test("S-008: Logs is Master Admin's, and its floor holds at the route", async ({
    browser,
  }) => {
    // Two halves, and the second is the one that matters: the section being
    // absent from a sidebar is presentation, and a session cookie can post
    // to any route directly. The retention floor is checked here as well as
    // in the unit tests because the route is where a browser can reach it.
    test.setTimeout(120_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    const context = await browser.newContext();

    try {
      for (const scope of ["operations", "finance", "clinical"] as const) {
        await setQaAdminScope(admin, adminId, scope);
        await context.clearCookies();
        await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
        const page = await context.newPage();

        // Typed straight into the URL: it lands on a screen this scope can
        // open rather than on a heading over nothing.
        await page.goto(`${BASE}/admin/dashboard?section=logs&tab=all`);
        // The screen, not the words. AdminShell names the tab it refused in
        // an amber line -- "All Activity is not part of your access" -- which
        // is the behaviour that replaced a silent redirect, so a bare text
        // match now finds the refusal and reads it as the leak. The heading
        // is what only the real screen renders.
        await expect(
          page.getByRole("heading", { name: "All Activity", exact: true })
        ).toHaveCount(0);
        // And nothing of the log itself came with it.
        await expect(page.getByRole("heading", { name: /Archive & Clear/ })).toHaveCount(0);

        const cookie = await cookieHeaderFor(QA_EMAILS.admin);
        for (const route of ["/api/admin/activity-log", "/api/admin/clear-activity-log"]) {
          const res = await fetch(`${BASE}${route}`, {
            method: "POST",
            headers: { Cookie: cookie, "Content-Type": "application/json" },
            body: JSON.stringify({ olderThanDays: 365, confirm: "CLEAR LOGS" }),
          });
          expect(res.status, `${route} let a ${scope} admin through`).toBe(403);
        }
        await page.close();
      }

      // And as a Master Admin, the floor refuses a cutoff inside the
      // protected window -- the case that would let somebody act and then
      // remove the record of having acted.
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      await context.clearCookies();
      await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const cookie = await cookieHeaderFor(QA_EMAILS.admin);

      const tooRecent = await fetch(`${BASE}/api/admin/clear-activity-log`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ olderThanDays: 1, confirm: "CLEAR LOGS" }),
      });
      expect(tooRecent.status, "a one-day cutoff was accepted").toBe(400);

      const unconfirmed = await fetch(`${BASE}/api/admin/clear-activity-log`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ olderThanDays: 365 }),
      });
      expect(unconfirmed.status, "a clear went through with no typed phrase").toBe(400);

      // The count is a read and must answer, so the preview and the refusals
      // above cannot be the same check wearing two hats.
      const preview = await fetch(`${BASE}/api/admin/clear-activity-log`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "preview", olderThanDays: 365 }),
      });
      expect(preview.status).toBe(200);
      expect(typeof (await preview.json()).count).toBe("number");
    } finally {
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
      await context.close();
    }
  });

  test("S-010: an operations admin is not sent money or evidence it is not shown", async () => {
    // Hiding is not withholding: every prop of a server-rendered screen
    // reaches the browser. An operations admin is not shown the Risk
    // evidence trails or the books' side of a session, so neither may be in
    // the page at all (page.tsx, redactMoney.ts). And their own token, which
    // reaches PostgREST past every route guard, reads no payment and writes
    // no promo code (is_money_admin() in schema.sql).
    test.setTimeout(120_000);
    const admin = adminClient();
    const adminId = await profileIdFor(admin, QA_EMAILS.admin);
    try {
      await setQaAdminScope(admin, adminId, "operations");

      const cookie = await cookieHeaderFor(QA_EMAILS.admin);
      const res = await fetch(`${BASE}/admin/dashboard`, { headers: { Cookie: cookie } });
      expect(res.status).toBe(200);
      const html = await res.text();
      // The serialised props carry their quotes escaped; tolerate both.
      expect(html, "flagged messages reached an operations admin").not.toMatch(/\\?"flags\\?":\[\{/);
      expect(html, "contact reveals reached an operations admin").not.toMatch(/\\?"reveals\\?":\[\{/);
      expect(html, "a payout amount reached an operations admin").not.toMatch(
        /therapist_payout_amount_paise\\?":\d/
      );
      expect(html, "a discount reason reached an operations admin").not.toMatch(/discount_reason\\?":\\?"/);

      const own = await rlsClientFor(QA_EMAILS.admin);
      const { data: payments, error: readError } = await own.from("payments").select("id").limit(1);
      expect(readError).toBeNull();
      expect(payments ?? []).toHaveLength(0);
      const { error: writeError } = await own
        .from("promo_codes")
        .insert({ code: `S010${Date.now()}`, kind: "percent_off", value: 10 });
      // Refused by the policy itself (42501), not by some other constraint
      // that would let this pass with the hole still open.
      expect(writeError?.code, "an operations admin wrote a promo code").toBe("42501");
    } finally {
      await admin.from("profiles").update({ admin_scope: "full" }).eq("id", adminId);
    }
  });

  test("S-006: concurrent loads of one dashboard all agree", async () => {
    // The admin dashboard re-renders in full on every realtime event, so in
    // a busy clinic several renders overlap. buildAdminHome is pure and the
    // owed-to-therapists total is computed per render, but "pure" is a claim
    // until something runs it concurrently: shared mutable state would show
    // up as two loads disagreeing about the same figures.
    test.setTimeout(180_000);
    const cookie = await cookieHeaderFor(QA_EMAILS.admin);
    const loads = await Promise.all(
      Array.from({ length: 6 }, () =>
        fetch(`${BASE}/admin/dashboard`, { headers: { Cookie: cookie } }).then(async (r) => ({
          status: r.status,
          html: await r.text(),
        }))
      )
    );

    for (const load of loads) expect(load.status).toBe(200);

    // Every one of them names the same dashboard and reports the same
    // "Needs you" total. The figure is read out of the HTML rather than
    // asserted at a value -- what matters is that six overlapping renders
    // do not disagree.
    const needsYou = loads.map((l) => /Needs you<\/span>[\s\S]{0,200}?>(\d+)</.exec(l.html)?.[1]);
    expect(needsYou.every((n) => n !== undefined)).toBe(true);
    expect(new Set(needsYou).size, `disagreeing totals: ${needsYou.join(", ")}`).toBe(1);
    for (const load of loads) expect(load.html).toContain("Master Admin");
  });
});
