// Edge cases across money (Flow F) and hospital referrals (Flow G): payouts,
// pay later, revenue shares and the referral pipeline. Pinned at the route,
// where a caller who skips the screens would meet it:
//
//   MR-001  money and referral routes answer a malformed id or a wrong-type field with 400, never 500
//   MR-002  a revenue share is a number from 0 to 100: `true` is not 1%, and an unknown therapist is a 404
//   MR-003  an invite link with a malformed token is refused plainly, not "try again"
//
// Uses the QA admin, therapist and hospital read-only (MR-002 puts the QA
// therapist's share back exactly as it found it) and touches no money rows.
import { test, expect } from "@playwright/test";
import { BASE, QA_EMAILS, adminClient, cookieHeaderFor, profileIdFor } from "./helpers";

const db = adminClient();
const SOME_ID = "6f1c2c1e-9a4b-4c4e-8d7e-2b1f0a9c3d11";
const WRONG: unknown[] = [42, { a: 1 }, ["x"], true, "not-a-uuid"];

async function post(cookie: string | null, path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, text: await res.text() };
}

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test("MR-001: money and referral routes answer a malformed id or a wrong-type field with 400, never 500", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistCookie = await cookieHeaderFor(QA_EMAILS.therapistA);
  const hospitalCookie = await cookieHeaderFor(QA_EMAILS.hospital);
  const cases: [string, string, string, Record<string, unknown>][] = [
    [adminCookie, "/api/admin/complete-payout-request", "requestId", {}],
    [adminCookie, "/api/admin/start-review-payout-request", "requestId", {}],
    [adminCookie, "/api/admin/confirm-pay-later-payment", "paymentId", {}],
    [adminCookie, "/api/admin/reject-pay-later-payment", "paymentId", { reason: "Not received in the bank." }],
    [adminCookie, "/api/admin/write-off-pay-later-session", "appointmentId", { writtenOff: true, reason: "Written off in testing." }],
    [adminCookie, "/api/admin/set-referral-capacity-note", "referralId", { note: "x" }],
    [adminCookie, "/api/admin/update-therapist-revenue-share", "therapistId", { revenueSharePercent: 40 }],
    [adminCookie, "/api/admin/update-hospital-revenue-share", "hospitalId", { revenueSharePercent: 10 }],
    [therapistCookie, "/api/therapist/acknowledge-payout-request", "requestId", {}],
    [hospitalCookie, "/api/hospital/withdraw-referral", "referralId", {}],
  ];
  for (const [cookie, path, key, rest] of cases) {
    for (const wrong of WRONG) {
      const res = await post(cookie, path, { ...rest, [key]: wrong });
      expect(res.status, `${path} with ${key}=${JSON.stringify(wrong)}: ${res.text}`).toBe(400);
    }
  }
});

test("MR-002: a revenue share is a number from 0 to 100: `true` is not 1%, and an unknown therapist is a 404", async () => {
  const adminCookie = await cookieHeaderFor(QA_EMAILS.admin);
  const therapistId = await profileIdFor(db, QA_EMAILS.therapistA);
  const share = async () =>
    (await db.from("profiles").select("revenue_share_percent").eq("id", therapistId).single()).data?.revenue_share_percent;
  const before = await share();
  try {
    for (const bad of [true, false, [], ["60"], "", "60abc", 101, -1]) {
      const res = await post(adminCookie, "/api/admin/update-therapist-revenue-share", { therapistId, revenueSharePercent: bad });
      expect(res.status, `revenueSharePercent=${JSON.stringify(bad)}: ${res.text}`).toBe(400);
    }
    expect(await share(), "the share is untouched").toBe(before);

    const unknown = await post(adminCookie, "/api/admin/update-therapist-revenue-share", { therapistId: SOME_ID, revenueSharePercent: 40 });
    expect(unknown.status, unknown.text).toBe(404);
    const note = await post(adminCookie, "/api/admin/set-referral-capacity-note", { referralId: SOME_ID, note: "Full this week" });
    expect(note.status, note.text).toBe(404);
  } finally {
    await db.from("profiles").update({ revenue_share_percent: before }).eq("id", therapistId);
  }
});

test("MR-003: an invite link with a malformed token is refused plainly, not 'try again'", async () => {
  const res = await post(null, "/api/patient/register-via-referral", {
    token: "not-a-token",
    fullName: "E2E Invite",
    email: `e2e.mr.${Date.now()}@example.test`,
    password: "Long-enough-1!",
    acceptedTerms: true,
  });
  // 429 is the IP limiter answering first on a busy runner; it is not a pass.
  expect(res.status, res.text).toBe(400);
  expect(res.text).toMatch(/invalid or has already been used/i);
});
