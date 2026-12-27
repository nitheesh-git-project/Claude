// How a button looks, moves and answers, on every public page (docs/rules/
// frontend.md, "One way for a button to look, move and answer"). Read-only.
import { test, expect, type Page } from "@playwright/test";
import { BASE, answerCookieConsent, waitForSplashToClear } from "./helpers";

// /team is left out: the owner is still finishing it.
const PAGES = [
  "/",
  "/conditions",
  "/how-it-works",
  "/home-visit",
  "/mission",
  "/faq",
  "/hospitals",
  "/contact",
  "/book",
  "/book-home-visit",
  "/get-started",
  "/patient/login",
  "/therapist/login",
  "/hospital/login",
];

async function open(page: Page, path: string) {
  await answerCookieConsent(page);
  await page.goto(`${BASE}${path}`);
  await waitForSplashToClear(page);
}

test.describe("BTN-001 buttons fit a phone, and no page scrolls sideways", () => {
  test.use({ viewport: { width: 320, height: 800 }, hasTouch: true });
  for (const path of PAGES) {
    test(path, async ({ page }) => {
      await open(page, path);
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), {
            message: `${path} at ${width}px`,
          })
          .toBeLessThanOrEqual(1);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("button")]
            .filter((b) => !b.closest("[data-debug-bar], [aria-hidden=true], nextjs-portal"))
            .filter((b) => b.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            .filter((b) => {
              const box = b.getBoundingClientRect();
              // Its reach can be larger than it looks: an invisible edge.
              const edge = getComputedStyle(b, "::before");
              const reach = edge.position === "absolute" ? parseFloat(edge.height) || 0 : 0;
              return box.width > 2 && Math.max(box.height, reach) < 43.5;
            })
            .map((b) => `${b.getAttribute("aria-label") ?? b.innerText} (${Math.round(b.getBoundingClientRect().height)}px)`)
        );
        expect(small, `${path} at ${width}px`).toEqual([]);
      }
    });
  }
});

test("BTN-002: a button shows the hand, fades, and stays where it is under the pointer", async ({ page }) => {
  await open(page, "/get-started");
  const button = page.getByRole("link", { name: /Book your first session/ }).first();
  await button.scrollIntoViewIfNeeded();
  await expect(button).toHaveCSS("cursor", "pointer");
  await expect(button).not.toHaveCSS("transition-duration", "0s");
  const before = await button.boundingBox();
  await button.hover();
  await page.waitForTimeout(400);
  expect(await button.boundingBox()).toEqual(before);

  await open(page, "/faq");
  const question = page.locator("main button[aria-expanded]").first();
  await expect(question).toHaveCSS("cursor", "pointer");
  await expect(question).not.toHaveCSS("transition-duration", "0s");
});
