// The stats page door (/stats; src/lib/statsDoor.ts, docs/rules/admin.md
// "The stats page door").
//
// Every try is written to stats_door_attempts, which is append-only, and the
// door's pause is counted per caller address from it. So each case that
// types at the door sends its own made-up address (x-real-ip, from the
// TEST-NET-3 range, never routed), and a run never pauses the door for the
// next one. The door's row is saved first and put back at the end, the
// identity included.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, answerCookieConsent, browserCookiesFor, cookieHeaderFor, waitForSplashToClear } from "./helpers";

test.describe.configure({ mode: "serial" });

const db = adminClient();
const SEEN = { timeout: 60_000 };
// The board streams in behind a Suspense boundary: for a moment after a load
// React holds the finished board in a hidden <div hidden id="S:0"> before it
// moves it into place, so a bare getByTestId can match two boards and fail
// on strict mode -- and so can any control inside it. Wait for the board on
// screen and for the hidden copy to be gone before touching anything.
async function boardReady(page: Page) {
  await expect(page.getByTestId("stats-board").filter({ visible: true })).toBeVisible(SEEN);
  await expect(page.getByTestId("stats-board")).toHaveCount(1, SEEN);
}
const FIELDS =
  "identity_hash, identity_salt, cookie_key, heading, helper, button_label, wrong_text, ok_text, max_tries, pause_minutes, require_admin, goal_money_paise, goal_sessions, weekly_summary_admin_ids, weekly_summary_last_week";

let saved: Record<string, unknown> | null = null;

