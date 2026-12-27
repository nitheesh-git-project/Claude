// A partner's referrals: the one-open-referral-per-patient rule holding
// under concurrency, and the withdraw control saying something when the
// network drops.
//
// REF-001 is the audit finding it exists for: the route checked for an open
// referral and inserted in a separate statement, so simultaneous submissions
// for one phone number all passed the check. The partial unique index
// `patient_referrals_one_open_per_phone` is what holds it now.
//
// Fixtures are marked by patient name and deleted before and after.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, clinicSlot, cookieHeaderFor, createFixtureAccount, deleteFixtureAccount, profileIdFor, waitForSplashToClear } from "./helpers";

const db = adminClient();
const MARKER = "E2E Referral Rule";
// A real-shaped Indian mobile the QA data does not otherwise use.
const PHONE = "+91 98111 22334";

async function cleanup() {
  await db.from("patient_referrals").delete().like("patient_name", `${MARKER}%`);
}

test.beforeAll(cleanup);
test.afterAll(cleanup);

test("REF-001: simultaneous referrals for one patient leave exactly one open", async () => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const cookie = await cookieHeaderFor(QA_EMAILS.hospital);
  const submit = () =>
    fetch(`${BASE}/api/hospital/submit-referral`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        patientName: `${MARKER} race`,
        patientPhone: PHONE,
        medicalIssue: "Lower back pain after a fall",
        visitMode: "online",
        patientAge: 58,
        patientConsent: true,
      }),
    });

  const responses = await Promise.all(Array.from({ length: 5 }, submit));
  const statuses = responses.map((r) => r.status).sort();
  expect(statuses.filter((s) => s === 200), statuses.join(",")).toHaveLength(1);
  // Every other one is the friendly refusal, never a 500.
  expect(statuses.filter((s) => s === 409), statuses.join(",")).toHaveLength(4);

  const { data } = await db
    .from("patient_referrals")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("patient_phone", PHONE)
    .in("status", ["pending_review", "therapist_assigned", "invite_sent"]);
  expect(data ?? []).toHaveLength(1);
});

test("REF-002: a withdrawn referral frees the number for a new one", async () => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  await cleanup();
  const { data: first } = await db
    .from("patient_referrals")
    .insert({
      hospital_id: hospitalId,
      patient_name: `${MARKER} first`,
      patient_phone: PHONE,
      medical_issue: "Knee pain",
      visit_mode: "online",
      status: "withdrawn",
    })
    .select("id")
    .single();
  expect(first?.id).toBeTruthy();

  const cookie = await cookieHeaderFor(QA_EMAILS.hospital);
  const res = await fetch(`${BASE}/api/hospital/submit-referral`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({
      patientName: `${MARKER} second`,
      patientPhone: PHONE,
      medicalIssue: "Knee pain again",
      visitMode: "online",
      patientAge: 58,
      patientConsent: true,
    }),
  });
  expect(res.status, await res.text()).toBe(200);
});

test("REF-004: a referral needs the patient's consent and age, and keeps them", async () => {
  await cleanup();
  const cookie = await cookieHeaderFor(QA_EMAILS.hospital);
  const post = (extra: Record<string, unknown>) =>
    fetch(`${BASE}/api/hospital/submit-referral`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        patientName: `${MARKER} consent`,
        patientPhone: PHONE,
        medicalIssue: "Hip stiffness after surgery",
        visitMode: "online",
        ...extra,
      }),
    });

  const noConsent = await post({ patientAge: 64 });
  expect(noConsent.status).toBe(400);
  expect((await noConsent.json()).error).toMatch(/agreed to be referred/);
  const noAge = await post({ patientConsent: true });
  expect(noAge.status).toBe(400);
  const badEmail = await post({ patientConsent: true, patientAge: 64, patientEmail: "not-an-email" });
  expect(badEmail.status).toBe(400);

  const ok = await post({ patientConsent: true, patientAge: 64, patientEmail: "asha@example.test" });
  expect(ok.status, await ok.clone().text()).toBe(200);
  const { data } = await db
    .from("patient_referrals")
    .select("patient_age, patient_email, patient_consent_at")
    .like("patient_name", `${MARKER} consent`)
    .single();
  expect(data?.patient_age).toBe(64);
  expect(data?.patient_email).toBe("asha@example.test");
  expect(data?.patient_consent_at).toBeTruthy();
});

