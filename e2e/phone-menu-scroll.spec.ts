// The phone menus and the page behind them, driven with real touch gestures.
//
// With the public site's hamburger open, a swipe used to scroll the home page
// underneath instead of the menu. Every menu that covers the page now locks it
// (src/lib/pageScrollLock.ts), and the menu's own list is the only thing that
// moves. A finger is the only honest test of that: `overflow: hidden` on the
// body looks correct in a style dump and still lets a phone scroll the page.
//
// Chromium with touch emulation, through CDP touch events. It cannot stand in
// for iOS Safari, which is where this class of bug is worst; see
// docs/rules/frontend.md.
import { test, expect, type CDPSession, type Page } from "@playwright/test";
import {
  BASE,
  QA_EMAILS,
  browserCookiesFor,
  answerCookieConsent,
  waitForSplashToClear,
  markDashboardTourSeen,
} from "./helpers";

const WIDTH = 390;

async function swipeUp(cdp: CDPSession, x: number, y: number, distance: number) {
  const d = Math.min(distance, y - 8);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 14; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - (d * i) / 14 }],
    });
    await new Promise((r) => setTimeout(r, 16));
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** A point inside the menu panel, well clear of its bottom edge and of anything
 *  fixed to the bottom of the screen. */
const inside = (box: { y: number; height: number }, height: number) =>
  Math.min(box.y + 120, box.y + box.height - 30, height - 80);

/** How far the page itself is scrolled: the window and any scroller that is
 *  not the menu's own panel. */
const pageScroll = (page: Page) =>
  page.evaluate(() => {
    const inner = Array.from(document.querySelectorAll<HTMLElement>("*"))
      .filter((e) => {
        const o = getComputedStyle(e).overflowY;
        return (
          (o === "auto" || o === "scroll") &&
          e.scrollHeight > e.clientHeight + 4 &&
          !e.closest('[role="dialog"], [data-menu-panel]')
        );
      })
      .reduce((sum, e) => sum + Math.round(e.scrollTop), 0);
    return Math.round(window.scrollY) + inner;
  });

const panelScroll = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector<HTMLElement>('[role="dialog"], [data-menu-panel]');
    return p
      ? { top: Math.round(p.scrollTop), scrollable: p.scrollHeight > p.clientHeight + 2 }
      : null;
  });

const bodyOverflow = (page: Page) => page.evaluate(() => getComputedStyle(document.body).overflow);

