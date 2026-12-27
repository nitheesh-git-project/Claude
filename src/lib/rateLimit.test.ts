import { describe, expect, it } from "vitest";
import {
  RATE_LIMITS,
  clientIdentifier,
  describeRetryAfter,
  rateLimitBucket,
  rateLimitNotice,
  retryAfterSeconds,
} from "./rateLimit";

const headers = (map: Record<string, string>) => ({
  get: (name: string) => map[name.toLowerCase()] ?? null,
});

describe("clientIdentifier", () => {
  it("prefers x-real-ip where the platform sets it, which is single-valued and cannot be padded", () => {
    expect(
      clientIdentifier(headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }), {
        trustRealIp: true,
      })
    ).toBe("203.0.113.7");
  });

  it("prefers cf-connecting-ip on Cloudflare, which the platform overwrites", () => {
    expect(
      clientIdentifier(
        headers({ "cf-connecting-ip": "198.51.100.4", "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }),
        { trustCfConnectingIp: true, trustRealIp: true }
      )
    ).toBe("198.51.100.4");
  });

  // Off Cloudflare a caller chooses cf-connecting-ip, so honouring it there
  // would hand each request a fresh bucket.
  it("ignores cf-connecting-ip unless it is trusted", () => {
    expect(
      clientIdentifier(headers({ "cf-connecting-ip": "198.51.100.4", "x-forwarded-for": "1.1.1.1, 70.41.3.18" }))
    ).toBe("70.41.3.18");
    expect(clientIdentifier(headers({ "cf-connecting-ip": "198.51.100.4" }))).toBeNull();
  });

  // A caller can send their own x-real-ip on every request. Where no trusted
  // hop writes it, honouring it gave each request a fresh bucket.
  it("ignores x-real-ip unless it is trusted, and reads the forwarded list instead", () => {
    expect(
      clientIdentifier(headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1, 70.41.3.18" }))
    ).toBe("70.41.3.18");
    expect(clientIdentifier(headers({ "x-real-ip": "203.0.113.7" }))).toBeNull();
  });

  // These two asserted the LEFTMOST forwarded entry, which is the value the
  // caller supplied -- so they encoded the hole rather than guarding against
  // it. A proxy appends the address it saw, so the rightmost entry is the
  // only one a trusted hop actually observed. See clientIdentifier's own
  // comment, and the dedicated block at the foot of this file.
  it("falls back to the last x-forwarded-for entry, which a trusted hop added", () => {
    expect(clientIdentifier(headers({ "x-forwarded-for": "203.0.113.7, 70.41.3.18" }))).toBe(
      "70.41.3.18"
    );
  });

  it("trims, because the forwarded list is comma-space separated", () => {
    expect(clientIdentifier(headers({ "x-forwarded-for": "  203.0.113.7 , 70.41.3.18 " }))).toBe(
      "70.41.3.18"
    );
  });

  // The caller allows the request when this is null. Returning a constant
  // instead would put every visitor in one bucket.
  it("is null when neither header is set, rather than inventing a key", () => {
    expect(clientIdentifier(headers({}))).toBeNull();
  });

  it("is null for a present but empty header", () => {
    expect(clientIdentifier(headers({ "x-real-ip": "   ", "x-forwarded-for": "" }))).toBeNull();
  });

  it("ignores a forwarded list that is nothing but separators", () => {
    expect(clientIdentifier(headers({ "x-forwarded-for": " , " }))).toBeNull();
  });
});

describe("rateLimitBucket", () => {
  // Without the scope, re-quoting a price would spend the allowance that
  // protects the referral lookup.
  it("keeps one caller's limits apart", () => {
    expect(rateLimitBucket("checkout", "1.2.3.4")).not.toBe(
      rateLimitBucket("referral-preview", "1.2.3.4")
    );
  });

  it("keeps two callers apart within one scope", () => {
    expect(rateLimitBucket("checkout", "1.2.3.4")).not.toBe(
      rateLimitBucket("checkout", "1.2.3.5")
    );
  });
});

describe("retryAfterSeconds", () => {
  it("passes a sane figure through", () => {
    expect(retryAfterSeconds(42, 600)).toBe(42);
  });

  // Retry-After: 0 invites an immediate retry that is certain to be refused.
  it("never returns zero or less", () => {
    expect(retryAfterSeconds(0, 600)).toBe(600);
    expect(retryAfterSeconds(-5, 600)).toBe(600);
  });

  it("rounds a fraction up rather than down", () => {
    expect(retryAfterSeconds(1.2, 600)).toBe(2);
  });

  it("falls back to the window for an unreadable answer", () => {
    expect(retryAfterSeconds(null, 300)).toBe(300);
    expect(retryAfterSeconds(undefined, 300)).toBe(300);
    expect(retryAfterSeconds("nonsense", 300)).toBe(300);
    expect(retryAfterSeconds(NaN, 300)).toBe(300);
  });
});

describe("RATE_LIMITS", () => {
  it("gives every limit a positive cap and window", () => {
    for (const [name, rule] of Object.entries(RATE_LIMITS)) {
      expect(rule.limit, name).toBeGreaterThan(0);
      expect(rule.windowSeconds, name).toBeGreaterThan(0);
    }
  });

  it("uses a distinct scope per limit, or two would share counters", () => {
    const scopes = Object.values(RATE_LIMITS).map((r) => r.scope);
    expect(new Set(scopes).size).toBe(scopes.length);
  });

  // The cap and the window are configuration; a sentence quoting them goes
  // stale the moment either moves. The concrete wait is composed from
  // retryAfterSeconds instead, which is measured.
  it("states a wait without naming the limit's own numbers", () => {
    for (const [name, rule] of Object.entries(RATE_LIMITS)) {
      expect(rule.message, name).not.toMatch(/\d/);
      expect(rule.message.length, name).toBeGreaterThan(20);
    }
  });

  // A limit is reached by a shared office address, a connection retrying, or
  // somebody correcting a form far more often than by anybody doing anything
  // wrong -- and all three read an accusation as one. This is the check that
  // would have caught "Too many attempts."
  it("does not blame the person reading it", () => {
    const accusing = /too many|abuse|suspicious|blocked|violat|excessive|spam/i;
    for (const [name, rule] of Object.entries(RATE_LIMITS)) {
      expect(rule.message, `${name}: "${rule.message}"`).not.toMatch(accusing);
    }
  });

  // Two flows sharing one scope means one can starve the other -- a partner
  // hospital checking referral codes spending the allowance a patient needs
  // to find out whether we visit their street.
  it("keeps the two public lookups in separate buckets", () => {
    expect(RATE_LIMITS.areaLookup.scope).not.toBe(RATE_LIMITS.referralCodeLookup.scope);
  });
});

describe("describeRetryAfter", () => {
  it("rounds up, so the advice is never earlier than the door opens", () => {
    // 90s is "2 minutes", not "1": telling somebody a minute earns a second
    // refusal and teaches them the number is a guess.
    expect(describeRetryAfter(90)).toBe("in about 2 minutes");
    expect(describeRetryAfter(61)).toBe("in about 2 minutes");
  });

  it("does not print a bare minute count under a minute", () => {
    expect(describeRetryAfter(1)).toBe("in under a minute");
    expect(describeRetryAfter(59)).toBe("in under a minute");
  });

  it("reads as words at a minute and at an hour", () => {
    expect(describeRetryAfter(60)).toBe("in about a minute");
    expect(describeRetryAfter(3600)).toBe("in about an hour");
    expect(describeRetryAfter(5400)).toBe("in about 2 hours");
  });

  it("degrades rather than printing NaN or a negative wait", () => {
    expect(describeRetryAfter(0)).toBe("in a moment");
    expect(describeRetryAfter(-30)).toBe("in a moment");
    expect(describeRetryAfter(NaN)).toBe("in a moment");
    expect(describeRetryAfter(Infinity)).toBe("in a moment");
  });
});

describe("rateLimitNotice", () => {
  it("adds the wait as its own sentence", () => {
    expect(rateLimitNotice("Please hold on.", 120)).toBe(
      "Please hold on. You can try again in about 2 minutes."
    );
  });

  // Every form that shows a limiter message also shows ordinary failures
  // through the same call, and those must read exactly as they did.
  it("returns an ordinary error untouched when there is no wait", () => {
    expect(rateLimitNotice("Could not save that. Please try again.")).toBe(
      "Could not save that. Please try again."
    );
    expect(rateLimitNotice("Enter a valid 6-digit pincode.", undefined)).toBe(
      "Enter a valid 6-digit pincode."
    );
  });
});

describe("clientIdentifier: the forwarded list is read from the right", () => {
  function headers(map: Record<string, string>) {
    return {
      get(name: string) {
        return map[name.toLowerCase()] ?? null;
      },
    };
  }

  it("prefers a trusted x-real-ip, which a caller cannot pad", () => {
    expect(
      clientIdentifier(
        headers({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1, 2.2.2.2" }),
        { trustRealIp: true }
      )
    ).toBe("9.9.9.9");
  });

  it("takes the RIGHTMOST forwarded entry, not the leftmost", () => {
    // The hole this closes. A proxy appends what it saw, so the leftmost
    // entry is whatever the caller claimed. Reading it meant every request
    // could mint its own bucket and every public cap was off while
    // appearing to work.
    expect(
      clientIdentifier(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3" }))
    ).toBe("3.3.3.3");
  });

  it("ignores a spoofed entry a caller prepended", () => {
    expect(
      clientIdentifier(headers({ "x-forwarded-for": "evil, 203.0.113.7" }))
    ).toBe("203.0.113.7");
  });

  it("walks further right when the operator says there are more hops", () => {
    expect(
      clientIdentifier(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3" }), {
        trustedProxyHops: 1,
      })
    ).toBe("2.2.2.2");
  });

  it("clamps a hop count that would walk off the list", () => {
    // A misconfigured count must never index into caller-supplied territory
    // beyond the start of the list.
    expect(
      clientIdentifier(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }), {
        trustedProxyHops: 99,
      })
    ).toBe("1.1.1.1");
  });

  it("handles a single-entry list", () => {
    expect(clientIdentifier(headers({ "x-forwarded-for": "4.4.4.4" }))).toBe("4.4.4.4");
  });

  it("answers null when neither header is set", () => {
    // Local dev. The caller allows the request rather than inventing a key,
    // which would put every visitor in one bucket.
    expect(clientIdentifier(headers({}))).toBeNull();
  });

  it("answers null for a header that is only separators", () => {
    expect(clientIdentifier(headers({ "x-forwarded-for": " , , " }))).toBeNull();
  });
});
