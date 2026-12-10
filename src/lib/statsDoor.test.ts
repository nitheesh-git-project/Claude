import { describe, expect, it } from "vitest";
import {
  DEFAULT_STATS_DOOR_COPY,
  DEFAULT_STATS_DOOR_IDENTITY,
  formatStatsDoorWait,
  normalizeStatsDoorIdentity,
  parseStatsDoorRow,
  parseStatsDoorSettings,
  statsDoorIdentityProblem,
  statsDoorPause,
} from "@/lib/statsDoor";
import {
  newStatsDoorCookieKey,
  newStatsDoorIdentityHash,
  readStatsNamesPass,
  signStatsDoorPass,
  signStatsNamesPass,
  statsDoorCallerHash,
  statsDoorIdentityMatches,
  statsDoorPassValid,
} from "@/lib/statsDoorSecret";

const KEY = "a".repeat(64);

describe("parseStatsDoorRow", () => {
  it("is null without a usable signing key, so the door says it couldn't check", () => {
    expect(parseStatsDoorRow(null)).toBeNull();
    expect(parseStatsDoorRow({ cookie_key: "short" })).toBeNull();
  });

  it("defaults every field a fresh row leaves empty", () => {
    const controls = parseStatsDoorRow({ cookie_key: KEY })!;
    expect(controls.copy).toEqual(DEFAULT_STATS_DOOR_COPY);
    expect(controls.maxTries).toBe(5);
    expect(controls.pauseMinutes).toBe(10);
    expect(controls.requireAdmin).toBe(false);
    expect(controls.identitySet).toBe(false);
  });

  it("keeps an empty helper line, which means none", () => {
    expect(parseStatsDoorRow({ cookie_key: KEY, helper: "" })!.copy.helper).toBe("");
  });

  it("treats half a stored identity as no identity of the admin's own", () => {
    const controls = parseStatsDoorRow({ cookie_key: KEY, identity_hash: "ab", identity_salt: null })!;
    expect(controls.identitySet).toBe(false);
    expect(controls.identityHash).toBeNull();
  });

  it("falls back on tries and pause outside their bounds", () => {
    const controls = parseStatsDoorRow({ cookie_key: KEY, max_tries: 0, pause_minutes: 99999 })!;
    expect(controls.maxTries).toBe(5);
    expect(controls.pauseMinutes).toBe(10);
  });
});

describe("the identity", () => {
  it("accepts the default until an identity of the admin's own is set", () => {
    const fresh = { identityHash: null, identitySalt: null };
    expect(statsDoorIdentityMatches(DEFAULT_STATS_DOOR_IDENTITY, fresh)).toBe(true);
    expect(statsDoorIdentityMatches("654321", fresh)).toBe(false);
  });

  it("matches a set identity by its hash, and the default no longer opens it", () => {
    const { hash, salt } = newStatsDoorIdentityHash("open-sesame-42");
    const controls = { identityHash: hash, identitySalt: salt };
    expect(hash).not.toContain("open-sesame");
    expect(statsDoorIdentityMatches("open-sesame-42", controls)).toBe(true);
    expect(statsDoorIdentityMatches("open-sesame-43", controls)).toBe(false);
    expect(statsDoorIdentityMatches(DEFAULT_STATS_DOOR_IDENTITY, controls)).toBe(false);
  });

  it("salts every hash, so one identity stored twice reads differently", () => {
    expect(newStatsDoorIdentityHash("same-identity").hash).not.toBe(newStatsDoorIdentityHash("same-identity").hash);
  });

  it("trims what was typed, and refuses nothing or too much", () => {
    expect(normalizeStatsDoorIdentity("  123456 ")).toBe("123456");
    expect(normalizeStatsDoorIdentity("   ")).toBeNull();
    expect(normalizeStatsDoorIdentity(42)).toBeNull();
    expect(normalizeStatsDoorIdentity("x".repeat(129))).toBeNull();
  });

  it("refuses a short new identity, and the placeholder itself", () => {
    expect(statsDoorIdentityProblem("12345")).toMatch(/at least 6/);
    expect(statsDoorIdentityProblem(DEFAULT_STATS_DOOR_IDENTITY)).toMatch(/placeholder/);
    expect(statsDoorIdentityProblem("a-good-one")).toBeNull();
  });
});

describe("the door pass", () => {
  const now = Date.UTC(2026, 11, 10, 9, 0, 0);

  it("is valid until it expires", () => {
    const pass = signStatsDoorPass(now + 60_000, KEY);
    expect(statsDoorPassValid(pass, KEY, now)).toBe(true);
    expect(statsDoorPassValid(pass, KEY, now + 61_000)).toBe(false);
  });

  it("stops working when the key changes with the identity", () => {
    const pass = signStatsDoorPass(now + 60_000, KEY);
    expect(statsDoorPassValid(pass, newStatsDoorCookieKey(), now)).toBe(false);
  });

  it("refuses a pass whose expiry was edited", () => {
    const pass = signStatsDoorPass(now + 60_000, KEY);
    const [, mac] = pass.split(".");
    expect(statsDoorPassValid(`${Math.floor((now + 9e9) / 1000)}.${mac}`, KEY, now)).toBe(false);
  });

  it("refuses nothing and nonsense", () => {
    expect(statsDoorPassValid(undefined, KEY, now)).toBe(false);
    expect(statsDoorPassValid("", KEY, now)).toBe(false);
    expect(statsDoorPassValid("123.abc", KEY, now)).toBe(false);
  });
});

