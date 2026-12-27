// Suite HOME -- the home page switch (Settings -> Your website -> Public
// site -> Home page) and the new home page ("My Mix") behind it.
//
// What only a browser can show: the preview is this admin's browser alone
// (a copied cookie shows anyone else the live page, never the preview and
// never a link into the back office), the new page is wired to the live
// catalogue and the real booking wizards, the new page can be made live
// once its videos are in (MIX_HOME_VIDEOS_READY), and its clips play. Unit
// tests hold the pure rules (homeVariant.test.ts, homeMix.test.ts).
//
// Read-only for visitors; the admin case sets and clears its own preview
// cookie and writes nothing to the database.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, answerCookieConsent, browserCookiesFor, cookieHeaderFor, waitForSplashToClear } from "./helpers";
import { openFold } from "./foldHelpers";

const SETTINGS = `${BASE}/admin/dashboard?section=settings&tab=website&sub=public`;

test("HOME-001 a copied preview cookie shows a visitor the live page, never the preview", async ({ page, context }) => {
  const { hostname } = new URL(BASE);
  await context.addCookies([{ name: "mr_home_preview", value: "1", domain: hostname, path: "/" }]);
  await answerCookieConsent(page);
  const res = await page.goto(`${BASE}/`);
  expect(res?.status()).toBe(200);
  await waitForSplashToClear(page);
  await expect(page.getByTestId("home-preview-banner")).toHaveCount(0);
  // The preview banner's way back into Settings is the one admin link the
  // new page has. (The staging debug bar lists every page, so the bare path
  // is not the thing to look for.)
  expect(await page.content()).not.toContain("section=settings");
  // The internal path answers the same way when asked directly.
  const direct = await page.request.get(`${BASE}/home-preview`);
  expect(direct.status()).toBe(200);
  const html = await direct.text();
  expect(html).not.toContain("home-preview-banner");
  expect(html).not.toContain("section=settings");
});

test("HOME-002 only a signed-in admin can turn the preview on", async ({ request }) => {
  const anon = await request.post(`${BASE}/api/admin/home-preview`, { data: { on: true } });
  expect(anon.status()).toBe(403);
  expect(anon.headers()["set-cookie"] ?? "").not.toContain("mr_home_preview=1");

  const patient = await request.post(`${BASE}/api/admin/home-preview`, {
    data: { on: true },
    headers: { cookie: await cookieHeaderFor(QA_EMAILS.patientA) },
  });
  expect(patient.status()).toBe(403);
});

test("HOME-003 the new home page can go live now its videos are in", async ({ page, context }) => {
  // Offered, never pressed: every other spec expects the current page on /,
  // so this one does not change what / shows.
  test.setTimeout(120_000);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await answerCookieConsent(page);
  await page.goto(SETTINGS);
  await openFold(page, "public-home-page");
  const mix = page.getByTestId("home-variant-mix");
  await expect(mix).toBeVisible({ timeout: 60_000 });
  await expect(mix.getByRole("button", { name: "Make it live" })).toBeVisible();
  await expect(mix).not.toContainText("can go live once its three videos are added");
  // And the route agrees: switching back to the current page (a no-op on a
  // fresh stack) is always accepted.
  const res = await page.request.post(`${BASE}/api/admin/update-setting`, {
    data: { key: "home_variant", value: "classic" },
  });
  expect(res.status()).toBe(200);
});

