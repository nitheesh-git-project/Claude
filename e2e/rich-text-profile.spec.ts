// Formatted public copy: the admin's display content and the therapist's own
// bio, both written in the Docs-style editor and shown on /team.
//
// Both used to be printed into a plain <p>, so every Enter collapsed into one
// long line on the live page. Rules: src/lib/richText.ts.
import { test, expect, type Page } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, browserCookiesFor, cookieHeaderFor, profileIdFor, waitForSplashToClear } from "./helpers";

async function clearAndFocus(page: Page, testId: string) {
  const editor = page.getByTestId(testId);
  await expect(editor).toBeVisible({ timeout: 30_000 });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  return editor;
}

test.describe("Formatted therapist profile copy", () => {
  test("RT-001: admin display content keeps its formatting in the saved view and on /team", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const therapistId = await profileIdFor(admin, QA_EMAILS.therapistA);
    const { data: before } = await admin
      .from("profiles")
      .select("full_name, public_display_note, visible_on_team")
      .eq("id", therapistId)
      .single();
    await admin.from("profiles").update({ visible_on_team: true }).eq("id", therapistId);

    const context = await browser.newContext();
    await context.addCookies(await browserCookiesFor(QA_EMAILS.admin));
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}/admin/dashboard/therapists/${therapistId}`);
      const field = page.getByTestId("display-content");
      await page.getByText("Extra words on the team page").filter({ visible: true }).click({ timeout: 60_000 });
      await expect(field).toBeVisible({ timeout: 60_000 });
      await field.getByRole("button", { name: /^(Edit|Add)$/ }).click();

      await clearAndFocus(page, "display-content-editor");
      const toolbar = page.getByRole("toolbar", { name: /Public display content formatting/ });
      await toolbar.getByRole("button", { name: "Bold" }).click();
      await page.keyboard.type("Back pain specialist");
      await toolbar.getByRole("button", { name: "Bold" }).click();
      await page.keyboard.type(" with ten years in clinic.");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Second paragraph.");
      await page.keyboard.press("Enter");
      await toolbar.getByRole("button", { name: "Bulleted list" }).click();
      await page.keyboard.type("Posture");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Sports injuries");

      // Cancel with unsaved changes asks first, and "Keep editing" keeps it.
      await field.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Keep editing" }).click();
      await expect(page.getByTestId("display-content-editor")).toBeVisible();

      await field.getByRole("button", { name: "Save" }).click();

      const saved = page.getByTestId("display-content-saved");
      await expect(saved).toBeVisible({ timeout: 30_000 });
      await expect(saved.locator("strong")).toHaveText("Back pain specialist");
      await expect(saved.locator(":scope > p")).toHaveCount(2);
      await expect(saved.locator("li")).toHaveText(["Posture", "Sports injuries"]);
      await expect(field.getByRole("button", { name: "Edit" })).toBeVisible();

      const { data: row } = await admin
        .from("profiles")
        .select("public_display_note")
        .eq("id", therapistId)
        .single();
      expect(JSON.parse(row!.public_display_note!).type).toBe("doc");

      // The public popup renders the same structure.
      const visitor = await browser.newContext();
      const pub = await visitor.newPage();
      await pub.goto(`${BASE}/team`);
      await waitForSplashToClear(pub);
      // Click until the popup opens: a click before the card has hydrated is
      // dropped (CI admin-6of6 on PR #133), and opening it twice is harmless.
      const note = pub.getByTestId("team-display-note").filter({ visible: true });
      await expect(async () => {
        await pub.getByRole("button", { name: new RegExp(before!.full_name!) }).first().click();
        await expect(note).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await expect(note.locator("strong")).toHaveText("Back pain specialist");
      await expect(note.locator(":scope > p")).toHaveCount(2);
      await expect(note.locator("li")).toHaveCount(2);
      await visitor.close();
    } finally {
      await context.close();
      await admin
        .from("profiles")
        .update({
          public_display_note: before?.public_display_note ?? null,
          visible_on_team: before?.visible_on_team ?? true,
        })
        .eq("id", therapistId);
    }
  });

  test("RT-002: a therapist's bio keeps its paragraphs, waits for approval, then goes live", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const admin = adminClient();
    const therapistId = await profileIdFor(admin, QA_EMAILS.therapistA);
    const { data: before } = await admin.from("profiles").select("bio").eq("id", therapistId).single();
    const startedAt = new Date().toISOString();

    const context = await browser.newContext();
    await context.addCookies(await browserCookiesFor(QA_EMAILS.therapistA));
    const page = await context.newPage();
    try {
      await page.goto(`${BASE}/therapist/dashboard/profile`);
      // The bio is in the first of the profile's closed rows.
      const row = page.getByRole("main").locator("details#public-details");
      await row.locator("summary").click({ timeout: 60_000 });
      // The copy says who writes it and that the clinic approves it.
      await expect(page.getByText(/Once the clinic approves it, it appears on your profile on the public Our Team page/)).toBeVisible({
        timeout: 60_000,
      });
      const field = page.getByTestId("therapist-bio");
      await field.getByRole("button", { name: /^(Edit|Add)$/ }).click();
      await clearAndFocus(page, "therapist-bio-editor");
      await page.keyboard.type("Works with desk-based patients.");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Video and home visits.");
      await field.getByRole("button", { name: "Save" }).click();

      // Saved as a request: the therapist sees their text, marked as waiting,
      // and the live bio (what /team shows) has not moved.
      const saved = page.getByTestId("therapist-bio-saved");
      await expect(saved.locator("p")).toHaveText(["Works with desk-based patients.", "Video and home visits."], {
        timeout: 30_000,
      });
      await page.reload();
      // Scoped to <main>: while the page streams in after a reload, Next can
      // hold a hidden copy of the same content (<div id="S:0">) before
      // swapping it in, so a page-wide test id briefly matches twice.
      const main = page.getByRole("main");
      // The closed row already says it is waiting.
      await expect(row.locator("summary")).toContainText("The clinic is checking your bio", { timeout: 60_000 });
      await row.locator("summary").click();
      await expect(main.getByTestId("therapist-bio-pending")).toBeVisible({ timeout: 60_000 });
      await expect(main.getByTestId("therapist-bio-saved").locator("p")).toHaveCount(2);
      const { data: still } = await admin.from("profiles").select("bio").eq("id", therapistId).single();
      expect(still?.bio ?? null).toBe(before?.bio ?? null);

      const { data: request } = await admin
        .from("profile_change_requests")
        .select("id, changes")
        .eq("user_id", therapistId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .single();
      expect(Object.keys(request!.changes as object)).toEqual(["bio"]);

      // The admin approves it; now it is the live bio.
      const res = await fetch(`${BASE}/api/admin/approve-profile-change`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: await cookieHeaderFor(QA_EMAILS.admin) },
        body: JSON.stringify({ requestId: request!.id }),
      });
      expect(res.status).toBe(200);
      const { data: after } = await admin.from("profiles").select("bio").eq("id", therapistId).single();
      expect(after?.bio).toContain("Works with desk-based patients.");
      await page.reload();
      await expect(main.getByTestId("therapist-bio-pending")).toHaveCount(0, { timeout: 60_000 });
    } finally {
      await context.close();
      await admin.from("profile_change_requests").delete().eq("user_id", therapistId).gte("created_at", startedAt);
      await admin.from("profiles").update({ bio: before?.bio ?? null }).eq("id", therapistId);
    }
  });

  test("RT-003: the routes refuse a body that is not an editor document", async () => {
    const admin = adminClient();
    const therapistId = await profileIdFor(admin, QA_EMAILS.therapistA);
    const res = await fetch(`${BASE}/api/admin/update-therapist-display-content`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: await cookieHeaderFor(QA_EMAILS.admin) },
      body: JSON.stringify({ therapistId, content: "<script>alert(1)</script>" }),
    });
    expect(res.status).toBe(400);
    const anon = await fetch(`${BASE}/api/therapist/update-bio`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: { type: "doc", content: [] } }),
    });
    expect(anon.status).toBe(403);
  });
});
