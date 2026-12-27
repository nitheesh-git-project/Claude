// HV-OFF: with the master switch off, nothing offers a home visit.
//
// The switch is flipped **straight in the database** here on purpose. Going
// through /api/admin/update-setting is the easy case: that route calls
// revalidatePath, so the ISR-cached pages are purged for it. Anything else
// that changes the column -- a hand edit, a data reset, a restore -- leaves
// those caches alone, and /book-home-visit is the page where being stale
// means quoting a price for a visit nobody will make. It renders per request
// for exactly that reason.
import { openFold } from "./foldHelpers";
import { test, expect } from "@playwright/test";
import { BASE, browserCookiesFor, QA_EMAILS, adminClient, profileIdFor, settleNetwork } from "./helpers";
const SHOT = "/tmp/claude-0/-home-user-Claude/4aa46951-8474-5745-b94b-f692208ce89d/scratchpad/shots";

test("HV-OFF-001: no page, link or offer survives the switch", async ({ page, context, request }) => {
  // It walks four dashboard pages and waits for each to go idle. Measured at
  // 29.3s against a 30s budget, so it was passing by four tenths of a second
  // -- a red line waiting for a slower afternoon, on a case that describes a
  // working product either way.
  test.setTimeout(180_000);

  const admin = adminClient();
  // Flipped straight in the database on purpose: that is the case ISR could
  // not survive, since nothing calls revalidatePath.
  await admin.from("site_settings").update({ home_visit_enabled: false }).not("id", "is", null);
  try {
    await context.addCookies(await browserCookiesFor(QA_EMAILS.patientA));
    for (const p of ["/book-home-visit", "/home-visit"]) {
      const res = await request.get(`${BASE}${p}`);
      console.log(p, res.status());
      expect(res.status()).toBe(404);
    }
    for (const p of [
      "/patient/dashboard",
      "/patient/dashboard/book",
      "/patient/dashboard/suggested",
      "/patient/dashboard/sessions",
    ]) {
      await page.goto(`${BASE}${p}`);
      await settleNetwork(page);
      const links = await page.locator('a[href*="home-visit"]').count();
      const html = await page.content();
      console.log(p, "links:", links, "mentions:", (html.match(/[Hh]ome [Vv]isit/g) ?? []).length);
      expect(links, `${p} links to home visit`).toBe(0);
    }
    await page.goto(`${BASE}/patient/dashboard/book`);
    await settleNetwork(page);
    await page.screenshot({ path: `${SHOT}/hv-off-book.png`, fullPage: false });
  } finally {
    await admin.from("site_settings").update({ home_visit_enabled: true }).not("id", "is", null);
  }
});

