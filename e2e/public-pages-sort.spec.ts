// PPS: the public pages each carry their own job (December 2026 audit).
//
//  - /faq sorts its questions under topic headings, with a Jump to row, and a
//    search keeps the headings it matched under. The admin picks a topic per
//    question (Settings -> Your website -> FAQ); a question without one is
//    placed by its own words (src/lib/faqTopics.ts).
//  - /conditions and /home-visit filter their cards by what hurts.
//  - "Where to go next" is compact rows on inner pages; /hospitals offers a
//    hospital's links and ends on Partner sign-in, not patient booking.
//  - /mission leads with the mission, /team leads with qualifications, and
//    /how-it-works no longer repeats the FAQ.
//  - /conditions opens on a full-bleed clip, not a photograph (PageHero `clip`).
//
// PPS-002 adds one FAQ row, moves it between topics and deletes it.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, cookieHeaderFor, waitForSplashToClear } from "./helpers";
import { openFold } from "./foldHelpers";

async function postFaq(path: "update-faq", body: Record<string, unknown>) {
  return fetch(`${BASE}/api/admin/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: await cookieHeaderFor(QA_EMAILS.admin) },
    body: JSON.stringify(body),
  });
}

async function topOf(page: Page, selector: string) {
  return (await page.locator(selector).first().boundingBox())!.y;
}

test.describe("public pages sorted by what each is for", () => {
  test.setTimeout(180_000);

  test("PPS-001: /faq groups its questions under topic headings, jumps to them, and a search keeps the heading", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE}/faq`);
    await waitForSplashToClear(page);
    const headings = page.locator('[data-testid^="faq-topic-"]');
    expect(await headings.count()).toBeGreaterThan(1);
    // Getting started is always first when it has questions; every heading
    // has a Jump to link with its count.
    const first = headings.first();
    const firstKey = (await first.getAttribute("data-testid"))!.replace("faq-topic-", "");
    const jump = page.getByTestId(`faq-jump-${firstKey}`);
    await expect(jump).toBeVisible();
    const count = Number((await jump.locator("span").last().textContent())!.trim());
    await expect(first.getByRole("button", { expanded: false }).or(first.getByRole("button", { expanded: true }))).toHaveCount(count);

    // A jump lands its heading in view.
    const last = headings.last();
    const lastKey = (await last.getAttribute("data-testid"))!.replace("faq-topic-", "");
    await page.getByTestId(`faq-jump-${lastKey}`).click();
    await expect(page).toHaveURL(new RegExp(`#faq-${lastKey}$`));
    await expect(last.getByRole("heading", { level: 3 })).toBeInViewport();

    // A search for paying keeps the Payments heading, with the match under it.
    await page.getByRole("searchbox", { name: /Search frequently asked questions/ }).fill("pay");
    const payments = page.getByTestId("faq-topic-payments");
    await expect(payments).toBeVisible();
    await expect(payments.getByRole("heading", { name: "Payments & refunds" })).toBeVisible();
    // (An answer can match too, so look for a question that says it.)
    await expect(payments.getByRole("button", { name: /pay/i }).first()).toBeVisible();
  });

  test("PPS-002: the topic an admin picks moves the question; an unknown topic is refused", async ({ browser, page }) => {
    const admin = adminClient();
    // Its own row, so the test needs nothing from the seed (a fresh stack has
    // no published FAQ at all). Not "QA ..."-prefixed: /faq drops those. First
    // in order, so it is on the first page of the paged admin list.
    const question = `PPS ${Date.now()}: can I pay for a session by card?`;
    const { data: row, error } = await admin
      .from("faqs")
      .insert({ question, answer: "Yes, by card or UPI at checkout.", display_order: -1, active: true })
      .select("id, question, answer, display_order, topic")
      .single();
    expect(error).toBeNull();
    const base = { id: row!.id, question: row!.question, answer: row!.answer, displayOrder: row!.display_order };

    try {
      expect((await postFaq("update-faq", { ...base, topic: "billing" })).status).toBe(400);
      const res = await postFaq("update-faq", { ...base, topic: "your-data" });
      expect(res.status).toBe(200);
      expect((await res.json()).warning).toBeUndefined();
      const { data: saved } = await admin.from("faqs").select("topic").eq("id", row!.id).single();
      expect(saved!.topic).toBe("your-data");

      await expect(async () => {
        await page.goto(`${BASE}/faq`);
        await expect(page.getByTestId("faq-topic-your-data").getByRole("button", { name: row!.question })).toBeVisible({
          timeout: 5_000,
        });
      }).toPass({ timeout: 60_000 });

      // The editor shows the choice, and Automatic names its own guess.
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await ctx.addCookies(await browserCookiesFor(QA_EMAILS.admin));
      const adminPage = await ctx.newPage();
      await adminPage.goto(`${BASE}/admin/dashboard?section=settings&tab=public`);
      await openFold(adminPage, "public-faq");
      const item = adminPage.locator("#public-faq li").filter({ hasText: row!.question }).first();
      await expect(item).toBeVisible({ timeout: 60_000 });
      await expect(item).toContainText("Your data");
      await item.getByRole("button", { name: "Edit" }).click();
      const select = adminPage.getByTestId("faq-topic-select");
      await expect(select).toHaveValue("your-data");
      await expect(select.locator("option").first()).toHaveText(/^Automatic \(.+\)$/);
      await ctx.close();
    } finally {
      await admin.from("faqs").delete().eq("id", row!.id);
    }
  });

  test("PPS-003: /conditions and /home-visit filter their cards by what hurts", async ({ page }) => {
    for (const [path, prefix, grid] of [
      ["/conditions", "programs", "#programs"],
      ["/home-visit", "home-visit", "#choose-visit"],
    ] as const) {
      const res = await page.goto(`${BASE}${path}`);
      if (res?.status() === 404) continue; // home visits switched off
      await waitForSplashToClear(page);
      const all = page.getByTestId(`${prefix}-filter-all`);
      if ((await all.count()) === 0) continue; // fewer than two groups: no chips
      await expect(all).toHaveAttribute("aria-pressed", "true");
      const total = await page.locator(`${grid} article`).count();
      const chip = page.locator(`[data-testid^="${prefix}-filter-"]:not([data-testid$="-all"])`).first();
      const n = Number((await chip.locator("span").last().textContent())!.trim());
      // The handler arrives with hydration, so click until it takes.
      await expect(async () => {
        await chip.click({ timeout: 3_000 });
        await expect(chip).toHaveAttribute("aria-pressed", "true", { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await expect(page.locator(`${grid} article`)).toHaveCount(n);
      await expect(page.getByText(`${n} shown`, { exact: true })).toBeVisible();
      await all.click();
      await expect(page.locator(`${grid} article`)).toHaveCount(total);
    }
  });

  test("PPS-004: inner pages end on compact rows; /hospitals offers a hospital's links and Partner sign-in", async ({
    page,
  }) => {
    await page.goto(`${BASE}/faq`);
    const explore = page.locator("#explore");
    await expect(explore.getByTestId("explore-row-book")).toBeVisible();
    await expect(explore.getByTestId("explore-row-faq")).toHaveCount(0);
    // A row, not a photo card: well under the old tile's height.
    expect((await explore.getByTestId("explore-row-conditions").boundingBox())!.height).toBeLessThan(140);

    await page.goto(`${BASE}/hospitals`);
    const band = page.locator("#explore");
    await expect(band.getByTestId("explore-row-partner-sign-in")).toHaveAttribute("href", "/hospital/login");
    await expect(band.getByTestId("explore-row-referred-faq")).toHaveAttribute("href", "/faq#faq-getting-started");
    await expect(band.getByTestId("explore-row-how-it-works")).toBeVisible();
    await expect(band.getByTestId("explore-row-book")).toHaveCount(0);
    await expect(band.getByTestId("explore-row-conditions")).toHaveCount(0);
  });

  test("PPS-005: /mission leads with the mission, /team with qualifications, /how-it-works points to the FAQ", async ({
    page,
  }) => {
    await page.goto(`${BASE}/mission`);
    await expect(page.locator("#real-benefits")).toHaveCount(0);
    if ((await page.locator("#what-we-promise").count()) > 0) {
      expect(await topOf(page, "#why-we-exist")).toBeLessThan(await topOf(page, "#what-we-promise"));
    }
    expect(await topOf(page, "#why-we-exist")).toBeLessThan(await topOf(page, "#why-choose-us"));

    await page.goto(`${BASE}/team`);
    await expect(page.locator("#qualified")).toBeVisible();
    if ((await page.locator("#the-team").count()) > 0) {
      expect(await topOf(page, "#qualified")).toBeLessThan(await topOf(page, "#the-team"));
    }
    // No "-" stands in for a missing experience or language.
    await expect(page.locator("#the-team dd").filter({ hasText: /^\s*-\s*$/ })).toHaveCount(0);

    await page.goto(`${BASE}/how-it-works`);
    await expect(page.locator("#common-questions")).toHaveCount(0);
    await expect(page.locator("#after-the-first").getByRole("link", { name: /Read the FAQ/ })).toHaveAttribute("href", "/faq");
  });

  test("PPS-006: /conditions, /how-it-works, /home-visit, /team, /mission, /faq and /hospitals open on their clips, full bleed, with the words and the cue on them", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE}/conditions`);
    await waitForSplashToClear(page);
    const hero = page.locator("[data-page-hero]");
    const clip = hero.locator('[data-scene-clip="consult-talk"]');
    await expect(clip).toHaveCount(1);
    // The still carries the alt text and is fetched first; the video is hidden from screen readers.
    const still = clip.getByRole("img", { name: /describing her symptoms to a physiotherapist/ });
    await expect(still).toHaveAttribute("fetchpriority", "high");
    expect((await page.request.get(`${BASE}${await still.getAttribute("src")}`)).status()).toBe(200);
    const video = clip.locator("video");
    await expect(video).toHaveAttribute("autoplay", "");
    await expect(video).toHaveAttribute("aria-hidden", "true");
    // Each size as the AV1 copy, typed so a browser without the decoder
    // skips it, then the H.264 file it falls back to (withAv1).
    const sources = await video
      .locator("source")
      .evaluateAll((ss) => ss.map((s) => ({ src: s.getAttribute("src"), type: s.getAttribute("type") })));
    expect(sources.length).toBeGreaterThan(1);
    for (const [i, { src, type }] of sources.entries()) {
      const av1 = i % 2 === 0;
      expect(src).toMatch(av1 ? /^\/videos\/scenes\/consult-talk-(720|1080)\.av1\.mp4$/ : /^\/videos\/scenes\/consult-talk-(720|1080)\.mp4$/);
      expect(type).toBe(av1 ? 'video/mp4; codecs="av01.0.08M.08"' : "video/mp4");
      expect((await page.request.head(`${BASE}${src}`)).status()).toBe(200);
    }
    await expect.poll(() => video.evaluate((v) => !(v as HTMLVideoElement).paused), { timeout: 20_000 }).toBe(true);
    // Full bleed, one screen tall: the clip spans the window, and the headline,
    // the buttons, the pause button and the cue are all on the first screen.
    const heroBox = (await hero.boundingBox())!;
    expect(heroBox.width).toBeGreaterThanOrEqual(1270);
    expect(heroBox.y + heroBox.height).toBeLessThanOrEqual(900 + 1);
    await expect(hero.getByRole("heading", { level: 1, name: "Tell us what hurts" })).toBeInViewport();
    await expect(hero.getByRole("link", { name: "Book a video session" })).toBeInViewport();
    await expect(hero.getByRole("button", { name: "Pause video" })).toBeVisible();
    await expect(hero.getByRole("button", { name: "See what's below" })).toBeInViewport();

    // On a phone too: the clip fills the first screen, so the cue shows there.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(hero.getByRole("button", { name: "See what's below" })).toBeInViewport();

    // /how-it-works opens on its own clip the same way, its card still there.
    await page.goto(`${BASE}/how-it-works`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="consult-online"]')).toHaveCount(1);
    await expect(page.locator("[data-page-hero]")).toContainText("About two minutes");

    // /home-visit too, its pincode box still in the hero.
    await page.goto(`${BASE}/home-visit`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="home-yoga"]')).toHaveCount(1);

    // /team as well.
    await page.goto(`${BASE}/team`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="team-pose"]')).toHaveCount(1);

    // And /mission.
    await page.goto(`${BASE}/mission`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="mission-call"]')).toHaveCount(1);

    // And /faq.
    await page.goto(`${BASE}/faq`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="faq-explain"]')).toHaveCount(1);

    // And /hospitals, its figures whole on a phone.
    await page.goto(`${BASE}/hospitals`);
    await waitForSplashToClear(page);
    await expect(page.locator('[data-page-hero] [data-scene-clip="hospital-xray"]')).toHaveCount(1);
    await expect(page.locator("[data-page-hero] dt", { hasText: "Initial assessment" })).toBeVisible();
  });
});
