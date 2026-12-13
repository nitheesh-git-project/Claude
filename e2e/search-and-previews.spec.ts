// What search engines and link previews see (src/lib/seo.ts, unit-tested
// there). Every target this suite runs against -- the CI stack, a local
// build, staging -- is not the live site, so this proves the hidden half:
// robots.txt refuses every crawler, the sitemap is empty, and every page is
// noindex. It also proves the half that is the same everywhere: the title
// template and the link-preview picture. Read-only: nothing is written.
import { test, expect } from "@playwright/test";
import { BASE } from "./helpers";

test("SEO-001 off the live site, robots.txt refuses every crawler and names no sitemap", async ({ request }) => {
  const res = await request.get(`${BASE}/robots.txt`);
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/User-Agent: \*/i);
  expect(body).toMatch(/^Disallow: \/$/m);
  expect(body).not.toMatch(/^Allow:/m);
  expect(body).not.toMatch(/Sitemap:/i);
});

test("SEO-002 off the live site, the sitemap lists no page", async ({ request }) => {
  const res = await request.get(`${BASE}/sitemap.xml`);
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("<urlset");
  expect(body).not.toContain("<url>");
});

test("SEO-003 pages are noindex here, carry the title template and a link-preview picture", async ({ page, request }) => {
  await page.goto(`${BASE}/conditions`);
  // The page names itself; the layout appends the clinic's name, once.
  await expect(page).toHaveTitle(/^Conditions Treated \| [^|]+$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  // A shared link previews the page it points at, not the home page.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /^Conditions Treated \| /);

  await page.goto(`${BASE}/`);
  await expect(page).toHaveTitle(/^[^|]+ \| [^|]+$/);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");

  const ogImage = await page.locator('meta[property="og:image"]').first().getAttribute("content");
  expect(ogImage, "og:image is an absolute URL").toMatch(/^https?:\/\//);
  const { pathname, search } = new URL(ogImage!);
  const img = await request.get(`${BASE}${pathname}${search}`);
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toContain("image/png");
  await expect(page.locator('meta[property="og:image:width"]').first()).toHaveAttribute("content", "1200");
});