// HV-OFF-002: the switch says what it does not cancel, and asks first.
//
// Driven as a screen because nothing here changes a route or a row: the
// commitment count is a read the page already had, and what was missing was
// an admin being able to see it before switching a service off. The number
// itself is unit-tested (`homeVisitCommitment.test.ts`); what needs a real
// browser is that the dialog appears at all, that cancelling changes
// nothing, and that the **on** direction asks nothing -- turning a service on
// takes nothing from anybody, and a prompt there is the dialog nobody reads.
test("HV-OFF-002: switching off asks first only when something is owed", async ({
  page,
  context,
}) => {
  // Every toggle here fires a router.refresh(), and refreshing the admin
  // dashboard re-runs ~49 queries and re-renders all 34 screens. Six of those
  // plus two cold loads is minutes, not seconds -- which is the dashboard
  // working as designed rather than anything this case is testing.
  test.setTimeout(240_000);

  const admin = adminClient();
  await admin.from("site_settings").update({ home_visit_enabled: true }).not("id", "is", null);
  await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));

  // No networkidle anywhere in this case: this sandbox blocks the *browser*
  // from reaching Supabase, so RealtimeRefresh's socket retries for ever and
  // the page is never idle. Everything read here is server-rendered.
  const settingsUrl = `${BASE}/admin/dashboard?section=settings&tab=programmes`;
  const toggle = page.getByRole("button", { name: "Offer home visits" });

  // --- Nothing outstanding: no note, no dialog, one tap. ---------------
  // The default, and worth asserting: a confirmation that always appears is
  // the dialog nobody reads, which is what would make the one that matters
  // invisible.
  await admin
    .from("home_visit_package_purchases")
    .delete()
    .eq("notes", "e2e HV-OFF-002 fixture");

  // "Nothing outstanding" is this case's premise, and it is about the whole
  // database rather than about this fixture: the switch counts every active
  // purchase with visits still to deliver, so one left behind by any earlier
  // spec makes the dialog appear and this case fail describing a screen that
  // is working exactly as designed. That is precisely what happened -- two
  // `pay_e2erace` purchases whose own cleanup had been refused by
  // `refund_attempts`' restrict keys. So the premise is asserted, and named,
  // rather than assumed: the same posture pay-later.spec.ts takes when its
  // money fixtures cannot be cleared.
  const { data: outstanding } = await admin
    .from("home_visit_package_purchases")
    .select("id, visit_count, visits_used")
    .eq("status", "active");
  const stillOwed = (outstanding ?? [])
    .filter((p) => (p.visit_count ?? 0) - (p.visits_used ?? 0) > 0)
    .map((p) => p.id);
  // Parked rather than demanded: the count reads every *active* purchase, so
  // insisting on a pristine database would make this case a report on
  // whatever ran before it. They go back exactly as they were in the finally
  // below, whatever happens in between -- and `expired` is chosen because it
  // is the one status that takes a purchase out of the count without
  // pretending anybody cancelled or refunded anything.
  if (stillOwed.length > 0) {
    await admin
      .from("home_visit_package_purchases")
      .update({ status: "expired" })
      .in("id", stillOwed);
  }

  // Declared out here because the finally below has to clean it up, and a
  // `const` inside the try is not in scope there.
  let fixturePurchaseId: string | null = null;

  try {
    await page.goto(settingsUrl);
    await openFold(page, "prog-home-visits");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // --- Three visits owed: the switch says so, and asks. ----------------
  const { data: pkg } = await admin
    .from("home_visit_packages")
    .select("id")
    .eq("active", true)
    .limit(1)
    .single();
  const patientId = await profileIdFor(admin, QA_EMAILS.patientA);
  const { data: purchase, error: insertError } = await admin
    .from("home_visit_package_purchases")
    .insert({
      patient_id: patientId,
      package_id: pkg!.id,
      visit_count: 4,
      visits_used: 1,
      status: "active",
      payment_status: "paid",
      notes: "e2e HV-OFF-002 fixture",
    })
    .select("id")
    .single();
  expect(insertError, insertError?.message).toBeNull();
  fixturePurchaseId = purchase!.id;

    await page.goto(settingsUrl);
    await openFold(page, "prog-home-visits");
    // The count is a purchase the map in ADM-CAT-012 could not show: this
    // fixture carries no address, so it belongs to no area.
    await expect(page.getByText(/3 paid visits across 1 purchase/i)).toBeVisible();

    await toggle.click();
    // ConfirmDialog is an **alertdialog**, not a dialog: it interrupts to ask
    // a question and its message is its own name.
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/3 paid visits across 1 purchase/i);
    await expect(dialog).toContainText(/only stops new sales/i);
    await page.screenshot({ path: `${SHOT}/hv-off-confirm.png`, fullPage: false });

    // Cancelling leaves both the switch and the column as they were.
    await dialog.getByRole("button", { name: "No" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const { data: still } = await admin
      .from("site_settings")
      .select("home_visit_enabled")
      .limit(1)
      .single();
    expect(still?.home_visit_enabled, "cancelling must not write").toBe(true);

    await toggle.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Yes" }).click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // The on direction asks nothing: turning a service on takes nothing from
    // anybody.
    await toggle.click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  } finally {
    if (fixturePurchaseId) {
      await admin.from("home_visit_package_purchases").delete().eq("id", fixturePurchaseId);
    }
    await admin.from("site_settings").update({ home_visit_enabled: true }).not("id", "is", null);
    // The park is released here rather than after the first half, because the
    // second half asserts an exact figure -- "3 paid visits across 1
    // purchase" -- which is only true while its own fixture is the only
    // thing outstanding.
    if (stillOwed.length > 0) {
      await admin
        .from("home_visit_package_purchases")
        .update({ status: "active" })
        .in("id", stillOwed);
    }
  }
});

// HV-OFF-003: the switch alone is not "bookable". With home visits switched
// on but no service area active, the public site announces the mode and sells
// nothing: no "Check my pincode" button to a dead end, no pincode box, no
// Home visit item in the nav -- the same rule the switch-off case above
// enforces, one step earlier. The areas are put back exactly as they were.
test("HV-OFF-003: switched on with no area served is announced, not sold", async ({ page, request }) => {
  test.setTimeout(120_000);
  const admin = adminClient();
  const { data: active } = await admin.from("home_visit_areas").select("id").eq("active", true);
  const ids = (active ?? []).map((a) => a.id as string);
  await admin.from("site_settings").update({ home_visit_enabled: true }).not("id", "is", null);
  try {
    if (ids.length > 0) await admin.from("home_visit_areas").update({ active: false }).in("id", ids);

    const res = await request.get(`${BASE}/home-visit`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain("Home visits are on their way");
    // Nothing on the page leads into the booking funnel or asks for a pincode.
    expect(html).not.toContain('href="/book-home-visit"');
    expect(html).not.toContain("hero-pincode-check");

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/`);
    await expect(page.getByRole("navigation").first().getByRole("link", { name: "Home visit" })).toHaveCount(0);
    const band = page.getByText("Home visits are coming soon.");
    await expect(band).toHaveCount(1);
    await expect(page.locator('a[href="/book-home-visit"]')).toHaveCount(0);
  } finally {
    if (ids.length > 0) await admin.from("home_visit_areas").update({ active: true }).in("id", ids);
  }
});
