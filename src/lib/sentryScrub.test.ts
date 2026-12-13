import { describe, expect, it } from "vitest";
import { maskText, scrubBreadcrumb, scrubEvent } from "./sentryScrub";

describe("maskText", () => {
  it("masks emails and phone-like numbers but keeps the shape of the message", () => {
    expect(maskText("No profile for priya@example.com (+91 98765 43210)")).toBe("No profile for [email] ([number])");
    expect(maskText("Row 42 failed")).toBe("Row 42 failed");
  });
});

describe("scrubEvent", () => {
  const event = {
    user: { id: "u1", email: "priya@example.com", ip_address: "1.2.3.4" },
    extra: { body: { notes: "knee pain" } },
    request: {
      url: "https://moverestorephysio.com/reset-password?token_hash=SECRET#x",
      method: "GET",
      headers: { cookie: "sb-access-token=SECRET" },
      cookies: { a: "SECRET" },
      data: { password: "SECRET" },
      query_string: "token_hash=SECRET",
    },
    message: "Failed for priya@example.com",
    exception: { values: [{ type: "Error", value: "Duplicate phone 9876543210" }] },
    breadcrumbs: [
      { category: "console", message: "patient notes: knee pain" },
      { category: "ui.input", message: "input[name=phone]" },
      { category: "fetch", data: { url: "https://x.supabase.co/rest/v1/profiles?email=eq.priya@example.com", method: "GET", status_code: 200, request_body_size: 12 } },
      { category: "navigation", data: { from: "/patient/login?next=%2Fpatient", to: "/patient/dashboard?tab=x" } },
    ],
  };

  it("never sends the user, the body, cookies, headers or a query string", () => {
    const json = JSON.stringify(scrubEvent(event));
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("priya@example.com");
    expect(json).not.toContain("knee pain");
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("1.2.3.4");
  });

  it("keeps what is needed to find the bug", () => {
    const out = scrubEvent(event);
    expect(out.request).toEqual({ url: "https://moverestorephysio.com/reset-password", method: "GET" });
    expect(out.exception.values[0]).toEqual({ type: "Error", value: "Duplicate phone [number]" });
    expect(out.breadcrumbs.map((b) => b.category)).toEqual(["fetch", "navigation"]);
    expect(out.breadcrumbs[0].data).toEqual({ url: "https://x.supabase.co/rest/v1/profiles", method: "GET", status_code: 200 });
    expect(out.breadcrumbs[1].data).toEqual({ from: "/patient/login", to: "/patient/dashboard" });
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console lines and form input outright", () => {
    expect(scrubBreadcrumb({ category: "console", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.input" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.click", message: "button.book" })).toEqual({ category: "ui.click", message: "button.book" });
  });
});