async function openPhone(
  browser: import("@playwright/test").Browser,
  path: string,
  height: number,
  email: string | null,
) {
  const ctx = await browser.newContext({
    viewport: { width: WIDTH, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  if (email) {
    await markDashboardTourSeen(email).catch(() => {});
    await ctx.addCookies(await browserCookiesFor(email));
  }
  const page = await ctx.newPage();
  // An init script: it has to be in place BEFORE the page loads, or the cookie
  // banner stays up at the bottom of a short screen and takes the swipes.
  await answerCookieConsent(page);
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  await waitForSplashToClear(page).catch(() => {});
  await page.waitForTimeout(2000);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}

test.setTimeout(120_000);

for (const height of [700, 420]) {
  test(`PM-001: public hamburger @${height}px tall: a swipe moves the menu, never the page behind`, async ({ browser }) => {
    const { ctx, page, cdp } = await openPhone(browser, "/", height, null);
    try {
      // Control: with the menu closed the same swipe does scroll the page, so
      // "0px" below means the lock held, not that nothing could scroll.
      await swipeUp(cdp, 195, Math.min(560, height - 40), 250);
      await page.waitForTimeout(500);
      expect(await pageScroll(page), "the page scrolls when the menu is closed").toBeGreaterThan(50);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);

      const toggle = page.locator('button[aria-label="Toggle menu"]');
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await page.waitForTimeout(700);
      expect(await bodyOverflow(page), "the body is clipped, never its own scroll box (PM-004)").toBe("clip");

      // The dim is for the PAGE behind the menu, never the menu. It used to sit
      // inside the bar, painted over the bar's own white, so the header and the
      // whole menu came up grey like a disabled screen. It must be outside the
      // bar, over the bottom Book bar and under the bar.
      const layers = await page.evaluate(() => {
        const nav = document.querySelector("nav");
        const dim = document.querySelector<HTMLElement>("[data-menu-backdrop]");
        const bar = document.querySelector<HTMLElement>("div.fixed.bottom-0.z-30");
        const z = (e: Element | null) => (e ? Number(getComputedStyle(e).zIndex) : NaN);
        return {
          dimInsideBar: !!(nav && dim && nav.contains(dim)),
          dimZ: z(dim),
          barZ: z(nav),
          bookBarZ: z(bar),
        };
      });
      expect(layers.dimInsideBar, "the dim is not inside the bar").toBe(false);
      expect(layers.dimZ, "the dim is under the bar").toBeLessThan(layers.barZ);
      if (!Number.isNaN(layers.bookBarZ)) expect(layers.dimZ, "and over the bottom Book bar").toBeGreaterThan(layers.bookBarZ);

      const menu = page.locator("[data-menu-panel]");
      const box = await menu.boundingBox();
      expect(box, "the menu is on screen").not.toBeNull();
      expect(box!.y + box!.height, "the menu never runs past the bottom of the screen").toBeLessThanOrEqual(height + 1);

      // On the list, then on the dimmed page under it.
      await swipeUp(cdp, 195, inside(box!, height), 350);
      await page.waitForTimeout(500);
      expect(await pageScroll(page), "swiping the menu does not move the page").toBe(0);
      await swipeUp(cdp, 195, height - 20, 300);
      await page.waitForTimeout(500);
      expect(await pageScroll(page), "swiping the dimmed page does not move it").toBe(0);

      const panel = await panelScroll(page);
      if (panel?.scrollable) {
        await swipeUp(cdp, 195, inside(box!, height), 350);
        await page.waitForTimeout(500);
        expect((await panelScroll(page))!.top, "a menu taller than the screen scrolls by itself").toBeGreaterThan(0);
        expect(await pageScroll(page)).toBe(0);
      }

      // Closing gives the page back.
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await page.waitForTimeout(500);
      expect(["hidden", "clip"], "the page is let go").not.toContain(await bodyOverflow(page));
      await swipeUp(cdp, 195, Math.min(560, height - 40), 250);
      await page.waitForTimeout(500);
      expect(await pageScroll(page), "the page scrolls again once the menu is shut").toBeGreaterThan(50);
    } finally {
      await ctx.close();
    }
  });
}

test("PM-002: the lock lets go when the menu closes by another road: a link, the backdrop, Escape, a wide screen", async ({ browser }) => {
  const { ctx, page } = await openPhone(browser, "/faq", 700, null);
  try {
    const toggle = page.locator('button[aria-label="Toggle menu"]');

    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(["hidden", "clip"], "Escape").not.toContain(await bodyOverflow(page));

    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.touchscreen.tap(195, 690); // the dimmed page under the menu
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(["hidden", "clip"], "tap outside").not.toContain(await bodyOverflow(page));

    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.locator("[data-menu-panel] a", { hasText: "Home" }).first().tap();
    await page.waitForURL(`${BASE}/`);
    await page.waitForTimeout(500);
    expect(["hidden", "clip"], "navigating from the menu").not.toContain(await bodyOverflow(page));

    // Open, then the phone turns sideways far enough to show the desktop bar:
    // the page must not stay frozen behind a menu nobody can see.
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(500);
    expect(["hidden", "clip"], "resized to desktop").not.toContain(await bodyOverflow(page));
  } finally {
    await ctx.close();
  }
});

test("PM-004: opened halfway down a page, the menu is on the screen, not above it", async ({ browser }) => {
  // The lock used to put `overflow: hidden` on <body> as well as <html>. With
  // <html> hidden, that makes the body its own scroll box, scrolled to 0, and
  // the sticky header stuck to the top of the document instead of the screen:
  // tapped halfway down a page, the menu opened ~1400px above the viewport
  // behind a dimmed, locked page -- "nothing shows up and the page freezes".
  const { ctx, page } = await openPhone(browser, "/faq", 700, null);
  try {
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.scrollY), "the page is scrolled down").toBeGreaterThan(400);
    const toggle = page.locator('button[aria-label="Toggle menu"]');
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator("[data-menu-panel]");
    await expect(panel).toBeVisible();
    await expect
      .poll(async () => (await panel.boundingBox())?.y ?? -9999, { message: "the panel sits under the bar, on screen" })
      .toBeGreaterThan(0);
    expect((await panel.boundingBox())!.y).toBeLessThan(200);
    await expect(panel.getByRole("link", { name: "FAQ" }).first()).toBeInViewport();
    expect(await bodyOverflow(page), "the body is clipped, never a scroll box").toBe("clip");
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => window.scrollY), "closing keeps the reader where they were").toBeGreaterThan(400);
  } finally {
    await ctx.close();
  }
});

const DASHBOARDS = [
  { name: "patient", path: "/patient/dashboard", email: QA_EMAILS.patientA },
  { name: "therapist", path: "/therapist/dashboard", email: QA_EMAILS.therapistA },
  { name: "hospital", path: "/hospital/dashboard", email: QA_EMAILS.hospital },
  { name: "admin", path: "/admin/dashboard", email: QA_EMAILS.admin },
];

for (const d of DASHBOARDS) {
  for (const height of [700, 420]) {
    test(`PM-003: ${d.name} dashboard menu @${height}px tall: a swipe never moves the page behind`, async ({ browser }) => {
      const { ctx, page, cdp } = await openPhone(browser, d.path, height, d.email);
      try {
        const opener = page.locator('button[aria-label="Open menu"]').first();
        await expect(opener).toBeVisible();
        await opener.tap();
        const panel = page.locator('[role="dialog"]').first();
        await expect(panel).toBeVisible();
        await page.waitForTimeout(700);
        expect(await bodyOverflow(page), "the body is clipped, never its own scroll box (PM-004)").toBe("clip");

        const before = await pageScroll(page);
        const box = (await panel.boundingBox())!;
        // The dimmed part above the sheet (when there is one), then the sheet.
        if (box.y > 60) {
          await swipeUp(cdp, 195, Math.min(box.y - 10, height - 40), 120);
          await page.waitForTimeout(400);
          expect(await pageScroll(page), "swiping the backdrop").toBe(before);
        }
        await swipeUp(cdp, 195, inside(box, height), 350);
        await page.waitForTimeout(500);
        expect(await pageScroll(page), "swiping the menu").toBe(before);

        // A menu taller than the screen scrolls on its own.
        const p = await panelScroll(page);
        if (p?.scrollable) expect(p.top).toBeGreaterThan(0);

        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
        expect(["hidden", "clip"], "the lock is released on close").not.toContain(await bodyOverflow(page));
      } finally {
        await ctx.close();
      }
    });
  }
}