describe("the names-shown pass", () => {
  const now = Date.UTC(2026, 11, 10, 9, 0, 0);
  const ADMIN = "11111111-2222-4333-8444-555555555555";
  const OTHER = "99999999-2222-4333-8444-555555555555";

  it("names the admin it was given to, until it lapses", () => {
    const pass = signStatsNamesPass(ADMIN, now + 15 * 60_000, KEY);
    expect(readStatsNamesPass(pass, KEY, now)).toEqual({ adminId: ADMIN, expiresAtMs: Math.floor((now + 15 * 60_000) / 1000) * 1000 });
    expect(readStatsNamesPass(pass, KEY, now + 16 * 60_000)).toBeNull();
  });

  it("cannot be moved to another admin, re-dated, or kept past a new door identity", () => {
    const pass = signStatsNamesPass(ADMIN, now + 60_000, KEY);
    const [, exp, mac] = pass.split(".");
    expect(readStatsNamesPass(`${OTHER}.${exp}.${mac}`, KEY, now)).toBeNull();
    expect(readStatsNamesPass(`${ADMIN}.${Number(exp) + 9999}.${mac}`, KEY, now)).toBeNull();
    expect(readStatsNamesPass(pass, newStatsDoorCookieKey(), now)).toBeNull();
  });

  it("is not a door pass, and a door pass is not one of these", () => {
    const names = signStatsNamesPass(ADMIN, now + 60_000, KEY);
    const door = signStatsDoorPass(now + 60_000, KEY);
    expect(statsDoorPassValid(names, KEY, now)).toBe(false);
    expect(readStatsNamesPass(door, KEY, now)).toBeNull();
    expect(readStatsNamesPass(undefined, KEY, now)).toBeNull();
    expect(readStatsNamesPass("not-a-pass", KEY, now)).toBeNull();
  });
});

describe("statsDoorPause", () => {
  const now = 10_000_000;
  const minute = 60_000;

  it("counts down the tries left inside the window", () => {
    expect(statsDoorPause([], now, 5, 10)).toEqual({ paused: false, triesLeft: 5 });
    expect(statsDoorPause([now - minute], now, 5, 10)).toEqual({ paused: false, triesLeft: 4 });
  });

  it("pauses at the last try, until the oldest of them leaves the window", () => {
    const tries = [0, 1, 2, 3, 4].map((i) => now - i * minute);
    const result = statsDoorPause(tries, now, 5, 10);
    expect(result).toEqual({ paused: true, retryAfterSeconds: 6 * 60 });
  });

  it("ignores tries older than the pause", () => {
    const tries = [now - 11 * minute, now - 12 * minute, now - 13 * minute, now - 14 * minute, now - 15 * minute];
    expect(statsDoorPause(tries, now, 5, 10)).toEqual({ paused: false, triesLeft: 5 });
  });
});

describe("formatStatsDoorWait", () => {
  it("says a pause the way a clock does", () => {
    expect(formatStatsDoorWait(600)).toBe("10:00");
    expect(formatStatsDoorWait(61)).toBe("1:01");
    expect(formatStatsDoorWait(3725)).toBe("1:02:05");
  });
});

describe("statsDoorCallerHash", () => {
  it("never carries the address itself", () => {
    const hash = statsDoorCallerHash("203.0.113.7");
    expect(hash).not.toContain("203.0.113.7");
    expect(hash).toBe(statsDoorCallerHash(" 203.0.113.7 "));
    expect(hash).not.toBe(statsDoorCallerHash("203.0.113.8"));
  });
});

describe("parseStatsDoorSettings", () => {
  const good = { ...DEFAULT_STATS_DOOR_COPY, maxTries: 5, pauseMinutes: 10, requireAdmin: false };

  it("takes a full save without a new identity", () => {
    const parsed = parseStatsDoorSettings(good);
    expect(parsed.ok && parsed.value.newIdentity).toBe(null);
  });

  it("takes a new identity, trimmed", () => {
    const parsed = parseStatsDoorSettings({ ...good, newIdentity: "  team-door-2027 " });
    expect(parsed.ok && parsed.value.newIdentity).toBe("team-door-2027");
  });

  it("refuses an empty heading, a long button and out-of-range numbers", () => {
    expect(parseStatsDoorSettings({ ...good, heading: "  " }).ok).toBe(false);
    expect(parseStatsDoorSettings({ ...good, buttonLabel: "x".repeat(25) }).ok).toBe(false);
    expect(parseStatsDoorSettings({ ...good, maxTries: 0 }).ok).toBe(false);
    expect(parseStatsDoorSettings({ ...good, pauseMinutes: 1.5 }).ok).toBe(false);
    expect(parseStatsDoorSettings({ ...good, requireAdmin: "yes" }).ok).toBe(false);
    expect(parseStatsDoorSettings({ ...good, newIdentity: "12345" }).ok).toBe(false);
  });

  it("allows an empty helper line", () => {
    expect(parseStatsDoorSettings({ ...good, helper: "" }).ok).toBe(true);
  });
});

describe("statsDoorNotSetUp", () => {
  it("shuts the live door until an admin sets an identity of their own", async () => {
    const { statsDoorNotSetUp } = await import("@/lib/statsDoor");
    expect(statsDoorNotSetUp(false, "production")).toBe(true);
    expect(statsDoorNotSetUp(true, "production")).toBe(false);
  });

  it("keeps the placeholder on staging, previews and local work", async () => {
    const { statsDoorNotSetUp } = await import("@/lib/statsDoor");
    expect(statsDoorNotSetUp(false, "preview")).toBe(false);
    expect(statsDoorNotSetUp(false, "development")).toBe(false);
    expect(statsDoorNotSetUp(false, undefined)).toBe(false);
  });
});