test("HOME-004 an admin previews the new home page on their own browser, then turns it off", async ({ page, context }) => {
  test.setTimeout(240_000);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await answerCookieConsent(page);

  await page.goto(SETTINGS);
  await openFold(page, "public-home-page");
  const card = page.getByTestId("home-variant");
  await expect(card).toBeVisible({ timeout: 60_000 });

  const toggle = card.getByRole("switch", { name: "Preview the new home page on this browser" });
  if ((await toggle.getAttribute("aria-checked")) === "true") {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(toggle).toBeEnabled();

  await page.goto(`${BASE}/`);
  await waitForSplashToClear(page);
  await expect(page.getByTestId("home-preview-banner")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "What do you need help with?" })).toBeVisible();
  // Each step has its clip: the poster is in the page at once, no
  // placeholder is left, and a clip on screen plays.
  const clips = page.locator("[data-step-clip]");
  await expect(clips).toHaveCount(3);
  await expect(page.locator("[data-video-slot]")).toHaveCount(0);
  for (const poster of await clips.locator("video").evaluateAll((vs) => vs.map((v) => v.getAttribute("poster")))) {
    expect(poster).toMatch(/^\/videos\/home\/v\d-[a-z-]+-poster\.webp$/);
    expect((await page.request.get(`${BASE}${poster}`)).status()).toBe(200);
  }
  await clips.first().scrollIntoViewIfNeeded();
  await expect
    .poll(() => clips.first().locator("video").evaluate((v) => !(v as HTMLVideoElement).paused), { timeout: 20_000 })
    .toBe(true);
  // No button in the frame while it plays; a click on the clip pauses it,
  // and the button then stays visible to start it again.
  await page.mouse.move(1, 1);
  const clipToggle = clips.first().getByTestId("step-clip-toggle");
  await expect(clipToggle).toHaveCSS("opacity", "0");
  await clips.first().locator("video").click();
  await expect(clipToggle).toHaveAttribute("aria-label", "Play video");
  await page.mouse.move(1, 1);
  await expect(clipToggle).toHaveCSS("opacity", "1");

  // "The real benefits" is a clip of a couple walking: its still (with the
  // alt text) is in the page and served, and a tablet cut is offered too.
  const scene = page.locator("[data-scene-clip]");
  await expect(scene).toHaveCount(1);
  await expect(scene.getByRole("img", { name: "An older couple walking arm in arm along a park path" })).toBeAttached();
  for (const still of [
    await scene.locator("img").getAttribute("src"),
    await scene.locator("picture source").getAttribute("srcset"),
  ]) {
    expect(still).toMatch(/^\/videos\/scenes\/couple-walk-(portrait|landscape)-poster\.webp$/);
    expect((await page.request.get(`${BASE}${still}`)).status()).toBe(200);
  }
  // Its files are in the server HTML with autoplay, so the clip starts as
  // soon as its first frames arrive, without waiting for the page's script.
  const sceneVideo = scene.locator("video");
  await expect(sceneVideo).toHaveAttribute("autoplay", "");
  const files = await sceneVideo.locator("source").evaluateAll((ss) => ss.map((s) => s.getAttribute("src")));
  expect(files.length).toBeGreaterThan(1);
  // Each size twice: the smaller AV1 copy first, then the H.264 file a
  // browser without an AV1 decoder falls back to (withAv1).
  expect(files.filter((f) => f?.endsWith(".av1.mp4")).length * 2).toBe(files.length);
  for (const file of files) {
    expect(file).toMatch(/^\/videos\/scenes\/couple-walk-(portrait|landscape)-(720|1080)(\.av1)?\.mp4$/);
    expect((await page.request.head(`${BASE}${file}`)).status()).toBe(200);
  }

  // The progress dashboard: one sample dashboard per kind of care, each
  // marked as a sample; the tabs (and the arrow keys) switch the card, and
  // the review scrubber steps the figures back to the first visit.
  const deck = page.getByTestId("progress-dashboard");
  await deck.scrollIntoViewIfNeeded();
  const panel = deck.getByRole("tabpanel");
  await expect(panel).toContainText("Sample patient - figures are made up");
  await expect(panel).toContainText("Showing review 4 of 4");
  const careTabs = deck.getByRole("tab");
  if ((await careTabs.count()) > 1) {
    await careTabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(careTabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(panel).toHaveAttribute("aria-labelledby", (await careTabs.nth(1).getAttribute("id")) ?? "");
  }
  await deck.getByRole("button", { name: "First visit", exact: true }).first().click();
  await expect(panel).toContainText("Where you start");
  await expect(deck.getByRole("link", { name: "Book a video session" })).toHaveAttribute("href", "/book");

  // The picker is wired to the real wizard: picking a tile moves the
  // explanation, the card's named condition and the button's target together.
  // The card never asks for the condition again; "Change" goes back to it.
  const tiles = page.getByTestId("mix-condition-tiles").getByRole("radio");
  await expect(page.getByTestId("mix-intro")).toContainText("Licensed physiotherapy for you or your parent");
  await expect(page.getByTestId("mix-chips")).toHaveCount(0);
  await expect(page.locator("#explore")).toHaveCount(0);
  // The picked condition's film plays behind the explanation (the seeded
  // general consultation has one; a condition without one keeps the plain
  // panel). Only the picked film is shown, its poster is served, and it is
  // hidden from screen readers.
  const film = page.getByTestId("condition-film");
  if (await film.count()) {
    await expect(film).toHaveAttribute("aria-hidden", "true");
    await expect(film.locator('video[data-on="true"]')).toHaveCount(1);
    const poster = await film.locator('video[data-on="true"]').getAttribute("poster");
    expect(poster).toMatch(/^\/videos\/conditions\/[a-z-]+-poster\.webp$/);
    expect((await page.request.get(`${BASE}${poster}`)).status()).toBe(200);
    // It covers its box to the right edge: the reset's max-width once left a
    // bare strip there on a wide screen.
    const strip = await film.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const video = el.querySelector('video[data-on="true"]')!.getBoundingClientRect();
      return Math.max(box.right - video.right, video.left - box.left);
    });
    expect(strip).toBeLessThanOrEqual(0);
  }
  if ((await tiles.count()) > 1) {
    await tiles.nth(1).click();
    await expect(tiles.nth(1)).toHaveAttribute("aria-checked", "true");
    // A tap glides the page to "You picked", landing it just under the
    // sticky header (or leaves the page be if the panel was already wholly
    // on screen) -- either way its top ends up visible, clear of the header.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const nav = document.querySelector("[data-site-nav]")!.getBoundingClientRect().bottom;
            const top = document.querySelector('[data-testid="mix-picked-stage"]')!.getBoundingClientRect().top;
            return top >= nav && top < window.innerHeight / 2;
          }),
        { timeout: 5_000 }
      )
      .toBe(true);
    const title = (await tiles.nth(1).innerText()).trim();
    await expect(page.getByTestId("mix-picked").getByRole("heading", { level: 2 })).toHaveText(title);
    await expect(page.getByTestId("mix-booking-for")).toHaveText(title);
    await expect(page.getByTestId("mix-continue")).toHaveAttribute("href", /^\/book\?category=/);
    await expect(page.getByTestId("mix-continue")).toHaveText("Choose a time");
    await page.getByTestId("mix-change").click();
    await expect(tiles.nth(1)).toBeFocused();
    await expect(tiles.nth(1)).toBeInViewport();
  }
  // A home visit (while one can be booked) checks the pincode first: a
  // malformed one is answered in the card, with no request and no navigation.
  if (await page.getByTestId("mix-mode-home").isVisible()) {
    await page.getByTestId("mix-mode-home").click();
    await expect(page.getByTestId("mix-continue")).toHaveText(/Check and continue/);
    await page.getByTestId("mix-pincode").fill("12");
    await page.getByTestId("mix-pincode-check").click();
    await expect(page.getByTestId("mix-quick-start")).toContainText("Enter your 6-digit pincode.");
    await page.getByTestId("mix-mode-video").click();
  }

  await page.goto(SETTINGS);
  await openFold(page, "public-home-page");
  const again = page.getByTestId("home-variant").getByRole("switch", { name: "Preview the new home page on this browser" });
  await expect(again).toHaveAttribute("aria-checked", "true", { timeout: 60_000 });
  await again.click();
  await expect(again).toHaveAttribute("aria-checked", "false");
  await expect(again).toBeEnabled();

  await page.goto(`${BASE}/`);
  await waitForSplashToClear(page);
  await expect(page.getByTestId("home-preview-banner")).toHaveCount(0);
});
