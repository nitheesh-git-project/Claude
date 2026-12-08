// NAV: a tap is acknowledged, and a screen already rendered is not fetched
// again.
//
// Two separate failures, both of which read as "the button does not work".
// A Today count linking to the rows it counted was an ordinary link to
// /admin/dashboard?section=…&tab=… -- the same route with a different query,
// so Next threw away a rendered dashboard and rebuilt it from ~49 queries to
// show markup already in the DOM. And nothing told the teal bar about a link
// click that was not written through ProgressLink or useRouter, so the wait
// itself was silent.
import { test, expect } from "@playwright/test";
import { BASE, adminClient, browserCookiesFor, markDashboardTourSeen, QA_EMAILS, waitForSplashToClear, settleNetwork } from "./helpers";

test("NAV-001: an admin screen link switches in place, with no server round trip", async ({
  page,
  context,
}) => {
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await page.goto(`${BASE}/admin/dashboard?section=today&tab=overview`);
  await settleNetwork(page);
  // The splash lies over the page while it loads and takes the tap; on the
  // gate it held the click ~2.4s, and the stopwatch below timed the splash
  // rather than the switch (which took ~0.5s).
  await waitForSplashToClear(page);

  let documentRequests = 0;
  let rscRequests = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "document") documentRequests += 1;
    if (r.url().includes("_rsc=")) rscRequests += 1;
  });

  const screenLink = page.locator('a[href*="/admin/dashboard?section="]:visible').first();
  const href = await screenLink.getAttribute("href");
  expect(href, "a Today link to another screen").toBeTruthy();
  const wanted = new URL(href!, BASE);

  const startedAt = Date.now();
  await screenLink.click();
  await page.waitForFunction(
    (search) => window.location.search === search,
    wanted.search,
    { timeout: 10000 }
  );

  expect(documentRequests, "no full page load").toBe(0);
  expect(rscRequests, "no fetch for a screen already rendered").toBe(0);
  expect(Date.now() - startedAt, "switching screens is not a page build").toBeLessThan(3000);
});

test("NAV-003: a count's filter preset survives the switch", async ({ page, context }) => {
  // The screens read `?view=` through useSearchParams during render, and a
  // client-side switch changes the URL with history.pushState -- so this is
  // the assertion that the two still meet. Without it a count would link to
  // the rows it counted and open the whole table, which is the failure
  // `?view=` exists to prevent.
  //
  // Two full admin dashboards -- the Today load and the screen it switches
  // to -- are ~49 queries each here, so the suite's 30s default is a
  // stopwatch on the dev server rather than on this rule. The same reason
  // every other admin case in the suite sets its own.
  test.setTimeout(180_000);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await page.goto(`${BASE}/admin/dashboard?section=today&tab=overview`);
  await settleNetwork(page);

  // Waited for, never counted and skipped. "Sessions today" links to its
  // rows for every scope that can manage sessions, whatever the count
  // (adminHome.ts sessionsTodayCell, StatStrip) -- so the QA admin, a
  // Master Admin, always has it. The old instant count read the page the
  // moment the network went quiet, before the strip had drawn on a slow dev
  // server, and turned that into an undeclared skip on the quality gate.
  const withPreset = page
    .locator('a[href*="/admin/dashboard?section=sessions&tab=all&view=today"]:visible')
    .first();
  await withPreset.waitFor({ state: "visible", timeout: 60_000 });

  await withPreset.click();
  await page.waitForFunction(() => window.location.search.includes("view=today"), undefined, {
    timeout: 10000,
  });

  // Read off DateField's trigger, not off a native date input. There is no
  // `input[type="date"]` anywhere in this app any more -- DateField replaced
  // all twenty-eight and `nativeDateInput.test.ts` fails the build on a new
  // one -- so the old locator could never match. It never failed either,
  // because a skip that used to stand above hid it whenever the link was
  // not counted in time; a whole-suite run is what finally executed this
  // line, three product changes after it stopped being true.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  // Formatted in the page rather than in Node. DateField prints its value
  // with `toLocaleDateString(undefined, ...)`, so the string on screen is in
  // the *browser's* locale -- "Oct 1, 2026" here -- and a copy of that
  // formatting run in the test process answers in whatever locale Node was
  // started with. Asking the page is the only way the two agree.
  const shownToday = await page.evaluate((key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }, today);
  // By text rather than by role+name: DateField's trigger carries its own
  // `aria-label` ("From date"), and an aria-label *replaces* the element's
  // text as its accessible name -- so a role query for the date finds
  // nothing while the date is plainly on screen.
  // Filtered to what is on screen. This dashboard mounts all 34 screens at
  // once behind `hidden`, so several of them carry a date field holding
  // today and a bare `.first()` resolves to one nobody is looking at -- the
  // same locator rule the rest of the suite follows, and the reason this
  // assertion reads as "not visible" rather than "not found".
  await expect(
    page.locator("main").getByText(shownToday, { exact: false }).filter({ visible: true }).first()
  ).toBeVisible({ timeout: 20_000 });
});

