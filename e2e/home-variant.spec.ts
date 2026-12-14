// Suite HOME -- the home page switch (Settings -> Your website -> Public
// site -> Home page) and the new home page ("My Mix") behind it.
//
// What only a browser can show: the preview is this admin's browser alone
// (a copied cookie shows anyone else the live page, never the preview and
// never a link into the back office), the new page is wired to the live
// catalogue and the real booking wizards, and the new page cannot be made
// live before its videos (MIX_HOME_VIDEOS_READY). Unit tests hold the pure
// rules (homeVariant.test.ts, homeMix.test.ts).
//
// Read-only for visitors; the admin case sets and clears its own preview
// cookie and writes nothing to the database.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, answerCookieConsent, browserCookiesFor, cookieHeaderFor, waitForSplashToClear } from "./helpers";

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

test("HOME-003 the new home page cannot go live before its videos", async ({ request }) => {
  const res = await request.post(`${BASE}/api/admin/update-setting`, {
    data: { key: "home_variant", value: "mix" },
    headers: { cookie: await cookieHeaderFor(QA_EMAILS.admin) },
  });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toMatch(/videos/);
});

test("HOME-004 an admin previews the new home page on their own browser, then turns it off", async ({ page, context }) => {
  test.setTimeout(240_000);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await answerCookieConsent(page);

  await page.goto(SETTINGS);
  const card = page.getByTestId("home-variant");
  await expect(card).toBeVisible({ timeout: 60_000 });
  // Locked until the videos are in: the button is not offered, the reason is.
  await expect(page.getByTestId("home-variant-mix").getByRole("button", { name: "Make it live" })).toHaveCount(0);
  await expect(page.getByTestId("home-variant-mix")).toContainText("videos");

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
  // The video slots are drawn in the preview only.
  await expect(page.locator("[data-video-slot]").first()).toBeVisible();

  // The picker is wired to the real wizard: picking a tile moves the
  // explanation, the card's condition chip and the button's target together,
  // and a chip moves the tile back.
  const tiles = page.getByTestId("mix-condition-tiles").getByRole("radio");
  const chips = page.getByTestId("mix-chips").getByRole("radio");
  if ((await tiles.count()) > 1) {
    await tiles.nth(1).click();
    await expect(tiles.nth(1)).toHaveAttribute("aria-checked", "true");
    const title = (await tiles.nth(1).innerText()).trim();
    await expect(page.getByTestId("mix-picked").getByRole("heading", { level: 2 })).toHaveText(title);
    await expect(chips.nth(1)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("mix-continue")).toHaveAttribute("href", /^\/book\?category=/);
    await expect(page.getByTestId("mix-continue")).toContainText("Continue to pay");
    await chips.nth(0).click();
    await expect(tiles.nth(0)).toHaveAttribute("aria-checked", "true");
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
  const again = page.getByTestId("home-variant").getByRole("switch", { name: "Preview the new home page on this browser" });
  await expect(again).toHaveAttribute("aria-checked", "true", { timeout: 60_000 });
  await again.click();
  await expect(again).toHaveAttribute("aria-checked", "false");
  await expect(again).toBeEnabled();

  await page.goto(`${BASE}/`);
  await waitForSplashToClear(page);
  await expect(page.getByTestId("home-preview-banner")).toHaveCount(0);
});