function testAddress(): string {
  return `203.0.113.${Math.floor(Math.random() * 250) + 2}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

async function tryDoor(identity: string, address: string, cookie?: string) {
  return fetch(`${BASE}/api/stats-door`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": address, ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ identity }),
  });
}

function passCookie(res: Response): string {
  const set = res.headers.get("set-cookie") ?? "";
  const match = /mr_stats_door=([^;]+)/.exec(set);
  expect(match, "the door sets its pass").not.toBeNull();
  return `mr_stats_door=${match![1]}`;
}

async function saveSettings(body: Record<string, unknown>, cookie?: string) {
  return fetch(`${BASE}/api/admin/stats-door`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
}

const DEFAULT_BODY = {
  heading: "Type in your identity",
  helper: "Only the MoveRestore team has one.",
  buttonLabel: "Enter",
  wrongText: "No such identity.",
  okText: "Welcome in.",
  maxTries: 5,
  pauseMinutes: 10,
  requireAdmin: false,
};

async function openDoor(page: Page) {
  await page.setExtraHTTPHeaders({ "x-real-ip": testAddress() });
  await page.goto(`${BASE}/stats`);
  await waitForSplashToClear(page);
}

test.beforeAll(async () => {
  const { data, error } = await db.from("stats_door_controls").select(FIELDS).eq("id", 1).single();
  expect(error, error?.message).toBeNull();
  saved = data;
  // Every case starts from the placeholder identity and the original words.
  const { error: resetError } = await db
    .from("stats_door_controls")
    .update({
      identity_hash: null,
      identity_salt: null,
      heading: DEFAULT_BODY.heading,
      helper: DEFAULT_BODY.helper,
      button_label: DEFAULT_BODY.buttonLabel,
      wrong_text: DEFAULT_BODY.wrongText,
      ok_text: DEFAULT_BODY.okText,
      max_tries: 5,
      pause_minutes: 10,
      require_admin: false,
    })
    .eq("id", 1);
  expect(resetError, resetError?.message).toBeNull();
});

test.afterAll(async () => {
  if (saved) await db.from("stats_door_controls").update(saved).eq("id", 1);
});

test("SD-001 the door stands alone, asks one question and is not indexed", async ({ page }) => {
  await openDoor(page);
  await expect(page.getByRole("heading", { level: 1, name: "Type in your identity" })).toBeVisible(SEEN);
  await expect(page.getByLabel("Your identity", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter" })).toBeVisible();
  // No site nav and no footer: the page is the door.
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("SD-002 a wrong identity says the door's words and counts down", async ({ page }) => {
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("not-it");
  await page.getByRole("button", { name: "Enter" }).click();
  const status = page.getByRole("status").filter({ hasText: "No such identity." });
  await expect(status).toBeVisible(SEEN);
  await expect(status).toContainText("4 tries left");
});

test("SD-003 nothing typed is asked for, and nothing is counted", async ({ page }) => {
  await openDoor(page);
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Type your identity first." })).toBeVisible(SEEN);
});

test("SD-004 the fifth wrong try pauses that address, and only that one", async () => {
  const address = testAddress();
  for (let i = 1; i <= 4; i++) {
    const res = await tryDoor(`wrong-${i}`, address);
    expect(res.status).toBe(403);
    expect((await res.json()).triesLeft).toBe(5 - i);
  }
  const fifth = await tryDoor("wrong-5", address);
  expect(fifth.status).toBe(429);
  expect(Number(fifth.headers.get("retry-after"))).toBeGreaterThan(0);
  // Paused means paused: even the right identity waits.
  expect((await tryDoor("123456", address)).status).toBe(429);
  // Another address is untouched.
  expect((await tryDoor("123456", testAddress())).status).toBe(200);
});

test("SD-005 the right identity opens the stats page; closing the door drops the pass", async ({ page, context }) => {
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Welcome in." })).toBeVisible(SEEN);
  await boardReady(page);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  // Today first: how many came, registered, paid and are here now, then the person's own cards
  // over the last 30 days. One range for every card, no buttons of their own.
  for (const key of ["visits", "registered", "paid", "here"]) await expect(page.getByTestId(`stats-tile-${key}`)).toContainText(/\d/);
  await expect(page.getByTestId("stats-range")).toContainText("Last 30 days");
  await expect(page.locator('[data-widget="today"]')).toBeVisible();
  const cookies = await context.cookies();
  const pass = cookies.find((c) => c.name === "mr_stats_door");
  expect(pass?.httpOnly).toBe(true);

  // The header names only the site the figures come from, never a switch between two.
  await expect(page.getByTestId("stats-env")).toHaveText(/^Figures from (Staging · test data|Production)$/);

  // One time range button for every widget; a quick range applies in one click and the URL carries it.
  await page.getByTestId("stats-range").click();
  const ranges = page.getByRole("dialog", { name: "Time range" });
  await ranges.getByRole("group", { name: "Quick ranges" }).getByRole("button", { name: "Last 7 days", exact: true }).click();
  await expect(ranges).toBeHidden();
  await expect(page).toHaveURL(/range=7d/);
  await expect(page.getByTestId("stats-range")).toContainText("Last 7 days");
  for (const own of ["7D", "24H", "30D"]) await expect(page.getByRole("button", { name: own, exact: true })).toHaveCount(0);

  // Every section from the sidebar, each with its own widgets.
  const nav = page.getByRole("navigation", { name: "Stats sections" });
  for (const [label, id, widget] of [
    ["Visitors", "visitors", "liveNow"],
    ["Registrations", "registrations", "approvals"],
    ["Dashboard", "analytics", "anSales"],
    ["Sessions", "sessions", "sessions"],
    ["Money", "money", "pl"],
    ["Prices & areas", "catalog", "pricing"],
    ["Safety & privacy", "trust", "risk"],
    ["Messages & system", "health", "ops"],
  ] as const) {
    await nav.getByRole("button", { name: new RegExp(`^${label}`) }).click();
    await expect(page).toHaveURL(new RegExp(`s=${id}`));
    await expect(page.getByTestId(`stats-section-${id}`)).toBeVisible(SEEN);
    await expect(page.locator(`[data-widget="${widget}"]`)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
  }

  // A widget's own filter overrides the page's, for that widget alone.
  await nav.getByRole("button", { name: /^Money/ }).click();
  // A widget's own filter lives in its menu.
  await page.getByRole("button", { name: "More for Money in", exact: true }).click();
  await page.getByRole("button", { name: "Filter this card only" }).click();
  await page.getByRole("group", { name: "Filters for Money in" }).getByRole("button", { name: "Online" }).click();
  await expect(page).toHaveURL(/f_moneyHero=online\.all/);
  await page.getByRole("button", { name: "More for Money in", exact: true }).click();
  await page.getByRole("button", { name: "Change this card's filter" }).click();
  await expect(page.locator('[data-widget="moneyHero"]')).toContainText("Only this card: Online");

  await page.getByRole("button", { name: "Close the door" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Type in your identity" })).toBeVisible(SEEN);
});

test("SD-010 no section of the stats page names anybody", async () => {
  const cookie = passCookie(await tryDoor("123456", testAddress()));
  const { data, error } = await db.from("profiles").select("full_name, email").in("email", Object.values(QA_EMAILS));
  expect(error, error?.message).toBeNull();
  const names = (data ?? []).map((p) => String(p.full_name ?? "").trim()).filter((n) => n.length > 3);
  for (const section of ["overview", "liveview", "visitors", "registrations", "analytics", "reports", "sessions", "money", "catalog", "trust", "health", "settings"]) {
    const html = await (await fetch(`${BASE}/stats?s=${section}&range=all`, { headers: { Cookie: cookie } })).text();
    expect(html, section).toContain("stats-board");
    for (const email of Object.values(QA_EMAILS)) expect(html, `${section} names ${email}`).not.toContain(email);
    for (const name of names) expect(html, `${section} names a QA account`).not.toContain(name);
  }
});

test("SD-012 with no Google Analytics, the visitor reports show the site's own visits or say it is not connected, never a zero", async () => {
  // The gate and the local stack set no GA4_* variables (googleAnalyticsServer.ts),
  // which is exactly a clinic before the service account is added.
  test.skip(!!process.env.GA4_PROPERTY_ID, "GA4 is configured here");
  const cookie = passCookie(await tryDoor("123456", testAddress()));
  const since = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const { count, error } = await db.from("site_visits").select("id", { count: "exact", head: true }).not("visitor_id", "is", null).gte("started_at", since);
  expect(error, error?.message).toBeNull();
  const html = await (await fetch(`${BASE}/stats?s=analytics&range=7d`, { headers: { Cookie: cookie } })).text();
  for (const title of ["Visits by city", "Visits by source"]) expect(html).toContain(title);
  // Somebody the site followed: their city and source stand here. Nobody yet: said once, for every card waiting.
  if (!count) {
    expect(html).toContain("stats-not-connected");
    expect(html).toMatch(/Google Analytics isn(&#x27;|&#39;|')t connected to this page yet/);
    for (const id of ["locations", "sources"]) expect(html).not.toContain(`data-widget="${id}"`);
  }
});

test("SD-019 the Search Console widgets say Search Console is not connected, never a zero", async () => {
  // The gate and the local stack set no GSC_SITE_URL (searchConsoleServer.ts),
  // which is exactly staging, and the live site before the property is added.
  test.skip(!!process.env.GSC_SITE_URL, "Search Console is configured here");
  const cookie = passCookie(await tryDoor("123456", testAddress()));
  for (const [id, title] of [["searchOverview", "Google search performance"], ["searchQueries", "Top search queries"], ["searchPages", "Top pages in search"], ["searchWhere", "Search by country and device"], ["searchIndex", "Pages Google has indexed"]]) {
    const html = await (await fetch(`${BASE}/stats?s=reports&r=${id}&range=7d`, { headers: { Cookie: cookie } })).text();
    expect(html, id).toContain(title);
    expect(html, id).toMatch(/Google Search Console isn(&#x27;|&#39;|')t connected to this page yet/);
  }
});

test("SD-011 only a signed-in admin can show names, every reveal is logged, and the pass is theirs alone", async () => {
  const door = passCookie(await tryDoor("123456", testAddress()));
  const admin = await cookieHeaderFor(QA_EMAILS.admin);
  const patient = await cookieHeaderFor(QA_EMAILS.patientA);
  const reveal = (cookie: string) =>
    fetch(`${BASE}/api/admin/stats-names`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ from: "feed" }) });

  // A door holder who is not an admin sees initials and no way to show names.
  const plain = await (await fetch(`${BASE}/stats`, { headers: { Cookie: door } })).text();
  expect(plain).toContain("stats-board");
  expect(plain).not.toContain("Show names");
  // Nor any way into the back office: a figure links to its admin list only for an admin.
  const doorMoney = await (await fetch(`${BASE}/stats?s=money`, { headers: { Cookie: door } })).text();
  expect(doorMoney).toContain("stats-board");
  // The staging debug bar lists /admin/dashboard as a page to jump to, so look
  // for a drill-down link itself rather than the bare path.
  expect(doorMoney).not.toMatch(/\/admin\/dashboard\?section=/);
  const adminMoney = await (await fetch(`${BASE}/stats?s=money`, { headers: { Cookie: `${admin}; ${door}` } })).text();
  expect(adminMoney).toMatch(/\/admin\/dashboard\?section=money(&amp;|&)tab=/);
  expect((await reveal(`${patient}; ${door}`)).status).toBe(403);
  // An admin still needs the door.
  expect((await reveal(admin)).status).toBe(403);

  const before = new Date(Date.now() - 5_000).toISOString();
  const res = await reveal(`${admin}; ${door}`);
  expect(res.status).toBe(200);
  const names = /mr_stats_names=([^;]+)/.exec(res.headers.get("set-cookie") ?? "");
  expect(names, "the reveal sets its pass").not.toBeNull();
  const namesCookie = `mr_stats_names=${names![1]}`;

  // Logged before it was given.
  const { data: me } = await db.from("profiles").select("id").eq("email", QA_EMAILS.admin).single();
  const { data: rows, error } = await db
    .from("admin_activity_log")
    .select("details")
    .eq("action", "stats.names_revealed")
    .eq("actor_id", me!.id)
    .gte("created_at", before);
  expect(error, error?.message).toBeNull();
  expect(rows ?? []).toContainEqual({ details: { minutes: 15, from: "feed" } });

  const shown = await (await fetch(`${BASE}/stats`, { headers: { Cookie: `${admin}; ${door}; ${namesCookie}` } })).text();
  expect(shown).toContain("stats-names-on");
  expect(shown).toContain("Hide names");

  // The same pass in a browser without that admin's sign-in shows nothing.
  const copied = await (await fetch(`${BASE}/stats`, { headers: { Cookie: `${door}; ${namesCookie}` } })).text();
  expect(copied).toContain("stats-board");
  expect(copied).not.toContain("stats-names-on");

  const hidden = await fetch(`${BASE}/api/admin/stats-names`, { method: "DELETE", headers: { Cookie: `${admin}; ${door}; ${namesCookie}` } });
  expect(hidden.status).toBe(200);
  expect(hidden.headers.get("set-cookie") ?? "").toMatch(/mr_stats_names=;/);
});

test("SD-022 what the clinic owes and is owed reads the same here as in the admin", async ({ page, context }) => {
  // One sum, two screens: they used to disagree, and nobody could say which was right.
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  // With nothing owed the card closes to a sentence instead of a ₹0: that
  // sentence, and no other, reads as nought.
  const figure = async (id: string, nothingOwed: string) => {
    const card = page.locator(`[data-widget="${id}"]`);
    const said = card.locator(".bx-big, .bx-foldline").first();
    await expect(said).toBeVisible();
    const text = (await said.textContent()) ?? "";
    return text.trim() === nothingOwed ? "₹0" : text;
  };
  const rupees = (text: string) => Number(/₹([\d,]+(?:\.\d+)?)/.exec(text)?.[1].replace(/,/g, "") ?? NaN);
  const [youOwe, patientsOwe] = [rupees(await figure("owed", "Everyone is paid up.")), rupees(await figure("payLater", "Nobody owes you for a session."))];
  expect(youOwe).not.toBeNaN();
  expect(patientsOwe).not.toBeNaN();
  await expect(page.locator('[data-widget="owed"]')).not.toContainText("We couldn't read this one");

  await page.goto(`${BASE}/admin/dashboard`);
  await waitForSplashToClear(page);
  const main = page.getByRole("main");
  await expect(main).toContainText("Patients owe you", { ...SEEN, ignoreCase: true });
  const admin = (await main.innerText()).replace(/\s+/g, " ");
  const said = (label: RegExp) => rupees(label.exec(admin)?.[1] ?? "");
  // Home rounds to the rupee.
  expect(Math.abs(said(/you owe (₹[\d,]+)/i) - youOwe)).toBeLessThanOrEqual(1);
  expect(Math.abs(said(/patients owe you (₹[\d,]+)/i) - patientsOwe)).toBeLessThanOrEqual(1);
});

test("SD-013 Edit arranges the cards on Today, Done keeps them in this browser, Reset puts them back", async ({ page }) => {
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  const first = () => page.locator("[data-widget]").first();
  // Out of Edit a card with nothing to show closes to a line and goes last, so only which cards is fixed here.
  const cards = () => page.locator("[data-widget]").evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.widget).sort());
  const SHIPPED = ["goals", "owed", "payLater", "today", "unassigned"];
  await expect.poll(cards).toEqual(SHIPPED);

  await page.getByTestId("stats-edit").click();
  await expect(first()).toHaveAttribute("data-widget", "today");
  const bar = page.getByTestId("stats-editbar");
  await expect(bar.getByRole("heading", { name: "Editing your cards" })).toBeVisible();
  // While editing, a card's own controls give way to its arranging tools.
  await expect(page.getByRole("button", { name: "More for Sessions today", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Move Sessions today later" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sessions today moved to place 2" })).toBeAttached();
  await page.getByRole("button", { name: "Remove This month's goals from Today" }).click();
  await bar.getByRole("button", { name: "Add cards" }).click();
  await page.getByRole("button", { name: "Add Money in to Today" }).click();
  await page.getByRole("group", { name: "Size of You owe" }).getByRole("button", { name: "Full width" }).click();
  await bar.getByRole("button", { name: "Done", exact: true }).click();
  await expect(bar).toBeHidden();

  // Kept across a reload, and only in this browser.
  await page.reload();
  await boardReady(page);
  await expect(first()).toHaveAttribute("data-widget", "unassigned");
  await expect(page.locator('[data-widget="owed"]')).toHaveClass(/bx-s12/);
  await expect(page.locator('[data-widget="goals"]')).toHaveCount(0);
  await expect(page.locator('[data-widget="moneyHero"]')).toBeVisible();

  // Cancel throws an edit away; Reset to default brings back the shipped cards.
  await page.getByTestId("stats-edit").click();
  await page.getByRole("button", { name: "Remove You owe from Today" }).click();
  await page.getByTestId("stats-editbar").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('[data-widget="owed"]')).toBeVisible();
  await page.getByTestId("stats-edit").click();
  await page.getByTestId("stats-editbar").getByRole("button", { name: "Reset to default" }).click();
  await page.getByTestId("stats-editbar").getByRole("button", { name: "Done", exact: true }).click();
  await expect.poll(cards).toEqual(SHIPPED);
  expect(await page.evaluate(() => window.localStorage.getItem("mr-stats-home"))).toBeNull();

  // Refresh reads the figures again from the header.
  await page.getByTestId("stats-refresh").click();
  await expect(page.getByTestId("stats-live-pill")).toContainText(/updated/, SEEN);
});

test("SD-014 the report PDF is built on the server, behind the door, on the export letterhead", async () => {
  const report = (cookie: string | null, body: Record<string, unknown>) =>
    fetch(`${BASE}/api/stats-report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": testAddress(), ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
  const asked = { range: "30d", mode: "all", country: "all", overrides: { moneyHero: "online.all" }, sections: ["money", "sessions"] };
  // No pass: not a read of the books.
  expect((await report(null, asked)).status).toBe(401);
  const door = passCookie(await tryDoor("123456", testAddress()));
  expect((await report(door, { ...asked, sections: [] })).status).toBe(400);
  expect((await report(door, { ...asked, sections: ["nope"] })).status).toBe(400);
  const bad = await fetch(`${BASE}/api/stats-report`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: door }, body: "{not json" });
  expect(bad.status).toBe(400);

  const res = await report(door, asked);
  expect(res.status, await res.clone().text().catch(() => "")).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/pdf");
  expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="moverestore-stats-[a-z]+-30d-\d{4}-\d{2}-\d{2}\.pdf"/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
});

