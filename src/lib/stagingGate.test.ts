import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  gateCookieValid,
  gateDecision,
  gateEnabled,
  gateEnvFrom,
  gatePageHtml,
  isMachineRoute,
  issueGateCookie,
  passwordMatches,
  safeEqual,
  type GateEnv,
} from "./stagingGate";

const NOW = Date.UTC(2026, 10, 28, 12, 0, 0);
const DAY = 86_400_000;
const on: GateEnv = { password: "open-sesame", bypassToken: "bot-token" };

const decide = (over: Partial<Parameters<typeof gateDecision>[0]> & { env?: GateEnv }) =>
  gateDecision({ pathname: "/", cookie: null, bypassHeader: null, env: on, nowMs: NOW, ...over });

describe("the gate is off unless a password is configured", () => {
  it("reads the two settings", () => {
    expect(gateEnvFrom({ STAGING_GATE_PASSWORD: "x", STAGING_BYPASS_TOKEN: "y" })).toEqual({ password: "x", bypassToken: "y" });
  });
  it.each([undefined, null, "", "   "])("is off for %j, and then lets everything through", async (password) => {
    expect(gateEnabled({ password })).toBe(false);
    expect(await decide({ env: { password }, pathname: "/admin/dashboard" })).toBe("allow");
    expect(await decide({ env: { password }, pathname: "/api/patient/profile" })).toBe("allow");
  });
});

describe("who is let through without the password", () => {
  it("shows the password page for a page, and 401 for an API route", async () => {
    expect(await decide({ pathname: "/" })).toBe("challenge_page");
    expect(await decide({ pathname: "/patient/dashboard" })).toBe("challenge_page");
    expect(await decide({ pathname: "/api/appointments/create" })).toBe("deny_api");
  });
  it.each(["/api/razorpay/webhook", "/api/whatsapp/webhook", "/api/cron/maintenance", "/api/staging-gate"])(
    "lets the machine route %s through",
    async (pathname) => {
      expect(isMachineRoute(pathname)).toBe(true);
      expect(await decide({ pathname })).toBe("allow");
    }
  );
  it("does not let a look-alike through", async () => {
    for (const pathname of ["/api/razorpay/webhook/extra", "/api/razorpay/create-order", "/api/cronjob", "/api/whatsapp/webhooks"]) {
      expect(isMachineRoute(pathname), pathname).toBe(false);
      expect(await decide({ pathname }), pathname).toBe("deny_api");
    }
  });
  it("lets a script through with the bypass header, and only the right one", async () => {
    expect(await decide({ bypassHeader: "bot-token" })).toBe("allow");
    expect(await decide({ bypassHeader: "wrong" })).toBe("challenge_page");
    expect(await decide({ bypassHeader: "" })).toBe("challenge_page");
    // No token configured: a header can never match.
    expect(await decide({ env: { password: "open-sesame" }, bypassHeader: "bot-token" })).toBe("challenge_page");
    expect(await decide({ env: { password: "open-sesame", bypassToken: "" }, bypassHeader: "" })).toBe("challenge_page");
  });
});

describe("the access cookie", () => {
  it("is accepted for 14 days after the password was entered", async () => {
    const cookie = await issueGateCookie("open-sesame", NOW);
    expect(await gateCookieValid(cookie, "open-sesame", NOW + 13 * DAY)).toBe(true);
    expect(await decide({ cookie, nowMs: NOW + DAY })).toBe("allow");
    expect(await decide({ cookie, nowMs: NOW + 15 * DAY })).toBe("challenge_page");
  });
  it("stops working the moment the password is changed", async () => {
    const cookie = await issueGateCookie("open-sesame", NOW);
    expect(await decide({ cookie, env: { password: "a-new-password" } })).toBe("challenge_page");
  });
  it("rejects a tampered, forged or malformed cookie", async () => {
    const cookie = await issueGateCookie("open-sesame", NOW);
    const [exp, sig] = cookie.split(".");
    expect(await gateCookieValid(`${Number(exp) + 99 * DAY}.${sig}`, "open-sesame", NOW)).toBe(false);
    expect(await gateCookieValid(`${exp}.${"0".repeat(64)}`, "open-sesame", NOW)).toBe(false);
    for (const bad of ["", "nodot", ".abc", "abc.def", "NaN.zzz", null, undefined]) {
      expect(await gateCookieValid(bad as string, "open-sesame", NOW), String(bad)).toBe(false);
    }
  });
  it("lets a stray space around the password do no harm", async () => {
    const cookie = await issueGateCookie(" open-sesame ", NOW);
    expect(await gateCookieValid(cookie, "open-sesame", NOW)).toBe(true);
  });
});

describe("password and comparison", () => {
  it("accepts the right password and nothing else", () => {
    expect(passwordMatches("open-sesame", "open-sesame")).toBe(true);
    expect(passwordMatches("  open-sesame ", "open-sesame")).toBe(true);
    for (const bad of ["Open-sesame", "open-sesam", "", "   ", null, undefined, 42, ["open-sesame"]]) {
      expect(passwordMatches(bad, "open-sesame"), String(bad)).toBe(false);
    }
  });
  it("compares strings of any length without throwing", () => {
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "ab")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
    expect(safeEqual("é", "é")).toBe(true);
  });
});

describe("the password page", () => {
  it("is noindex, names the site, escapes it, and posts to the unlock route", () => {
    const html = gatePageHtml('<b>"Clinic"</b> & Co');
    expect(html).toContain('content="noindex, nofollow"');
    expect(html).toContain("/api/staging-gate");
    expect(html).not.toContain("<b>");
    expect(html).toContain("location.reload()");
  });
});

// The guard that keeps the exceptions from rotting: any route that proves its
// caller by a webhook signature or CRON_SECRET is called by a machine that
// cannot type a password, so it must be on the gate's list. A new webhook that
// is not would work everywhere except behind the staging password.
function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? routeFiles(full) : name === "route.ts" ? [full] : [];
  });
}

describe("every machine-called route is on the gate's list", () => {
  const apiRoot = join(process.cwd(), "src", "app", "api");
  const MACHINE_MARKERS = /x-razorpay-signature|CRON_SECRET|hub\.verify_token|WHATSAPP_APP_SECRET|WEBHOOK_SECRET/;
  const machineRoutes = routeFiles(apiRoot)
    .filter((file) => MACHINE_MARKERS.test(readFileSync(file, "utf8")))
    .map((file) => "/api/" + relative(apiRoot, file).split(sep).slice(0, -1).join("/"));

  it("finds the routes it is meant to guard", () => {
    expect(machineRoutes).toEqual(expect.arrayContaining(["/api/razorpay/webhook", "/api/whatsapp/webhook", "/api/cron/maintenance"]));
  });
  it.each(machineRoutes)("%s is allowed through", (route) => {
    expect(isMachineRoute(route), `${route} verifies a machine caller but is not in stagingGate.ts`).toBe(true);
  });
});
