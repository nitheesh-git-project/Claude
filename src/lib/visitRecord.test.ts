import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_STEPS_PER_REPORT, VISIT_GAP_MINUTES, VISIT_KEPT_DAYS, stepOfEvent, validateVisitReport, visitCity, visitDevice, visitDeviceKind, visitPage, visitSource, visitSourceText } from "@/lib/visitRecord";
import { legalDoc } from "@/lib/legal/legalDocs";
import { LEGAL_FACTS } from "@/lib/legal/legalFacts";

const ID = "3b241101-e2bb-4255-8caf-4136c566a962";
const NOW = 1_798_800_000_000;
const good = (over: Record<string, unknown> = {}) => ({ visitorId: ID, policyVersion: "2027-01-02", source: "google", steps: [{ k: "page", p: "/faq", ago: 1500 }], ...over });

describe("what a page is kept as", () => {
  it("is the address without its query string, which can carry an invite or a token", () => {
    expect(visitPage("/book?invite=abc#x")).toBe("/book");
    expect(visitPage("/Conditions/Back-Pain")).toBe("/conditions/back-pain");
  });
  it("is nothing when it is not a path of ours", () => {
    for (const bad of ["faq", "//evil.example", "/a b", "/<script>", 4, null, `/${"a".repeat(200)}`]) expect(visitPage(bad)).toBeNull();
  });
});

describe("a browser's report", () => {
  it("keeps the time on the server's clock, and never more than ten minutes back", () => {
    const r = validateVisitReport(good({ steps: [{ k: "page", p: "/faq", ago: 1500 }, { k: "page", p: "/", ago: 9e9 }, { k: "page", p: "/team", ago: -5 }] }), NOW);
    expect(r.ok && r.value.kind === "followed" && r.value.steps.map((s) => NOW - s.t)).toEqual([1500, 600_000, 0]);
  });
  it("keeps only words from the list: nothing typed or chosen can travel in a step", () => {
    const r = validateVisitReport(good({ steps: [{ k: "service", w: "home", name: "Parkinson's", email: "a@b.c" }, { k: "contact", w: "pigeon" }] }), NOW);
    expect(r.ok && r.value.kind === "followed" && r.value.steps).toEqual([{ t: NOW, k: "service", w: "home" }, { t: NOW, k: "contact" }]);
  });
  it("refuses a report with no visitor, no steps, too many, or an unknown step", () => {
    const many = Array.from({ length: MAX_STEPS_PER_REPORT + 1 }, () => ({ k: "page", p: "/" }));
    for (const bad of [null, {}, good({ visitorId: "me" }), good({ steps: [] }), good({ steps: many }), good({ steps: [{ k: "typed" }] }), good({ policyVersion: 3 })]) {
      expect(validateVisitReport(bad, NOW).ok).toBe(false);
    }
  });
  it("carries nothing at all for somebody who is only counted", () => {
    expect(validateVisitReport({ counted: true, visitorId: ID, steps: [1] }, NOW)).toEqual({ ok: true, value: { kind: "counted" } });
  });
});

describe("where a visit came from", () => {
  const own = "moverestorephysio.com";
  it.each([
    ["https://www.google.co.in/", "", "google"],
    ["https://mail.google.com/mail", "", "email"],
    ["https://gemini.google.com/app", "", "ai"],
    ["https://l.instagram.com/?u=x", "", "instagram"],
    ["", "?utm_source=ig", "instagram"],
    ["https://www.google.com/", "?gclid=1", "google-ads"],
    ["https://www.example.org/a/private/page?q=1", "", "example.org"],
    ["https://www.moverestorephysio.com/faq", "", "direct"],
    ["", "", "direct"],
    ["not a url", "", "direct"],
  ])("%s %s is %s", (ref, search, want) => expect(visitSource(ref, search, own)).toBe(want));
  it("is named in words", () => {
    expect(visitSourceText("whatsapp")).toBe("WhatsApp link");
    expect(visitSourceText("example.org")).toBe("example.org");
    expect(visitSourceText(null)).toBe("Not known");
  });
});

describe("the device and the city", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18 Mobile/15E Safari/604", "iPhone · Safari", "Phone"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537 Chrome/130 Mobile Safari/537", "Android phone · Chrome", "Phone"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537 Chrome/130 Safari/537 Edg/130", "Windows computer · Edge", "Computer"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605 Version/18 Safari/605", "Mac · Safari", "Computer"],
    ["Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605 Version/18 Safari/604", "iPad · Safari", "Tablet"],
  ])("%s", (ua, want, kind) => {
    expect(visitDevice(ua)).toBe(want);
    expect(visitDeviceKind(visitDevice(ua))).toBe(kind);
  });
  it("a robot is not a visitor", () => {
    for (const ua of ["Googlebot/2.1", "Mozilla/5.0 HeadlessChrome/130", "facebookexternalhit/1.1", "", null]) expect(visitDevice(ua)).toBeNull();
  });
  it("reads the platform's encoded city and drops anything that is not one", () => {
    expect(visitCity("S%C3%A3o%20Paulo")).toBe("São Paulo");
    for (const bad of [null, "", "%E0%A4%A", "<b>x</b>", "12345"]) expect(visitCity(bad)).toBeNull();
  });
});

describe("what an event means", () => {
  it("is a step of a booking, or nothing", () => {
    expect(stepOfEvent("slot_picked", { visit_mode: "home", time_of_day: "morning" })).toEqual({ k: "slot", w: "home" });
    expect(stepOfEvent("section_view", { section: "x" })).toBeNull();
  });
});

describe("the same promises everywhere", () => {
  const schema = readFileSync(join(process.cwd(), "supabase/schema.sql"), "utf8");
  const ctx = { siteName: "S", contactEmail: "a@example.com", leadTimeHours: 12, refundHours: 24, facts: LEGAL_FACTS };
  it("the database ends a visit and removes it when this module and the policy say", () => {
    expect(schema).toContain(`v_first - interval '${VISIT_GAP_MINUTES} minutes'`);
    expect(schema).toContain(`delete from site_visits where started_at < now() - interval '${VISIT_KEPT_DAYS} days'`);
    expect(JSON.stringify(legalDoc("cookies", ctx))).toContain(`We keep it for ${VISIT_KEPT_DAYS} days`);
    expect(JSON.stringify(legalDoc("privacy", ctx))).toContain(`deleted after ${VISIT_KEPT_DAYS} days`);
  });
});
