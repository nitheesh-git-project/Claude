// SEC: the headers and files that tell browsers and researchers how this
// site protects itself.
//
//   SEC-001  every page sends the security headers, with the CSP report-only
//            and pointed at /api/csp-report
//   SEC-002  /api/csp-report takes both report shapes, and refuses a
//            malformed or oversized body
//   SEC-003  /.well-known/security.txt names a contact and a future expiry
//   SEC-004  the image optimizer fetches only from this site's own Supabase
//            projects
//   SEC-005  /api/monitoring never forwards a report for someone else's Sentry
//            project: 403 with monitoring on, 404 with it off, never a 500
//   SEC-006  /api/health answers an uptime monitor with up or down and
//            nothing else, never cached
//
// Read-only: the report endpoint stores nothing.
import { test, expect } from "@playwright/test";
import { BASE } from "./helpers";

test("SEC-001: every page sends the security headers, with the CSP report-only", async () => {
  for (const path of ["/", "/book", "/patient/login"]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    const h = res.headers;
    expect(h.get("x-frame-options"), path).toBe("DENY");
    expect(h.get("x-content-type-options"), path).toBe("nosniff");
    expect(h.get("strict-transport-security"), path).toContain("max-age=");
    const csp = h.get("content-security-policy-report-only") ?? "";
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).toContain("report-uri /api/csp-report");
    expect(h.get("reporting-endpoints"), path).toBe('csp="/api/csp-report"');
  }
});

test("SEC-002: the report endpoint takes both shapes and refuses junk", async () => {
  const post = (body: string, type = "application/csp-report") =>
    fetch(`${BASE}/api/csp-report`, { method: "POST", headers: { "Content-Type": type }, body });
  expect(
    (await post(JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://e2e.invalid/x" } }))).status
  ).toBe(204);
  expect(
    (
      await post(
        JSON.stringify([{ type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://e2e.invalid/y" } }]),
        "application/reports+json"
      )
    ).status
  ).toBe(204);
  expect((await post("not json")).status).toBe(400);
  expect((await post("a".repeat(20_000))).status).toBe(413);
});

test("SEC-003: security.txt names a contact and an expiry under a year away", async () => {
  const res = await fetch(`${BASE}/.well-known/security.txt`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/plain");
  const body = await res.text();
  expect(body).toMatch(/^Contact: \S+\/contact$/m);
  const expires = Date.parse(body.match(/^Expires: (\S+)$/m)?.[1] ?? "");
  expect(expires).toBeGreaterThan(Date.now());
  expect(expires - Date.now()).toBeLessThan(365 * 24 * 60 * 60 * 1000);
});

test("SEC-004: the image optimizer will not fetch from another Supabase project", async () => {
  const foreign = encodeURIComponent("https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/x/y.png");
  const res = await fetch(`${BASE}/_next/image?url=${foreign}&w=64&q=75`);
  expect(res.status).toBe(400);
});

test("SEC-005: the monitoring tunnel refuses another Sentry project, and never 500s", async () => {
  const envelope = `${JSON.stringify({ dsn: "https://abc@o9.ingest.sentry.io/9" })}\n${JSON.stringify({ type: "event" })}\n{}\n`;
  const res = await fetch(`${BASE}/api/monitoring`, {
    method: "POST",
    headers: { "content-type": "application/x-sentry-envelope" },
    body: envelope,
  });
  // 403 when NEXT_PUBLIC_SENTRY_DSN is set (a foreign DSN), 404 when it is not.
  expect([403, 404]).toContain(res.status);
});

test("SEC-006: the health check says up, and nothing more", async () => {
  const res = await fetch(`${BASE}/api/health`);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(await res.json()).toEqual({ status: "ok" });
});