test("NAV-002: a real navigation draws the bar while it is in flight", async ({
  page,
  context,
}) => {
  // The first-run tour would cover the sidebar link this clicks.
  await markDashboardTourSeen(QA_EMAILS.patientA);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.patientA));
  await page.goto(`${BASE}/patient/dashboard`);
  await settleNetwork(page);
  // A cold open shows the brand splash first, and it takes every click until
  // it clears; whether it is still up here depended on how long the page
  // took to compile, so this case passed or timed out on the same code.
  await waitForSplashToClear(page);

  // Recorded into sessionStorage, which survives the navigation the observer
  // is watching. The patient shell's tabs are prefetched Links now, so the
  // document normally stays; sessionStorage keeps the case honest if a tab
  // ever goes back to being a plain anchor, whose bar lives on the
  // *outgoing* document.
  await page.evaluate(() => {
    sessionStorage.removeItem("barSeen");
    new MutationObserver(() => {
      if (document.querySelector(".route-progress")) sessionStorage.setItem("barSeen", "yes");
    }).observe(document.body, { childList: true, subtree: true });
  });

  // The bar waits APPEAR_AFTER_MS (220 ms) before drawing, on purpose: a
  // navigation that lands inside it must not flash one. Against a warm dev
  // server the target streams its first bytes well inside that, so whether
  // this case saw a bar depended on whether an earlier spec had already
  // compiled the page (on the gate it had: /patient/dashboard/book, 415 ms
  // in all). Holding the document open makes the wait provably longer than
  // the delay -- the state this rule is about -- instead of a race. The tab
  // is a Link, so what is held is its in-app fetch (`?_rsc=`) as well as a
  // document; a prefetch is refused so the tap has nothing already in hand.
  const link = page.locator('a[href^="/patient/dashboard/"]:visible').first();
  const target = new URL((await link.getAttribute("href"))!, BASE).pathname;
  await page.route((url) => url.pathname === target, async (route) => {
    if (route.request().headers()["next-router-prefetch"]) return route.abort();
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });

  await link.click({ noWaitAfter: true });
  await page.waitForURL("**/patient/dashboard/**", { timeout: 20000 });
  await page.waitForLoadState("domcontentloaded");

  expect(await page.evaluate(() => sessionStorage.getItem("barSeen"))).toBe("yes");
});

test("NAV-004: the farewell marker lasts as long as the banner, and the logo then goes home with no loader", async ({ page }) => {
  test.setTimeout(120_000);
  // Signing out lands on `/?farewell=1`. The owner's rule: the address keeps
  // the marker while "Sad to see you go!" is on screen and goes back to `/`
  // the moment it leaves, by its timer or the X. (On Next 16.2 the old
  // router.replace never completed, so the marker stuck and the next logo
  // tap hung behind the loader for its 12s give-up.)
  await page.goto(`${BASE}/?farewell=1`);
  await waitForSplashToClear(page);
  const banner = page.getByText("Sad to see you go!");
  await expect(banner).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(await page.evaluate(() => window.location.search), "kept while the banner shows").toBe("?farewell=1");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.location.search), { timeout: 5_000 }).toBe("");

  // Its own timer does the same (Settings -> farewell_banner_seconds; 0 means
  // "until dismissed", which the X above already covers).
  const { data: settings } = await adminClient()
    .from("site_settings")
    .select("farewell_banner_seconds")
    .limit(1)
    .maybeSingle();
  const seconds = Number(settings?.farewell_banner_seconds ?? 6);
  if (seconds > 0 && seconds <= 60) {
    await page.goto(`${BASE}/?farewell=1`);
    await waitForSplashToClear(page);
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCount(0, { timeout: (seconds + 5) * 1000 });
    await expect.poll(() => page.evaluate(() => window.location.search), { timeout: 5_000 }).toBe("");
  }

  let rscRequests = 0;
  page.on("request", (r) => {
    if (r.url().includes("_rsc=") && !r.headers()["next-router-prefetch"]) rscRequests += 1;
  });
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.getByRole("navigation").getByRole("link", { name: /MoveRestore/ }).first().click();
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  await page.waitForTimeout(500);
  await expect(page.getByTestId("navigation-loader")).toHaveCount(0);
  expect(rscRequests, "nothing is fetched for a page already on screen").toBe(0);

  // A home URL carrying any other query (a shared link) behaves the same.
  await page.goto(`${BASE}/?utm_source=x`);
  await waitForSplashToClear(page);
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.getByRole("navigation").getByRole("link", { name: /MoveRestore/ }).first().click();
  await expect.poll(() => page.evaluate(() => window.location.search), { timeout: 5_000 }).toBe("");
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  await expect(page.getByTestId("navigation-loader")).toHaveCount(0);
});