test("REF-003: a dropped connection while withdrawing is said, not swallowed", async ({ browser }) => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  await cleanup();
  await db.from("patient_referrals").insert({
    hospital_id: hospitalId,
    patient_name: `${MARKER} withdraw`,
    patient_phone: PHONE,
    medical_issue: "Shoulder stiffness",
    visit_mode: "online",
    status: "pending_review",
  });

  const ctx = await browser.newContext();
  await ctx.addCookies(await browserCookiesFor(QA_EMAILS.hospital));
  const page = await ctx.newPage();
  await page.route("**/api/hospital/withdraw-referral", (route) => route.abort("failed"));
  await page.goto(`${BASE}/hospital/dashboard/referrals`);

  const row = page.locator("tr, li").filter({ hasText: `${MARKER} withdraw` }).first();
  await row.getByRole("button", { name: "Withdraw" }).click();
  // The confirm dialog.
  await page.getByRole("button", { name: /^(Withdraw|Confirm|Yes)/ }).last().click();

  await expect(page.getByText(/Couldn't reach the clinic/)).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});

test("REF-005: a declined referral cannot be assigned, and the screen says so", async () => {
  await cleanup();
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const { data: referral } = await db
    .from("patient_referrals")
    .insert({
      hospital_id: hospitalId,
      patient_name: `${MARKER} declined`,
      patient_phone: "+91 98111 22399",
      medical_issue: "Back pain",
      visit_mode: "online",
      status: "declined",
    })
    .select("id")
    .single();
  expect(referral?.id).toBeTruthy();

  const res = await fetch(`${BASE}/api/admin/assign-referral`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: await cookieHeaderFor(QA_EMAILS.admin) },
    body: JSON.stringify({
      referralId: referral!.id,
      therapistId,
      slotDateTime: clinicSlot(5, 11),
    }),
  });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(409);
  expect(body.code).toBe("referral_not_assignable");
  expect(body.error).toMatch(/was declined/);
  const { data: after } = await db.from("patient_referrals").select("status, assigned_therapist_id").eq("id", referral!.id).single();
  expect(after).toMatchObject({ status: "declined", assigned_therapist_id: null });
  await cleanup();
});

// A sent registration link nobody used (src/lib/referralReminder.ts): the
// send moment is stamped by trigger, the partner reads its age, and after
// the reminder threshold it joins the admin's "Link not used" view.
test("REF-006: sending the link stamps when it went out, by trigger", async () => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const { data: row } = await db
    .from("patient_referrals")
    .insert({
      hospital_id: hospitalId,
      patient_name: `${MARKER} stamp`,
      patient_phone: "+91 98111 22336",
      medical_issue: "Neck stiffness",
      visit_mode: "online",
      status: "pending_review",
    })
    .select("id")
    .single();
  const before = Date.now();
  const { error } = await db.from("patient_referrals").update({ status: "invite_sent" }).eq("id", row!.id);
  expect(error).toBeNull();
  const { data } = await db.from("patient_referrals").select("invite_sent_at").eq("id", row!.id).single();
  expect(data!.invite_sent_at).not.toBeNull();
  expect(Date.parse(data!.invite_sent_at!)).toBeGreaterThanOrEqual(before - 60_000);
});