test("SD-015 a card compares its figure, a chart reads bar by bar and as a list, and a card's menu expands, downloads and removes", async ({ page }) => {
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);

  // A chart names what it counts, and is read bar by bar from the keyboard, value and time together.
  // The one about people: the seed always signs some up, and a chart of zeros is not drawn.
  await page.goto(`${BASE}/stats?s=registrations`);
  await boardReady(page);
  const people = page.locator('[data-widget="people"]');
  await expect(people).toContainText("New patients");
  await expect(people).toContainText("Week starting (IST)");
  await people.getByTestId("stats-line").focus();
  await page.keyboard.press("End");
  const tip = people.getByTestId("stats-line-tip");
  await expect(tip).toContainText(/^Week from \d+ \w+ \(so far\): \d/);
  await page.keyboard.press("ArrowLeft");
  await expect(tip).toContainText(/^Week from \d+ \w+: \d/);
  await people.getByText("See every week as a list").click();
  await expect(people.getByRole("row", { name: /^Week from / }).first()).toBeVisible();

  // The headline says how it moved against the period before, in words too.
  await page.goto(`${BASE}/stats?s=money`);
  await boardReady(page);
  const delta = page.locator('[data-widget="moneyHero"]').getByTestId("stats-delta");
  await expect(delta).toBeVisible();
  await expect(delta).toContainText("vs the 30 days before");
  // Each of compareFigures' wordings (statsCompare.ts): which one shows depends on what the seed booked back then.
  await expect(delta.locator(".bx-srnote")).toHaveText(/^(Up|Down) \d+(%|×) vs|^No change vs|^Up from 0 vs/);

  // The menu holds everything one can do with a widget; Escape hands focus back.
  const menuButton = page.getByRole("button", { name: "More for Money in", exact: true });
  await menuButton.click();
  const menu = page.getByRole("list", { name: "What you can do with Money in" });
  await expect(menu.getByRole("button", { name: "Expand" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Download as CSV" })).toBeVisible();
  // Money in is not one of the shipped cards on Today, so there is nothing to remove.
  await expect(menu.getByRole("button", { name: "Remove from Today" })).toHaveCount(0);
  // The door alone is not the back office: no admin links for a door holder.
  await expect(menu.getByRole("link", { name: /in the admin/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();

  const download = page.waitForEvent("download");
  await menuButton.click();
  await menu.getByRole("button", { name: "Download as CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^moverestore-stats-[a-z]+-30d-moneyHero\.csv$/);

  await menuButton.click();
  await menu.getByRole("button", { name: "Expand" }).click();
  const expanded = page.getByRole("dialog", { name: "Money in" });
  await expect(expanded).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(expanded).toBeHidden();

  // Remove from Today says where the card still lives, and Undo brings it back.
  await page.goto(`${BASE}/stats`);
  await boardReady(page);
  await page.getByRole("button", { name: "More for You owe", exact: true }).click();
  await page.getByRole("list", { name: "What you can do with You owe" }).getByRole("button", { name: "Remove from Today" }).click();
  await expect(page.locator('[data-widget="owed"]')).toHaveCount(0);
  const undo = page.getByTestId("stats-home-undo");
  await expect(undo).toContainText("It is still in Money");
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator('[data-widget="owed"]')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("mr-stats-home"))).toBeNull();
});

test("SD-016 picked dates and filters show as tags, travel in the link and the report, and a bad date falls back", async ({ page }) => {
  const door = passCookie(await tryDoor("123456", testAddress()));
  // Dates the clinic's clock has not reached, or past the 90 days kept, are not a range.
  const far = await (await fetch(`${BASE}/stats?range=custom&from=2001-01-01&to=2001-01-05`, { headers: { Cookie: door } })).text();
  expect(far).toContain("stats-board");
  expect(far).not.toContain("1 Jan – 5 Jan");

  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  await page.goto(`${BASE}/stats?s=money`);
  await boardReady(page);

  // A stretch of one's own: the first day the calendar shows, then today, then Apply.
  await page.getByTestId("stats-range").click();
  const picker = page.getByRole("dialog", { name: "Time range" });
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Custom range" }).click();
  await picker.locator(".bx-rp-day:visible:enabled").first().click();
  await picker.getByRole("button", { name: /, today/ }).click();
  await expect(picker).toContainText(/Shows .+ · vs the \d+ days before/);
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(/range=custom&from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/, SEEN);
  const url = new URL(page.url());
  const from = url.searchParams.get("from")!;
  const max = url.searchParams.get("to")!;
  const span = Math.round((Date.parse(max) - Date.parse(from)) / 86_400_000) + 1;
  await expect(page.locator('[data-widget="moneyHero"]').getByTestId("stats-delta")).toContainText(
    span === 1 ? "vs the day before" : `vs the ${span} days before`,
    SEEN
  );

  // A mode becomes a tag one can take off.
  await page.getByTestId("stats-filters").click();
  const panel = page.getByTestId("stats-filters-panel");
  await panel.getByRole("button", { name: "Online", exact: true }).click();
  await expect(page).toHaveURL(/mode=online/, SEEN);
  const tags = page.getByRole("list", { name: "Filters on" });
  await expect(tags.getByRole("button", { name: "Remove the filter Online" })).toBeVisible();

  await page.getByTestId("stats-copy-link").click();
  await expect(page.getByTestId("stats-link-note")).toContainText(/Link copied|address bar holds the same link/);

  await tags.getByRole("button", { name: "Remove the filter Online" }).click();
  await expect(page).not.toHaveURL(/mode=online/, SEEN);
  await expect(page).toHaveURL(/range=custom/);

  // The report follows the same dates and names them in its file.
  const res = await fetch(`${BASE}/api/stats-report`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": testAddress(), Cookie: door },
    body: JSON.stringify({ range: "custom", from, to: max, mode: "all", country: "all", sections: ["money"] }),
  });
  expect(res.status, await res.clone().text().catch(() => "")).toBe(200);
  expect(res.headers.get("content-disposition")).toContain(`-${from}-to-${max}-`);
});

test("SD-019 a window of hours and a stretch to the minute count back from now, say what they compare with, and keep Google's day reports out", async ({ page }) => {
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  await page.goto(`${BASE}/stats?s=money`);
  await boardReady(page);

  // Last hour: back from now, against the hour before.
  await page.getByTestId("stats-range").click();
  const picker = page.getByRole("dialog", { name: "Time range" });
  await picker.getByRole("button", { name: "Last hour", exact: true }).click();
  await expect(page).toHaveURL(/range=1h/, SEEN);
  await expect(page.locator('[data-widget="moneyHero"]').getByTestId("stats-delta")).toContainText("vs the hour before", SEEN);

  // From 00:30 on the first day the calendar shows, until now, the time typed in: the address holds the minute and "now".
  await page.getByTestId("stats-range").click();
  await picker.getByRole("button", { name: "Custom range" }).click();
  await picker.locator(".bx-rp-day:visible:enabled").first().click();
  await picker.getByLabel("Start time").fill("00:30");
  await picker.getByRole("checkbox", { name: "Until now" }).check();
  await expect(picker).toContainText("Shows Since");
  await expect(picker).toContainText("Google Analytics and Search Console widgets need");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/range=custom&from=\d{4}-\d{2}-\d{2}T00%3A30&to=now/, SEEN);
  await expect(page.getByTestId("stats-range")).toContainText(/^Time range: Since \d+ \w{3}, 00:30/);

  // Escape closes the picker without a change.
  await page.getByTestId("stats-range").click();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(/to=now/);

  // A hand-edited stretch that ends before it starts falls back to Last 30 days.
  const door = passCookie(await tryDoor("123456", testAddress()));
  const bad = await (await fetch(`${BASE}/stats?range=custom&from=2026-12-12T10:00&to=2026-12-12T09:00`, { headers: { Cookie: door } })).text();
  expect(bad).toContain("stats-board");
  expect(bad).not.toContain("10:00 – 09:00");
  expect(bad).toContain("Last 30 days");
});

test("SD-020 the Dashboard adds the total up, reads its charts day by day against the days before, and a phone gets the same cards", async ({ page }) => {
  // Visits to draw, cleared below: one long enough ago that the seven days before are known, and today's.
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const { data: made, error } = await db
    .from("site_visits")
    .insert([20, 0, 0].map((d) => ({ started_at: ago(d), last_at: ago(d) })))
    .select("id");
  expect(error, error?.message).toBeNull();
  try {
    await openDoor(page);
    await page.getByLabel("Your identity", { exact: true }).fill("123456");
    await page.getByRole("button", { name: "Enter" }).click();
    await boardReady(page);
    await page.goto(`${BASE}/stats?s=analytics&range=7d`);
    await boardReady(page);
    await expect(page.getByTestId("stats-section-analytics")).toBeVisible(SEEN);

    // The headline figures first, then sales by day beside how the total adds up.
    const cards = page.locator("[data-widget]");
    const ids = await cards.evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.widget));
    expect(ids.slice(0, 5)).toEqual(["kpSales", "kpVisits", "anOrders", "kpPaid", "anSales"]);
    // A database with no sale in the last seven days says that instead.
    await expect(page.locator('[data-widget="anBreakdown"]')).toContainText(/Sales before discounts.*Discounts.*Refunds.*Total sales|No sales in/);

    // Seven days and the seven before, read together: the day, its date in full, and the same day before.
    const visits = page.locator('[data-widget="anVisits"]');
    await expect(visits.getByRole("heading", { name: "Visits by day" })).toBeVisible();
    await expect(visits).toContainText("Date (IST)");
    await visits.getByTestId("stats-line").focus();
    await page.keyboard.press("End");
    const day = visits.getByTestId("stats-line-tip").locator("strong");
    await expect(day).toHaveText(/^\w{3} \d{1,2} \w+ \d{4} \(today so far\): [1-9]/);
    await expect(visits.getByTestId("stats-line-tip").locator("span")).toHaveText(/^\w{3} \d{1,2} \w+ \d{4}: /);
    const last = (await day.textContent()) ?? "";
    await page.keyboard.press("ArrowLeft");
    await expect(day).not.toHaveText(last);

    // A phone: the same cards, headline figures two across, nothing wider than its card.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cards).toHaveCount(ids.length);
    // Measured in one go: read one after another, the page may still be settling to its new width between two.
    const [first, second, total] = await cards.evaluateAll((all) =>
      ["kpSales", "kpVisits", "anVisits"].map((id) => {
        const { x, y, width } = all.find((e) => (e as HTMLElement).dataset.widget === id)!.getBoundingClientRect();
        return { x, y, width };
      })
    );
    expect(Math.abs(first.y - second.y)).toBeLessThan(2);
    expect(second.x).toBeGreaterThan(first.x + first.width - 1);
    expect(total.width).toBeGreaterThan(first.width * 1.9);
    const wide = await page.getByTestId("stats-section-analytics").evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(wide).toBe(false);
  } finally {
    await db.from("site_visits").delete().in("id", (made ?? []).map((r) => r.id as string));
  }
});

test("SD-021 Live View shows today beside the globe, reads itself again, says so when it cannot, and answers nobody without a pass", async ({ page }) => {
  // The route behind it asks for the same pass as the page, on every call.
  expect((await fetch(`${BASE}/api/stats-live`)).status).toBe(401);

  // The cookie pop-up opens over the globe's own buttons, bottom right.
  await answerCookieConsent(page);
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  const read = page.waitForResponse((r) => r.url().includes("/api/stats-live"));
  await page.getByRole("navigation", { name: "Stats sections" }).getByRole("button", { name: /^Live View/ }).click();
  await expect(page).toHaveURL(/s=liveview/);
  const figures = await (await read).json();
  const view = page.getByTestId("live-view");
  await expect(view).toHaveAttribute("data-state", "ok", SEEN);
  // Listened for from here, so the next read counts whichever step it lands in.
  const again = page.waitForResponse((r) => r.url().includes("/api/stats-live"), { timeout: 20_000 });

  // What was read is what is shown, and the header says the same number of visitors.
  await expect(page.getByTestId("live-visitors")).toContainText(String(figures.visitorsNow));
  await expect(page.getByTestId("live-sales")).toContainText(figures.totalSales);
  await expect(page.getByTestId("stats-live-pill")).toContainText(`${figures.visitorsNow} active now`);
  await expect(page.getByTestId("live-behaviour")).toContainText(/Booking.*Paying.*Paid/);
  // Always today and everyone: no range and no filters to say otherwise.
  await expect(page.getByTestId("stats-range")).toHaveCount(0);
  await expect(page.getByTestId("stats-filters")).toHaveCount(0);

  // The globe: the slow turn stops when asked, a place is found, and the map takes its place.
  const globe = page.getByTestId("live-globe");
  await page.getByRole("button", { name: "Stop the globe turning" }).click();
  await expect(globe).toHaveAttribute("data-spinning", "false");
  const search = page.getByRole("combobox", { name: "Search location" });
  await search.fill("beng");
  await expect(page.getByRole("option", { name: "Bengaluru, India" })).toBeVisible();
  await search.press("Enter");
  await expect(search).toHaveValue("Bengaluru, India");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(globe).toHaveAttribute("data-mode", "map");
  await page.getByRole("button", { name: "Hide the figures" }).click();
  await expect(page.getByTestId("live-sales")).not.toContainText(figures.totalSales);

  // It reads itself again. When it cannot, a first read says so and offers another try.
  await again;
  await page.route("**/api/stats-live", (r) => r.fulfill({ status: 503, json: { error: "down" } }));
  await page.goto(`${BASE}/stats?s=liveview`);
  await expect(page.getByTestId("live-failed")).toBeVisible(SEEN);
  await expect(page.getByTestId("live-sales")).toContainText("Couldn't read this just now.");
  await page.unroute("**/api/stats-live");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(view).toHaveAttribute("data-state", "ok", SEEN);

  // A phone: the globe first, the headline figures two across under it, nothing too wide.
  await page.setViewportSize({ width: 390, height: 844 });
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const [ball, visitors, sales] = [await box("live-globe"), await box("live-visitors"), await box("live-sales")];
  expect(visitors.y).toBeGreaterThan(ball.y + ball.height - 1);
  expect(Math.abs(visitors.y - sales.y)).toBeLessThan(2);
  expect(sales.x).toBeGreaterThan(visitors.x + visitors.width - 1);
  expect(await view.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
  await page.getByRole("button", { name: "Search location" }).click();
  await expect(search).toBeFocused();
});

test("SD-017 Today shows the month against its goals, says plainly when none are set, and a phone stacks it by priority", async ({ browser }) => {
  const door = passCookie(await tryDoor("123456", testAddress()));
  const home = async () => (await fetch(`${BASE}/stats`, { headers: { Cookie: door } })).text();

  await db.from("stats_door_controls").update({ goal_money_paise: null, goal_sessions: null }).eq("id", 1);
  const none = await home();
  expect(none).toMatch(/This month(&#x27;|&#39;|')s goals/);
  expect(none).toContain("No monthly goals are set yet.");
  // Says nothing about where goals are set: the door holder may not be an admin.
  expect(none).not.toMatch(/Sign-in &amp; security|Settings → /);

  const { error } = await db.from("stats_door_controls").update({ goal_money_paise: 5_000_000, goal_sessions: 40 }).eq("id", 1);
  expect(error, error?.message).toBeNull();
  const set = await home();
  expect(set).toMatch(/of ₹50K · \d+%/);
  expect(set).toMatch(/of 40 · \d+%/);
  expect(set).toMatch(/On pace|Behind|Goal reached/);
  expect(set).toContain("where an even pace would be by the end of today");

  // A phone keeps the same cards, most urgent first, and the header's door button keeps its name.
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const page = await phone.newPage();
  await openDoor(page);
  await page.getByLabel("Your identity", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await boardReady(page);
  const shown = page.locator("[data-widget]:visible");
  await expect(shown.first()).toBeVisible();
  // Short enough to take in: five cards, the same ones a computer shows.
  expect(await shown.count()).toBeLessThanOrEqual(5);
  // Above the sections: which site, a refresh, and one menu for the rest. The date sits beside the title.
  await expect(page.getByTestId("stats-env")).toBeVisible();
  await expect(page.getByTestId("stats-range")).toBeVisible();
  await expect(page.getByTestId("stats-filters")).toBeHidden();
  await expect(page.getByRole("button", { name: "Create report" })).toBeHidden();
  await page.getByTestId("stats-page-menu").click();
  const menu = page.getByRole("list", { name: "What you can do with this page" });
  for (const name of ["Filters", "Create report", "Edit your cards", "Copy a link to this view", "Close the door"]) await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
  await menu.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByTestId("stats-filters-panel")).toBeVisible();

  // The page is as wide as the phone, never the phone's window onto a wider one: a tap would land on another card.
  for (const id of ["visitors", "registrations", "analytics", "reports", "sessions", "catalog", "trust", "health", "settings", "money"]) {
    await page.goto(`${BASE}/stats?s=${id}`);
    await boardReady(page);
    expect(await page.evaluate(() => window.innerWidth), id).toBe(375);
  }
  // The date sits beside the title.
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const range = (await page.getByTestId("stats-range").boundingBox())!;
  expect(range.x).toBeGreaterThan(title.x);
  expect(range.y).toBeLessThan(title.y + title.height);

  // A section opens on its first few cards; the rest are one line each, and open with a tap.
  await page.goto(`${BASE}/stats?s=money`);
  await boardReady(page);
  const pl = page.locator('[data-widget="pl"]');
  await expect(pl).not.toContainText("What is left once everyone is paid", SEEN);
  const folded = page.locator(".bx-fold.bx-closed").first();
  await expect(folded).toBeVisible();
  const id = await folded.getAttribute("data-widget");
  const closed = (await folded.boundingBox())!;
  expect(closed.height).toBeLessThan(120);
  await folded.click();
  const opened = page.locator(`[data-widget="${id}"]`);
  await expect(opened.locator(".bx-foldbtn")).toHaveAttribute("aria-expanded", "true");
  expect((await opened.boundingBox())!.height).toBeGreaterThan(closed.height);
  await opened.locator(".bx-foldbtn").click();
  await expect(opened.locator(".bx-foldbtn")).toHaveAttribute("aria-expanded", "false");
  await phone.close();
});

test("SD-018 only a Settings admin sets the goals, and the weekly summary only goes to active admins", async () => {
  const save = (body: Record<string, unknown>, cookie?: string) =>
    fetch(`${BASE}/api/admin/stats-goals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
  const { data: people, error } = await db.from("profiles").select("id, email").in("email", [QA_EMAILS.admin, QA_EMAILS.patientA]);
  expect(error, error?.message).toBeNull();
  const adminId = people!.find((p) => p.email === QA_EMAILS.admin)!.id as string;
  const patientId = people!.find((p) => p.email === QA_EMAILS.patientA)!.id as string;
  const ok = { goalMoneyRupees: 75000, goalSessions: 30, summaryAdminIds: [adminId] };

  expect((await save(ok)).status).toBe(403);
  expect((await save(ok, await cookieHeaderFor(QA_EMAILS.patientA))).status).toBe(403);
  const admin = await cookieHeaderFor(QA_EMAILS.admin);
  expect((await save({ ...ok, goalMoneyRupees: 10.5 }, admin)).status).toBe(400);
  expect((await save({ ...ok, summaryAdminIds: [patientId] }, admin)).status).toBe(400);
  const bad = await fetch(`${BASE}/api/admin/stats-goals`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: admin }, body: "{not json" });
  expect(bad.status).toBe(400);

  const before = new Date(Date.now() - 5_000).toISOString();
  const res = await save(ok, admin);
  expect(res.status, await res.clone().text()).toBe(200);
  const { data: row } = await db.from("stats_door_controls").select("goal_money_paise, goal_sessions, weekly_summary_admin_ids").eq("id", 1).single();
  expect(row).toEqual({ goal_money_paise: 7_500_000, goal_sessions: 30, weekly_summary_admin_ids: [adminId] });
  const { data: logged } = await db
    .from("admin_activity_log")
    .select("details")
    .eq("action", "stats_goals.set")
    .eq("actor_id", adminId)
    .gte("created_at", before);
  expect((logged ?? []).length).toBeGreaterThan(0);

  // The screen that sets them, beside the door's own settings.
  const screen = await (await fetch(`${BASE}/admin/dashboard?section=settings&tab=access&sub=security`, { headers: { Cookie: admin } })).text();
  expect(screen).toContain("stats-goals-settings");
  expect(screen).toContain("Weekly summary email");
});

test("SD-023 on a phone no section is wider than the screen, and a sideways swipe moves nothing", async ({ page, context }) => {
  // A count's hidden words once escaped their row, and the phone zoomed out
  // to a page four screens wide with the board in a corner.
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const pass = passCookie(await tryDoor("123456", testAddress()));
  await context.addCookies([{ name: "mr_stats_door", value: pass.split("=")[1], url: BASE }]);
  await page.goto(`${BASE}/stats`);
  await waitForSplashToClear(page);
  await boardReady(page);
  // Four sections in the bar at the bottom, and every one of them under More.
  // The dev server's own badge sits on the bar's first button; no built site has it.
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  const bar = page.locator(".bx-tabbar");
  for (const [name, id] of [["Visitors", "visitors"], ["Registered", "registrations"], ["Dashboard", "analytics"], ["Today", "overview"]]) {
    await bar.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByTestId(`stats-section-${id}`)).toBeVisible(SEEN);
    await expect(bar.getByRole("button", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-current", "page");
  }
  const sheet = page.getByTestId("stats-more");
  const more = bar.getByRole("button", { name: "More", exact: true });
  await more.click();
  const sections = sheet.getByRole("group").getByRole("button");
  const count = 12;
  await expect(sections).toHaveCount(count);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();
  for (let i = 0; i < count; i++) {
    await more.click();
    await sections.nth(i).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".bx-busy")).toHaveCount(0, SEEN);
    const seen = await page.evaluate(() => {
      window.scrollTo(600, window.scrollY);
      return { width: document.documentElement.scrollWidth, moved: window.scrollX };
    });
    expect(seen, `section ${i + 1}`).toEqual({ width: 390, moved: 0 });
  }
});

test("SD-024 Visitors and Registrations list who came, from where and what they did, and name nobody", async ({ page, context }) => {
  // Two visits of our own, cleared below: a patient who signed in, and somebody who did not. And one who refused.
  const { data: patient } = await db.from("profiles").select("id, full_name").eq("email", QA_EMAILS.patientA).single();
  const [known, unknown] = [crypto.randomUUID(), crypto.randomUUID()];
  const t = Date.now() - 60_000;
  const common = { started_at: new Date(t).toISOString(), last_at: new Date(t + 30_000).toISOString(), country: "IN" };
  const { data: made, error } = await db
    .from("site_visits")
    .insert([
      { ...common, visitor_id: known, user_id: patient!.id, city: "Mysuru", device: "Android phone", source: "whatsapp", steps: [{ t, k: "page", p: "/" }, { t: t + 20_000, k: "page", p: "/faq" }] },
      { ...common, visitor_id: unknown, user_id: null, city: "Kochi", device: "Windows PC", source: "google", steps: [{ t, k: "page", p: "/conditions" }] },
    ])
    .select("id");
  expect(error, error?.message).toBeNull();
  const refused = await db.from("site_visits").insert({}).select("id").single();
  expect(refused.error, refused.error?.message).toBeNull();
  try {
    const pass = passCookie(await tryDoor("123456", testAddress()));
    await context.addCookies([{ name: "mr_stats_door", value: pass.split("=")[1], url: BASE }]);
    await page.goto(`${BASE}/stats?s=visitors`);
    await waitForSplashToClear(page);
    await boardReady(page);
    // Opens on today, and says so with the date.
    await expect(page.getByTestId("stats-range")).toContainText("Today");
    await expect(page.getByTestId("stats-when")).toContainText(/\w{3} \d{1,2} \w+ \d{4}, up to .* IST/);
    await expect(page.getByTestId("stats-not-followed")).toContainText(/more visits? ha(s|ve) no row/);

    const rows = page.getByTestId("stats-visitor");
    const signedIn = rows.filter({ hasText: "Mysuru, India" }).first();
    await expect(signedIn).toContainText("WhatsApp link");
    await expect(signedIn).toContainText("Patient");
    await expect(signedIn).not.toContainText(String(patient!.full_name));
    await expect(rows.filter({ hasText: "Kochi, India" }).first()).toContainText(/Visitor \d{4}/);
    const html = await (await fetch(`${BASE}/stats?s=visitors`, { headers: { Cookie: pass } })).text();
    for (const secret of [known, unknown, String(patient!.full_name)]) expect(html).not.toContain(secret);

    // A row opens from the keyboard on everything that person did; Escape hands focus back.
    await signedIn.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByTestId("stats-person");
    await expect(sheet).toContainText("Android phone");
    await expect(sheet.getByRole("listitem")).toContainText(["Opened Home", "Opened FAQ"]);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(signedIn).toBeFocused();

    await page.getByLabel("Search visitors").fill("kochi");
    await expect(rows.filter({ hasText: "Mysuru" })).toHaveCount(0);
    await expect(rows.filter({ hasText: "Kochi" }).first()).toBeVisible();

    // Registrations follow the page's range; the seed signed people up.
    await page.goto(`${BASE}/stats?s=registrations&range=all`);
    await boardReady(page);
    await expect(page.getByTestId("stats-registration").first()).toContainText(/Patient|Therapist|Hospital/);
    await page.getByTestId("stats-registration").first().click();
    await expect(sheet).toContainText("Registered on");
  } finally {
    await db.from("site_visits").delete().in("id", [...(made ?? []).map((r) => r.id as string), refused.data!.id as string]);
  }
});

test("SD-025 a report opens from the list and goes back to it, and Settings in use shows the clinic's own values", async ({ page, context }) => {
  const pass = passCookie(await tryDoor("123456", testAddress()));
  await context.addCookies([{ name: "mr_stats_door", value: pass.split("=")[1], url: BASE }]);
  await page.goto(`${BASE}/stats?s=reports`);
  await waitForSplashToClear(page);
  await boardReady(page);
  await page.getByTestId("stats-reports").getByRole("button", { name: /^Total sales by day/ }).click();
  await expect(page).toHaveURL(/s=reports&r=anSales/);
  await expect(page.getByRole("heading", { level: 1, name: "Total sales by day" })).toBeFocused();
  await expect(page.locator('[data-widget="anSales"]')).toBeVisible();
  await page.getByRole("button", { name: "All reports" }).click();
  await expect(page.getByTestId("stats-reports")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Total sales by day" })).toBeVisible();

  const { data: settings, error } = await db.from("site_settings").select("booking_horizon_days").limit(1).maybeSingle();
  await page.goto(`${BASE}/stats?s=settings`);
  await boardReady(page);
  const list = page.getByTestId("stats-settings");
  await expect(list).toContainText("Booking");
  if (!error && settings) await expect(list).toContainText(`${settings.booking_horizon_days} day`);
  // Nothing about where they are changed: a door holder may not be an admin.
  await expect(list).not.toContainText(/Settings →|admin\/dashboard/);
});

test("SD-006 only an admin with Settings may change the door", async () => {
  expect((await saveSettings(DEFAULT_BODY)).status).toBe(403);
  expect((await saveSettings(DEFAULT_BODY, await cookieHeaderFor(QA_EMAILS.patientA))).status).toBe(403);
  const admin = await cookieHeaderFor(QA_EMAILS.admin);
  const short = await saveSettings({ ...DEFAULT_BODY, newIdentity: "12345" }, admin);
  expect(short.status).toBe(400);
  const placeholder = await saveSettings({ ...DEFAULT_BODY, newIdentity: "123456" }, admin);
  expect(placeholder.status).toBe(400);
});

test("SD-007 a new identity works at once, retires 123456 and every pass it gave", async ({ page }) => {
  const admin = await cookieHeaderFor(QA_EMAILS.admin);
  const opened = await tryDoor("123456", testAddress());
  expect(opened.status).toBe(200);
  const oldPass = passCookie(opened);

  const words = { ...DEFAULT_BODY, heading: "Who goes there?", wrongText: "Not on the list." };
  const res = await saveSettings({ ...words, newIdentity: "e2e-door-identity" }, admin);
  expect(res.status, await res.clone().text()).toBe(200);
  expect((await res.json()).identityChanged).toBe(true);

  // The stored row holds a hash, never what was typed.
  const { data } = await db.from("stats_door_controls").select("identity_hash").eq("id", 1).single();
  expect(data?.identity_hash).toBeTruthy();
  expect(String(data?.identity_hash)).not.toContain("e2e-door-identity");

  const address = testAddress();
  const old = await tryDoor("123456", address);
  expect(old.status).toBe(403);
  expect((await old.json()).error).toBe("Not on the list.");
  expect((await tryDoor("e2e-door-identity", address)).status).toBe(200);

  // The pass the old identity gave no longer opens the page.
  const html = await (await fetch(`${BASE}/stats`, { headers: { Cookie: oldPass } })).text();
  expect(html).not.toContain("stats-board");
  expect(html).toContain("Who goes there?");

  await openDoor(page);
  await expect(page.getByRole("heading", { level: 1, name: "Who goes there?" })).toBeVisible(SEEN);
});

test("SD-009 without a pass, asking for a section shows the door and no figures", async () => {
  const html = await (await fetch(`${BASE}/stats?s=money&range=all`)).text();
  expect(html).not.toContain("stats-board");
  expect(html).not.toContain("stats-section-money");
  expect(html).toContain("stats-door-identity");
});

test("SD-008 asking for an admin sign-in hides the door from everyone else", async () => {
  const { error } = await db.from("stats_door_controls").update({ require_admin: true }).eq("id", 1);
  expect(error, error?.message).toBeNull();
  try {
    expect((await fetch(`${BASE}/stats`)).status).toBe(404);
    expect((await tryDoor("e2e-door-identity", testAddress())).status).toBe(404);
    // The report route answers the same 404, and says nothing about who it is for.
    const report = await fetch(`${BASE}/api/stats-report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sections: ["money"] }) });
    expect(report.status).toBe(404);
    const patient = await cookieHeaderFor(QA_EMAILS.patientA);
    expect((await fetch(`${BASE}/stats`, { headers: { Cookie: patient } })).status).toBe(404);
    const admin = await cookieHeaderFor(QA_EMAILS.admin);
    expect((await fetch(`${BASE}/stats`, { headers: { Cookie: admin } })).status).toBe(200);
  } finally {
    await db.from("stats_door_controls").update({ require_admin: false }).eq("id", 1);
  }
});