test("REF-007: a link unused for days is said to the partner and queued for the clinic", async ({ browser }) => {
  // Two dashboards, the admin's the heaviest page in the app to compile.
  test.setTimeout(180_000);
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const name = `${MARKER} unused link`;
  const { data: row } = await db
    .from("patient_referrals")
    .insert({
      hospital_id: hospitalId,
      patient_name: name,
      patient_phone: "+91 98111 22337",
      medical_issue: "Ankle sprain",
      visit_mode: "online",
      status: "pending_review",
    })
    .select("id")
    .single();
  // As the clinic's own send leaves it: a therapist and a time on it, and a
  // token for the link (claim_therapist_referral_slot sets all three).
  await db
    .from("patient_referrals")
    .update({
      status: "invite_sent",
      assigned_therapist_id: therapistId,
      assigned_slot_time: new Date(Date.now() + 9 * 24 * 3_600_000).toISOString(),
      invite_token: crypto.randomUUID(),
    })
    .eq("id", row!.id);
  await db
    .from("patient_referrals")
    .update({ invite_sent_at: new Date(Date.now() - 5 * 24 * 3_600_000).toISOString() })
    .eq("id", row!.id);

  const partner = await browser.newContext();
  try {
    await partner.addCookies(await browserCookiesFor(QA_EMAILS.hospital));
    const page = await partner.newPage();
    await page.goto(`${BASE}/hospital/dashboard/referrals`);
    await waitForSplashToClear(page);
    const note = page.locator("tr, li").filter({ hasText: name }).first().getByTestId("referral-link-age");
    await expect(note).toContainText("Accepted 5 days ago", { timeout: 60_000 });
    await expect(note).toContainText("the clinic will follow up");
  } finally {
    await partner.close();
  }

  const clinic = await browser.newContext();
  try {
    await clinic.addCookies(await browserCookiesFor(QA_EMAILS.admin));
    const page = await clinic.newPage();
    await page.goto(`${BASE}/admin/dashboard?section=people&tab=partners&view=link_unused`);
    await waitForSplashToClear(page);
    const card = page.locator("li").filter({ hasText: name }).filter({ visible: true }).first();
    // Its row says so before it is opened; the days and the link are inside.
    const row = card.getByTestId("referral-row").locator("> summary");
    await expect(row).toContainText("Link not used", { timeout: 60_000 });
    await row.click();
    await expect(card.getByTestId("admin-referral-link-age")).toContainText("Link made 5 days ago and not used", {
      timeout: 60_000,
    });
    // The clinic sends it itself, so the row carries the way to.
    await expect(card.getByRole("button", { name: "Send by WhatsApp" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Copy link" })).toBeVisible();
  } finally {
    await clinic.close();
  }
});

// The 30-second referral and the desk QR (owner-approved UX change, Dec 2026):
// a chip writes the issue so the partner types only the name and number, and
// the QR's short link lands a patient on sign-up with the partner's code
// already in, and already checked.
test("REF-QR: condition chips fill the issue, and the desk QR prefills sign-up", async ({ browser }) => {
  const hospitalId = await profileIdFor(db, QA_EMAILS.hospital);
  const { data: hospital } = await db.from("profiles").select("referral_code").eq("id", hospitalId).single();
  const code = String(hospital?.referral_code ?? "");
  expect(code, "the QA hospital has a referral code").toBeTruthy();

  const partner = await browser.newContext();
  try {
    await partner.addCookies(await browserCookiesFor(QA_EMAILS.hospital));
    const page = await partner.newPage();
    await page.goto(`${BASE}/hospital/dashboard/refer`);
    await waitForSplashToClear(page);
    await page.getByRole("button", { name: "+ Knee pain" }).click();
    await page.getByRole("button", { name: "+ After surgery" }).click();
    await expect(page.locator('[name="medical_issue"]')).toHaveValue("Knee pain, after surgery");
    const qr = page.getByTestId("self-referral-qr");
    await expect(qr).toContainText(`/r/${code}`);
    await expect(qr.locator("svg, canvas, img").first()).toBeVisible();
  } finally {
    await partner.close();
  }

  const visitor = await browser.newContext();
  try {
    const page = await visitor.newPage();
    await page.goto(`${BASE}/r/${encodeURIComponent(code)}`);
    await expect(page).toHaveURL(new RegExp(`/patient/login\\?tab=register&hospital=${code}`));
    await waitForSplashToClear(page);
    await expect(page.locator('[name="referralCode"]')).toHaveValue(code);
  } finally {
    await visitor.close();
  }
});

test("REF-008: on a phone, a referral says it was sent, where the person is looking", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await context.addCookies(await browserCookiesFor(QA_EMAILS.hospital));
    const page = await context.newPage();
    await page.goto(`${BASE}/hospital/dashboard/refer`);
    await waitForSplashToClear(page);
    const issue = page.getByLabel("Medical issue");
    // The words are the box's label: they used to press "Back pain".
    await page.getByText("Medical issue", { exact: true }).click();
    await expect(issue).toBeFocused();
    await expect(issue).toHaveValue("");

    await page.locator('[name="patient_name"]').fill(`${MARKER} phone`);
    await page.locator('[name="patient_age"]').fill("61");
    const phone = page.locator("input[type=tel]").first();
    await phone.fill("98111");
    // The unfinished number's own message must not move the chip away mid-tap.
    await page.getByRole("button", { name: "+ Knee pain" }).click();
    await expect(issue).toHaveValue("Knee pain");
    await page.locator('[name="patient_consent"]').check();
    await page.getByRole("button", { name: "Send referral" }).click();
    // Beside the button just tapped, not at the top of a long form.
    await expect(page.getByRole("alert").filter({ hasText: "It doesn't look complete" })).toBeInViewport();

    await phone.fill("9811122335");
    await page.getByRole("button", { name: "Send referral" }).click();
    const sent = page.getByText("Referral sent", { exact: true });
    await expect(sent).toBeInViewport({ timeout: 20_000 });
    // Still there once the page's own refresh has landed.
    await page.waitForTimeout(1500);
    await expect(sent).toBeInViewport();
    const box = (await sent.boundingBox())!;
    expect(box.y, "clear of the sticky header").toBeGreaterThan(97);

    await page.goto(`${BASE}/hospital/dashboard/referrals`);
    await waitForSplashToClear(page);
    const row = page.getByTestId("partner-referral").filter({ hasText: `${MARKER} phone` });
    const withdraw = row.getByRole("button", { name: "Withdraw" });
    expect((await withdraw.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await withdraw.click();
    await page.getByRole("button", { name: "Withdraw" }).last().click();
    await expect(row.getByText("Withdrawn", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(row.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("REF-009: the QR prints as one poster, without the referral form", async ({ browser }) => {
  const context = await browser.newContext();
  try {
    await context.addCookies(await browserCookiesFor(QA_EMAILS.hospital));
    const page = await context.newPage();
    // The real dialog would block the test; the poster goes on `afterprint`.
    await page.addInitScript(() => {
      window.print = () => {};
    });
    await page.goto(`${BASE}/hospital/dashboard/refer`);
    await waitForSplashToClear(page);
    await page.getByRole("button", { name: "Print the poster" }).click();
    const poster = page.getByTestId("qr-poster");
    await expect(poster).toBeAttached();
    await expect(poster).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(poster).toBeVisible();
    await expect(page.getByRole("button", { name: "Send referral" })).toBeHidden();
    const pdf = (await page.pdf({ format: "A4" })).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page\b/g)?.length, "pages").toBe(1);
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(poster).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("REF-010: a new partner's Home is one thing to do, and their profile is a list of rows", async ({ browser }) => {
  const partner = await createFixtureAccount("new partner", {
    role: "hospital",
    organization_name: `${MARKER} Clinic`,
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await context.addCookies(await browserCookiesFor(partner.email));
    const page = await context.newPage();
    await page.goto(`${BASE}/hospital/dashboard`);
    await waitForSplashToClear(page);
    const home = page.getByTestId("partner-home").filter({ visible: true });
    await expect(home.getByRole("heading", { name: "Refer your first patient" })).toBeVisible({ timeout: 30_000 });
    await expect(home.getByRole("link", { name: "Refer a patient" })).toBeVisible();
    await expect(page.getByText("Quick actions")).toHaveCount(0);
    await expect(page.getByText("Referrals sent", { exact: true })).toHaveCount(0);

    await page.goto(`${BASE}/hospital/dashboard/profile`);
    await waitForSplashToClear(page);
    const row = page.locator("#organisation-details").filter({ visible: true });
    await expect(row).not.toHaveAttribute("open", /.*/);
    await row.locator("summary").click();
    await expect(row).toContainText(`${MARKER} Clinic`);
    await expect(page.locator("main")).not.toContainText("admin");
    const tiny = await page.locator("main").evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>("p,span,button,label,h1,h2,a")].filter(
        (e) => !e.closest("nav") && e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13
      ).map((e) => e.textContent!.trim().slice(0, 30))
    );
    expect(tiny).toEqual([]);
  } finally {
    await context.close();
    await deleteFixtureAccount(partner.id);
  }
});

test("REF-011: on a phone the status filter is one line, and never leaves without a way back", async ({ browser }) => {
  const partner = await createFixtureAccount("filter partner", { role: "hospital", organization_name: `${MARKER} Filters` });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const row = (name: string, status: string, n: number) => ({
      hospital_id: partner.id,
      patient_name: `${MARKER} ${name}`,
      patient_phone: `+91 98111 2240${n}`,
      medical_issue: "Back pain",
      status,
    });
    const { error } = await db
      .from("patient_referrals")
      .insert([row("Asha", "pending_review", 1), row("Bala", "declined", 2), row("Charu", "converted", 3)]);
    expect(error).toBeNull();
    await context.addCookies(await browserCookiesFor(partner.email));
    const page = await context.newPage();
    await page.goto(`${BASE}/hospital/dashboard/referrals`);
    await waitForSplashToClear(page);
    const filter = page.getByRole("combobox", { name: "Filter referrals" });
    await expect(filter.locator("option")).toHaveText(["All (3)", "Waiting on the clinic (1)", "Registered (1)", "Declined (1)"]);
    await expect(page.getByRole("group", { name: "Filter referrals" })).toBeHidden();
    const rows = page.getByTestId("partner-referral");
    await filter.selectOption({ label: "Declined (1)" });
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Bala");

    // A search with no declined patient in it: the filter still applies, so it
    // must still be there to undo.
    await page.getByRole("searchbox").fill("Asha");
    await expect(rows).toHaveCount(0);
    await filter.selectOption("all");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Asha");

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("searchbox").fill("");
    await expect(page.getByRole("group", { name: "Filter referrals" }).getByRole("button")).toHaveCount(4);
    await expect(filter).toBeHidden();
  } finally {
    await context.close();
    await db.from("patient_referrals").delete().eq("hospital_id", partner.id);
    await deleteFixtureAccount(partner.id);
  }
});
