import { describe, it, expect } from "vitest";
import {
  buildSystemHealth,
  copyTextFor,
  formatCheckedAgo,
  healthBannerText,
  needsPerson,
  summarizeHealth,
  STATUS_LABEL,
  type GatewayWatchHealth,
  type SystemHealthInput,
} from "@/lib/systemHealth";
import { EMPTY_ACCOUNTING_HEALTH, type AccountingHealth } from "@/lib/accountingHealth";

const CLEAN_ACCOUNTING: AccountingHealth = {
  ...EMPTY_ACCOUNTING_HEALTH,
  available: true,
  entitlementCount: 3,
};

const ALL_WELL: SystemHealthInput = {
  webhookSecretConfigured: true,
  google: { state: "connected", meetScope: true },
  syncIssues: [],
  waitingRoomIssues: [],
  accounting: CLEAN_ACCOUNTING,
  openAccessEnabled: true,
  rateLimitIdentity: { observed: 12, identified: 12, anonymous: 0, allOneCaller: false },
  payLater: {
    patientsOnTerms: 2,
    featureEnabled: true,
    totalOwedPaise: 0,
    patientsOwing: 0,
    oldestOwedAgeDays: null,
    agedAfterDays: 60,
    ageWarningEnabled: true,
    patientsOwingAged: 0,
    unclosedSessions: 0,
  },
  referralAttribution: { orphanedCount: 0, withCompletedSessions: 0 },
  refunds: { stuckCount: 0, unrecordedCount: 0, oldestStuckHours: null },
  gatewayWatch: {
    captureStatus: "ok" as const,
    captureDetail: "Payments are being captured as they arrive.",
    waitingAuthorizations: 0,
    oldestAuthorizationMinutes: null,
    balanceShort: false,
    balanceRefusals: 0,
    balanceNeededPaise: 0,
  },
  settlementDisagreements: 0,
  settlementsRecorded: 3,
  storage: { filesWithNoRow: 0, rowsWithNoFile: 0, truncated: false },
  activityLog: { gapsLast30Days: 0, latestGapAt: null },
  checkoutSpeed: {
    samples: 40,
    p50Ms: 1400,
    p90Ms: 2600,
    stageP50Ms: { signup: null, create: 700, order: 600 },
  },
};

describe("buildSystemHealth", () => {
  // Google answers `invalid_grant` for a permission that has died AND for a
  // server still holding the value somebody just replaced. The steps on the
  // card fix only the first, so an owner meeting the second pastes the token
  // again and again. These lines are what tells the two apart.
  describe("the Google card's evidence", () => {
    const brokenWith = (
      credential: { length: number; fingerprint: string; padded: boolean } | null,
      clientId: string | null
    ): SystemHealthInput => ({
      ...ALL_WELL,
      google: { state: "broken", deadToken: true, detail: "invalid_grant", credential, clientId },
    });

    const google = (input: SystemHealthInput) =>
      buildSystemHealth(input).find((c) => c.id === "google")!;

    it("names the fingerprint of the value the server is actually using", () => {
      const check = google(brokenWith({ length: 103, fingerprint: "a1b2c3d4", padded: false }, null));
      expect(check.evidence.join(" ")).toContain("a1b2c3d4");
      expect(check.evidence.join(" ")).toContain("103 characters");
    });

    it("states padding on its own line, because that one needs no comparison", () => {
      const clean = google(brokenWith({ length: 103, fingerprint: "a1b2c3d4", padded: false }, null));
      const padded = google(brokenWith({ length: 104, fingerprint: "e5f6a7b8", padded: true }, null));
      expect(padded.evidence.length).toBe(clean.evidence.length + 1);
      expect(padded.evidence.join(" ")).toMatch(/space or a line break/i);
      expect(clean.evidence.join(" ")).not.toMatch(/space or a line break/i);
    });

    it("names the OAuth client, the other cause of the same error", () => {
      const check = google(brokenWith(null, "680744084391-abc.apps.googleusercontent.com"));
      expect(check.evidence.join(" ")).toContain("680744084391-abc.apps.googleusercontent.com");
    });

    it("says nothing rather than guessing when the shape is unknown", () => {
      expect(google(brokenWith(null, null)).evidence).toEqual([]);
    });

    it("carries the evidence into the text the Copy button produces", () => {
      const check = google(brokenWith({ length: 103, fingerprint: "a1b2c3d4", padded: true }, "client-x"));
      const copied = copyTextFor(check);
      expect(copied).toContain("a1b2c3d4");
      expect(copied).toContain("client-x");
      // Above the steps: where evidence exists, it decides whether those
      // steps are the right ones at all.
      expect(copied.indexOf("What the app can see:")).toBeLessThan(copied.indexOf("Steps:"));
    });

    it("leaves every healthy check with no evidence at all", () => {
      expect(buildSystemHealth(ALL_WELL).every((c) => c.evidence.length === 0)).toBe(true);
    });
  });

  it("reports every check healthy when nothing is wrong", () => {
    const checks = buildSystemHealth(ALL_WELL);
    expect(checks).toHaveLength(15);
    expect(checks.every((c) => c.status === "healthy")).toBe(true);
    // A healthy check must not ask the reader to do anything.
    expect(checks.every((c) => c.fix.length === 0)).toBe(true);
  });

  // The teaching half is the whole point of the (i) button: a check with no
  // explanation behind it is the wall of prose this screen replaced.
  it("gives every check a headline, an explanation and an example", () => {
    for (const input of [ALL_WELL, { ...ALL_WELL, webhookSecretConfigured: false }]) {
      for (const check of buildSystemHealth(input)) {
        expect(check.headline.length).toBeGreaterThan(0);
        expect(check.what.length).toBeGreaterThan(0);
        expect(check.example.length).toBeGreaterThan(0);
      }
    }
  });

  // A red card with no way out is exactly the screen an owner cannot act on.
  it("gives steps for every status that asks for a person", () => {
    const broken: SystemHealthInput = {
      webhookSecretConfigured: false,
      google: { state: "broken", deadToken: true, detail: "invalid_grant", credential: null, clientId: null },
      syncIssues: [{ autoRetryExhausted: true }],
      waitingRoomIssues: [{ autoRetryExhausted: true }],
      accounting: {
        available: true,
        entitlementCount: 4,
        balanceMismatches: [
          {
            entitlementId: "e1",
            patientId: "p1",
            problem: "cache_ledger_mismatch",
            cachedAvailable: 4,
            ledgerAvailable: 3,
            legacyAvailable: 4,
          },
        ],
        unmatchedPayments: [],
        duplicatePayments: [],
        sessionsWithoutBacking: [],
        pricingMismatches: [],
      },
      openAccessEnabled: true,
    };
    for (const check of buildSystemHealth(broken)) {
      if (needsPerson(check.status)) expect(check.fix.length).toBeGreaterThan(0);
    }
  });

  it("calls a missing webhook secret broken, since money can be lost", () => {
    const [payments] = buildSystemHealth({ ...ALL_WELL, webhookSecretConfigured: false });
    expect(payments.status).toBe("broken");
  });

  // An owner who never wired Google up has not got a fault, and painting it
  // red is how red stops meaning anything.
  it("calls Google that was never set up 'off', not broken", () => {
    const checks = buildSystemHealth({
      ...ALL_WELL,
      google: { state: "not_configured", missing: ["GOOGLE_CALENDAR_REFRESH_TOKEN"] },
    });
    const google = checks.find((c) => c.id === "google")!;
    expect(google.status).toBe("off");
    expect(needsPerson(google.status)).toBe(false);
    // The missing variable is named, or the steps cannot be followed.
    expect(google.fix.join(" ")).toContain("GOOGLE_CALENDAR_REFRESH_TOKEN");
  });

  it("flags a connection with no Meet permission without calling it broken", () => {
    const google = buildSystemHealth({
      ...ALL_WELL,
      google: { state: "connected", meetScope: false },
    }).find((c) => c.id === "google")!;
    expect(google.status).toBe("attention");
  });

  it("does not treat an unprobed Google connection as evidence of a fault", () => {
    const google = buildSystemHealth({ ...ALL_WELL, google: undefined }).find(
      (c) => c.id === "google"
    )!;
    expect(google.status).toBe("unknown");
    expect(needsPerson(google.status)).toBe(false);
  });

  // Retrying a session link cannot work while the credential is dead, and
  // each attempt spends one of that session's capped tries.
  it("sends the owner to the Google panel when links fail with a dead credential", () => {
    const sync = buildSystemHealth({
      ...ALL_WELL,
      google: { state: "broken", deadToken: true, detail: "invalid_grant", credential: null, clientId: null },
      syncIssues: [{ autoRetryExhausted: false }, { autoRetryExhausted: false }],
    }).find((c) => c.id === "sync")!;
    expect(sync.status).toBe("broken");
    expect(sync.fix[0]).toContain("Google Connection");
    expect(sync.count).toBe(2);
  });

  it("separates links still retrying from links that have given up", () => {
    const retrying = buildSystemHealth({
      ...ALL_WELL,
      syncIssues: [{ autoRetryExhausted: false }],
    }).find((c) => c.id === "sync")!;
    expect(retrying.status).toBe("attention");

    const stuck = buildSystemHealth({
      ...ALL_WELL,
      syncIssues: [{ autoRetryExhausted: true }],
    }).find((c) => c.id === "sync")!;
    expect(stuck.status).toBe("broken");
  });

  it("calls the waiting room 'off' when open access is switched off", () => {
    const wr = buildSystemHealth({ ...ALL_WELL, openAccessEnabled: false }).find(
      (c) => c.id === "waiting_room"
    )!;
    expect(wr.status).toBe("off");
  });

  // A balance disagreeing with its own history makes a number in the product
  // wrong; the other two findings are untidy rather than incorrect.
  it("ranks a disagreeing balance above the other accounting findings", () => {
    const withBalance = buildSystemHealth({
      ...ALL_WELL,
      accounting: {
        ...CLEAN_ACCOUNTING,
        balanceMismatches: [
          {
            entitlementId: "e1",
            patientId: "p1",
            problem: "cache_ledger_mismatch",
            cachedAvailable: 4,
            ledgerAvailable: 3,
            legacyAvailable: null,
          },
        ],
      },
    }).find((c) => c.id === "accounting")!;
    expect(withBalance.status).toBe("broken");

    const withPayment = buildSystemHealth({
      ...ALL_WELL,
      accounting: {
        ...CLEAN_ACCOUNTING,
        unmatchedPayments: [
          { id: "pay1", razorpayPaymentId: "pay_x", amountPaise: 120000, capturedAt: null },
        ],
      },
    }).find((c) => c.id === "accounting")!;
    expect(withPayment.status).toBe("attention");
    expect(withPayment.count).toBe(1);
  });

  // QA Payment K1/K2 and K5/K6.
  const WELL_WATCH = ALL_WELL.gatewayWatch as GatewayWatchHealth;
  it("flags a payment held and never captured, and clears when none are waiting", () => {
    const find = (over: Partial<GatewayWatchHealth>) =>
      buildSystemHealth({ ...ALL_WELL, gatewayWatch: { ...WELL_WATCH, ...over } }).find((c) => c.id === "capture_mode")!;
    expect(find({}).status).toBe("healthy");
    const held = find({
      captureStatus: "manual_suspected",
      captureDetail: "The Razorpay account looks switched to manual capture.",
      waitingAuthorizations: 2,
      oldestAuthorizationMinutes: 190,
    });
    expect(held.status).toBe("broken");
    expect(held.count).toBe(2);
    expect(held.headline).toMatch(/manual capture/);
    expect(held.evidence.join(" ")).toMatch(/3 hours/);
    expect(find({ captureStatus: "unknown" }).status).toBe("unknown");
  });

  it("says could-not-check, not fine, when the gateway evidence was unreadable", () => {
    const checks = buildSystemHealth({ ...ALL_WELL, gatewayWatch: null });
    expect(checks.find((c) => c.id === "capture_mode")!.status).toBe("unknown");
    expect(checks.find((c) => c.id === "refund_balance")!.status).toBe("unknown");
  });

  it("flags a refund refused for balance and names the sum needed", () => {
    const check = buildSystemHealth({
      ...ALL_WELL,
      gatewayWatch: { ...WELL_WATCH, balanceShort: true, balanceRefusals: 2, balanceNeededPaise: 35000 },
    }).find((c) => c.id === "refund_balance")!;
    expect(check.status).toBe("broken");
    expect(check.headline).toMatch(/2 refunds were refused/);
    expect(check.evidence.join(" ")).toMatch(/350 rupees/);
  });

  // QA Payment E6: a second payment on an order already paid is money to
  // refund, so the accounting card must not read all clear over it.
  it("flags a payment taken twice and says how to clear it", () => {
    const twice = buildSystemHealth({
      ...ALL_WELL,
      accounting: {
        ...CLEAN_ACCOUNTING,
        duplicatePayments: [
          { razorpayPaymentId: "pay_second", razorpayOrderId: "order_1", amountPaise: 199900, receivedAt: "2026-12-05T10:00:00Z" },
        ],
      },
    }).find((c) => c.id === "accounting")!;
    expect(twice.status).toBe("attention");
    expect(twice.count).toBe(1);
    expect(twice.headline).toMatch(/taken twice/);
    expect(twice.fix.join(" ")).toMatch(/Refund the extra payment/);
  });

  // The staging finding: System Health read "Everything adds up" while an
  // Indian patient had been charged a US price.
  it("no longer reads all clear while a foreign price does not add up", () => {
    const withPrice = buildSystemHealth({
      ...ALL_WELL,
      accounting: {
        ...CLEAN_ACCOUNTING,
        pricingMismatches: [
          { id: "a1", sessionCode: "S-1", patientId: "p1", slotTime: null, problem: "Priced for US (+100%), but the patient's account is Indian." },
        ],
      },
    }).find((c) => c.id === "accounting")!;
    expect(withPrice.status).toBe("attention");
    expect(withPrice.count).toBe(1);
    expect(withPrice.headline).toContain("1 price");
    expect(withPrice.fix.join(" ")).toContain("debug bar");
  });

  it("says the accounting check could not run rather than claiming all clear", () => {
    const acc = buildSystemHealth({
      ...ALL_WELL,
      accounting: EMPTY_ACCOUNTING_HEALTH,
    }).find((c) => c.id === "accounting")!;
    expect(acc.status).toBe("unknown");
    expect(acc.headline).not.toMatch(/all clear/i);
  });
});

  // The limiter allows a request it cannot attribute, which is right and is
  // silent: without a forwarding header every public door is uncapped and
  // nothing anywhere says so. These are the assertions that make the screen
  // say it.
  describe("the public doors check", () => {
    const withIdentity = (
      stats: SystemHealthInput["rateLimitIdentity"]
    ) =>
      buildSystemHealth({ ...ALL_WELL, rateLimitIdentity: stats }).find(
        (c) => c.id === "rate_limits"
      )!;

    it("says it has not been able to judge yet rather than claiming all clear", () => {
      expect(withIdentity(undefined).status).toBe("unknown");
      expect(
        withIdentity({ observed: 0, identified: 0, anonymous: 0, allOneCaller: false }).status
      ).toBe("unknown");
    });

    it("is healthy once visitors are being told apart", () => {
      const check = withIdentity({ observed: 30, identified: 30, anonymous: 0, allOneCaller: false });
      expect(check.status).toBe("healthy");
      expect(check.count).toBe(0);
      expect(check.evidence).toEqual([]);
    });

    it("calls a deployment with no forwarding header 'off', not broken", () => {
      // Nothing is failing -- the app is doing exactly what it was told, and
      // the fix is one setting on the host. Painting it red is how red stops
      // meaning anything.
      const check = withIdentity({ observed: 30, identified: 0, anonymous: 30, allOneCaller: false });
      expect(check.status).toBe("off");
      expect(needsPerson(check.status)).toBe(false);
      expect(check.fix.length).toBeGreaterThan(0);
      expect(check.count).toBe(30);
    });

    it("treats a mixture as worth a look, since that one is a misconfiguration", () => {
      const check = withIdentity({ observed: 30, identified: 20, anonymous: 10, allOneCaller: false });
      expect(check.status).toBe("attention");
      expect(check.count).toBe(10);
    });

    it("states the counts it judged on, and says they are this server's own", () => {
      const check = withIdentity({ observed: 30, identified: 0, anonymous: 30, allOneCaller: false });
      expect(check.evidence.join(" ")).toContain("30");
      expect(check.evidence.join(" ").toLowerCase()).toContain("restarted");
    });


    it("flags every visitor arriving as one address, which looks healthy from the inside", () => {
      // The failure a Node host actually produces: Next fills x-forwarded-for
      // from the socket, so a proxy that does not forward the real address
      // still yields an identifier -- its own -- and the whole internet then
      // shares one allowance.
      const check = withIdentity({
        observed: 40,
        identified: 40,
        anonymous: 0,
        allOneCaller: true,
      });
      expect(check.status).toBe("attention");
      expect(check.count).toBe(40);
      expect(check.fix.length).toBeGreaterThan(0);
      expect(check.headline.toLowerCase()).toContain("same person");
    });

    it("never prints anybody's address, only the verdict", () => {
      for (const stats of [
        { observed: 40, identified: 40, anonymous: 0, allOneCaller: true },
        { observed: 30, identified: 0, anonymous: 30, allOneCaller: false },
      ] as const) {
        const check = withIdentity(stats);
        const text = [check.headline, ...check.fix, ...check.evidence].join(" ");
        expect(text).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
      }
    });

    it("never quotes a header name at the owner in its headline", () => {
      // The blurb rule: no jargon on the card. The header names belong in
      // the steps, which is where somebody is already looking for one.
      const check = withIdentity({ observed: 30, identified: 0, anonymous: 30, allOneCaller: false });
      expect(check.headline.toLowerCase()).not.toContain("x-real-ip");
      expect(check.headline.toLowerCase()).not.toContain("header");
    });
  });

describe("refunds", () => {
  const refunds = (input: SystemHealthInput) =>
    buildSystemHealth(input).find((c) => c.id === "refunds")!;

  // A database that has not had `refund_attempts` applied cannot answer the
  // question, and the rule this file holds everywhere is that a read which
  // could not be run is not a read that came back clean.
  it("says it cannot be checked rather than healthy when the table is absent", () => {
    const check = refunds({ ...ALL_WELL, refunds: null });
    expect(check.status).toBe("unknown");
    expect(check.fix.length).toBeGreaterThan(0);
  });

  // Money sent to Razorpay whose answer was never recorded is the worst
  // outcome this table exists to surface: nothing automatic will resolve it
  // and the patient may or may not have their money.
  it("is red when a refund was sent and never resolved", () => {
    const check = refunds({
      ...ALL_WELL,
      refunds: { stuckCount: 2, unrecordedCount: 0, oldestStuckHours: 5 },
    });
    expect(check.status).toBe("broken");
    expect(check.count).toBe(2);
    expect(check.evidence.some((e) => e.includes("5 hours"))).toBe(true);
  });

  // A refund the gateway accepted whose session carries no id is money that
  // went back and is not on the screen it belongs on -- every figure reading
  // that row is wrong until somebody records it.
  it("is red when a succeeded refund is not recorded on its subject", () => {
    const check = refunds({
      ...ALL_WELL,
      refunds: { stuckCount: 0, unrecordedCount: 1, oldestStuckHours: null },
    });
    expect(check.status).toBe("broken");
    expect(check.count).toBe(1);
  });

  // The count is the rows it counted, the same rule every other count on
  // this dashboard follows.
  it("counts both disagreements together", () => {
    const check = refunds({
      ...ALL_WELL,
      refunds: { stuckCount: 3, unrecordedCount: 2, oldestStuckHours: 1 },
    });
    expect(check.count).toBe(5);
  });

  // A refund is legitimately in flight for the length of one gateway call,
  // and the reader must not be told the age of something that has none.
  it("says nothing about an age it was not given", () => {
    const check = refunds({
      ...ALL_WELL,
      refunds: { stuckCount: 1, unrecordedCount: 0, oldestStuckHours: null },
    });
    expect(check.evidence.some((e) => e.includes("Oldest"))).toBe(false);
  });
});

describe("patient files", () => {
  const files = (input: SystemHealthInput) =>
    buildSystemHealth(input).find((c) => c.id === "patient_files")!;

  // The worse half, and the one the patient meets: the document is on their
  // own health profile and the view route mints a signed URL for something
  // that is not there.
  it("is red when a record points at a file that is gone", () => {
    const check = files({
      ...ALL_WELL,
      storage: { filesWithNoRow: 0, rowsWithNoFile: 2, truncated: false },
    });
    expect(check.status).toBe("broken");
    expect(check.count).toBe(2);
  });

  // Nothing is broken for anybody -- but a scan report a patient believes
  // they deleted is still in a bucket, which is worth a look rather than a
  // red light.
  it("is amber when a file has nothing pointing at it", () => {
    const check = files({
      ...ALL_WELL,
      storage: { filesWithNoRow: 3, rowsWithNoFile: 0, truncated: false },
    });
    expect(check.status).toBe("attention");
    expect(check.count).toBe(3);
  });

  // A partial clean result is not a clean result, and this is the sentence
  // that stops it being read as one.
  it("does not report a clean bucket it only partly looked at", () => {
    const check = files({
      ...ALL_WELL,
      storage: { filesWithNoRow: 0, rowsWithNoFile: 0, truncated: true },
    });
    expect(check.status).toBe("unknown");
    expect(check.evidence.some((e) => e.includes("part of the file store"))).toBe(true);
  });

  it("says it could not be checked rather than healthy when the store is unreadable", () => {
    expect(files({ ...ALL_WELL, storage: null }).status).toBe("unknown");
  });

  // Nothing here is deleted automatically, and the steps have to say so --
  // a file removed because a record could not be found is a patient's scan.
  it("never tells an owner to delete a file", () => {
    const check = files({
      ...ALL_WELL,
      storage: { filesWithNoRow: 1, rowsWithNoFile: 1, truncated: false },
    });
    expect(check.fix.join(" ")).toContain("nothing should be");
  });
});

describe("the settlement record check", () => {
  it("does not read an empty table as agreement", () => {
    // The blind spot this closes: the reconciliation only compares sessions
    // completed since the first settlement row, so with none at all it
    // compares nothing and found nothing -- and a write-only table whose
    // writer is broken has no other symptom anywhere.
    const checks = buildSystemHealth({
      ...ALL_WELL,
      settlementDisagreements: 0,
      settlementsRecorded: 0,
    });
    const settlement = checks.find((c) => c.id === "settlements")!;
    expect(settlement.status).toBe("unknown");
    expect(settlement.headline).toMatch(/nothing has been recorded/i);
    // And it says what to do about it, like every other unhealthy check.
    expect(settlement.fix.length).toBeGreaterThan(0);
  });

  it("is healthy only once something has actually been compared", () => {
    const checks = buildSystemHealth({
      ...ALL_WELL,
      settlementDisagreements: 0,
      settlementsRecorded: 5,
    });
    expect(checks.find((c) => c.id === "settlements")!.status).toBe("healthy");
  });

  it("reports a disagreement as needing a person", () => {
    const checks = buildSystemHealth({
      ...ALL_WELL,
      settlementDisagreements: 2,
      settlementsRecorded: 5,
    });
    const settlement = checks.find((c) => c.id === "settlements")!;
    expect(settlement.status).toBe("broken");
    expect(settlement.count).toBe(2);
  });
});

describe("summarizeHealth", () => {
  it("says all clear when every check is healthy", () => {
    const summary = summarizeHealth(buildSystemHealth(ALL_WELL));
    expect(summary.needsPerson).toBe(0);
    expect(summary.worst).toBe("healthy");
    expect(summary.headline).toBe("All 15 checks healthy");
    expect(summary.attention).toHaveLength(0);
  });

  // The strip's count and the chips beneath it are the same rows, the same
  // rule the admin dashboard's other counts follow.
  it("counts exactly the checks it offers as chips", () => {
    const summary = summarizeHealth(
      buildSystemHealth({
        ...ALL_WELL,
        webhookSecretConfigured: false,
        syncIssues: [{ autoRetryExhausted: false }],
      })
    );
    expect(summary.needsPerson).toBe(summary.attention.length);
    expect(summary.needsPerson).toBe(2);
    expect(summary.headline).toBe("2 checks need you");
  });

  it("reads as singular for one failing check", () => {
    const summary = summarizeHealth(
      buildSystemHealth({ ...ALL_WELL, webhookSecretConfigured: false })
    );
    expect(summary.headline).toBe("1 check needs you");
  });

  // "Not set up" is not a fault, so the strip must not go amber over it --
  // but it must not claim all-clear either.
  it("distinguishes 'nothing broken' from 'everything checked'", () => {
    const summary = summarizeHealth(
      buildSystemHealth({ ...ALL_WELL, openAccessEnabled: false })
    );
    expect(summary.needsPerson).toBe(0);
    expect(summary.worst).toBe("off");
    expect(summary.headline).toBe("Nothing is broken");
  });

  it("labels every status in words, never colour alone", () => {
    for (const check of buildSystemHealth(ALL_WELL)) {
      expect(STATUS_LABEL[check.status]).toBeTruthy();
    }
  });
});

describe("healthBannerText", () => {
  it("says nothing when nothing is red", () => {
    // Amber is "look at this today", and a banner on Today for it is a
    // banner an admin learns to dismiss without reading.
    expect(healthBannerText(buildSystemHealth(ALL_WELL))).toBeNull();
    const amber = buildSystemHealth({
      ...ALL_WELL,
      google: { state: "connected", meetScope: false },
    });
    expect(healthBannerText(amber)).toBeNull();
  });

  it("names the red check and carries its own headline", () => {
    const banner = healthBannerText(
      buildSystemHealth({ ...ALL_WELL, webhookSecretConfigured: false })
    )!;
    expect(banner.title).toBe("Payment Confirmations needs you");
    expect(banner.detail).toContain("browser alone");
  });

  it("reads as a list when more than one is red", () => {
    const banner = healthBannerText(
      buildSystemHealth({
        ...ALL_WELL,
        webhookSecretConfigured: false,
        google: { state: "broken", deadToken: true, detail: "invalid_grant", credential: null, clientId: null },
      })
    )!;
    expect(banner.title).toBe("Payment Confirmations and Google Connection need you");
  });
});

describe("formatCheckedAgo", () => {
  it("rounds down to whole minutes and reads as English", () => {
    expect(formatCheckedAgo(0)).toBe("just now");
    expect(formatCheckedAgo(59_000)).toBe("just now");
    expect(formatCheckedAgo(60_000)).toBe("1 minute ago");
    expect(formatCheckedAgo(9 * 60_000)).toBe("9 minutes ago");
    expect(formatCheckedAgo(65 * 60_000)).toBe("over an hour ago");
    expect(formatCheckedAgo(5 * 3600_000)).toBe("5 hours ago");
    expect(formatCheckedAgo(48 * 3600_000)).toBe("more than a day ago");
  });

  it("never reads as the future when clocks disagree", () => {
    expect(formatCheckedAgo(-5000)).toBe("just now");
    expect(formatCheckedAgo(Number.NaN)).toBe("just now");
  });
});

describe("copyTextFor", () => {
  it("carries the status, the headline and every step", () => {
    const check = buildSystemHealth({ ...ALL_WELL, webhookSecretConfigured: false })[0];
    const text = copyTextFor(check);
    expect(text).toContain("Payment Confirmations - Needs you now");
    expect(text).toContain(check.headline);
    for (const step of check.fix) expect(text).toContain(step);
    expect(text).toContain("1.");
  });

  it("still says something useful for a check with no steps", () => {
    const healthy = buildSystemHealth(ALL_WELL)[0];
    expect(copyTextFor(healthy)).toContain("Healthy");
    expect(copyTextFor(healthy)).not.toContain("Steps:");
  });
});

/**
 * Settling what is owed, on the one check where owing money is not a fault.
 *
 * The line this draws is the whole shape of the feature: a patient owing a
 * large sum is the arrangement working, a payment waiting to be checked is
 * work, and only the money in disagreeing with the money accounted for is
 * something broken. Get it wrong in the generous direction and the screen
 * paints red at a clinic where nothing is wrong, which is how red stops
 * meaning anything.
 */
describe("pay later: settlement", () => {
  const payLater = (over: Partial<NonNullable<SystemHealthInput["payLater"]>> = {}) => ({
    ...ALL_WELL,
    payLater: { ...ALL_WELL.payLater!, ...over },
  });

  const check = (input: SystemHealthInput) =>
    buildSystemHealth(input).find((c) => c.id === "pay_later")!;

  it("is red when money in and money accounted for disagree", () => {
    const c = check(payLater({ settlementDifferencePaise: -120000 }));
    expect(c.status).toBe("broken");
    expect(c.headline).toContain("₹1,200");
  });

  it("is red in either direction", () => {
    expect(check(payLater({ settlementDifferencePaise: 120000 })).status).toBe("broken");
  });

  // Reports, never repairs -- a silent auto-fix on a money record is how a
  // discrepancy becomes permanent.
  it("tells an owner not to change anything by hand", () => {
    const c = check(payLater({ settlementDifferencePaise: 500 }));
    expect(c.fix.join(" ").toLowerCase()).toContain("do not change anything by hand");
  });

  it("is amber, never red, for payments waiting to be checked", () => {
    const c = check(payLater({ settlementsWaiting: 2, oldestSettlementWaitDays: 6 }));
    expect(c.status).toBe("attention");
    expect(c.headline).toContain("6 days");
    expect(c.count).toBe(2);
  });

  // A patient owing a large sum is the arrangement working.
  it("stays healthy on a big balance with nothing waiting", () => {
    const c = check(
      payLater({ totalOwedPaise: 5000000, patientsOwing: 3, oldestOwedAgeDays: 10 })
    );
    expect(c.status).toBe("healthy");
  });

  // A session nobody closed produces no debt, no revenue and no therapist
  // pay, so it outranks a queue that is merely waiting on somebody.
  it("names the unclosed session before the waiting payment", () => {
    const c = check(payLater({ unclosedSessions: 1, settlementsWaiting: 2 }));
    expect(c.status).toBe("attention");
    expect(c.headline).toContain("never marked done");
  });

  // ...and the disagreement outranks both.
  it("names the disagreement before either", () => {
    const c = check(
      payLater({ settlementDifferencePaise: 100, unclosedSessions: 1, settlementsWaiting: 2 })
    );
    expect(c.status).toBe("broken");
  });

  // "We could not ask" and "the books agree" are opposite facts. A null must
  // not read as a zero difference and paint the check healthy.
  it("says so when the reconciliation could not be run, and does not call it agreement", () => {
    const c = check(payLater({ settlementDifferencePaise: null }));
    expect(c.status).toBe("attention");
    expect(c.status).not.toBe("healthy");
    expect(c.headline.toLowerCase()).toContain("could not be checked");
    expect(c.evidence?.join(" ")).toContain("could not be checked");
  });

  // An unmigrated database has no settlements to reconcile, so silence is
  // correct there -- undefined and null are different facts.
  it("stays quiet when there is nothing to reconcile at all", () => {
    expect(check(payLater({ settlementDifferencePaise: undefined })).status).toBe("healthy");
  });

  it("stays off when nobody is on terms and the switch is off", () => {
    const c = check(payLater({ featureEnabled: false, patientsOnTerms: 0, settlementsWaiting: 0 }));
    expect(c.status).toBe("off");
  });
});


/**
 * Partner attribution.
 *
 * A referral that converts writes `profiles.referred_by_hospital_id` on the
 * new patient, and that is what every commission figure reads. The write was
 * best-effort behind a console.error, so a failure meant the partner earned
 * nothing on that patient -- ever -- and nothing in the product noticed.
 */
describe("the partner attribution check", () => {
  const withAttribution = (
    over: Partial<NonNullable<SystemHealthInput["referralAttribution"]>> | null
  ): SystemHealthInput => ({
    ...ALL_WELL,
    referralAttribution: over === null ? null : { orphanedCount: 0, withCompletedSessions: 0, ...over },
  });

  const check = (input: SystemHealthInput) =>
    buildSystemHealth(input).find((c) => c.id === "referral_attribution")!;

  it("is healthy when every referred patient names their partner", () => {
    expect(check(withAttribution({})).status).toBe("healthy");
  });

  it("is amber when a link is missing but nothing has been delivered", () => {
    // No money has been mis-split yet, and putting the partner back is one
    // edit -- so this asks for somebody without claiming the books are wrong.
    const c = check(withAttribution({ orphanedCount: 2, withCompletedSessions: 0 }));
    expect(c.status).toBe("attention");
    expect(c.count).toBe(2);
  });

  it("is red once a session has been delivered without the partner", () => {
    // At that point a commission has genuinely been worked out without them.
    expect(
      check(withAttribution({ orphanedCount: 2, withCompletedSessions: 1 })).status
    ).toBe("broken");
  });

  it("reads as 'could not be checked', never as agreement, when the read failed", () => {
    // The rule this codebase holds everywhere: a read that failed is not a
    // read that came back empty.
    expect(check(withAttribution(null)).status).toBe("unknown");
  });

  it("is amber for a referral marked registered with no patient linked", () => {
    // Invisible to the comparison, which needs a linked patient to compare.
    const c = check(withAttribution({ unlinkedCount: 1 }));
    expect(c.status).toBe("attention");
    expect(c.count).toBe(1);
    expect(c.fix.length).toBeGreaterThan(0);
  });

  it("gives an owner steps they can follow alone whenever it is not healthy", () => {
    expect(check(withAttribution({ orphanedCount: 1 })).fix.length).toBeGreaterThan(0);
    expect(check(withAttribution(null)).fix.length).toBeGreaterThan(0);
  });
});

describe("activity log check", () => {
  const check = (activityLog: { gapsLast30Days: number; latestGapAt: string | null } | null) =>
    buildSystemHealth({ ...ALL_WELL, activityLog }).find((c) => c.id === "activity_log")!;

  it("is healthy with no gaps", () => {
    expect(check({ gapsLast30Days: 0, latestGapAt: null }).status).toBe("healthy");
  });

  it("asks for a person when the history is missing entries, and counts them", () => {
    const c = check({ gapsLast30Days: 3, latestGapAt: "2026-10-01T10:00:00Z" });
    expect(c.status).toBe("attention");
    expect(c.count).toBe(3);
    expect(c.headline).toContain("3 admin actions");
    expect(c.fix.length).toBeGreaterThan(0);
  });

  it("never reads an unreadable gap list as healthy", () => {
    expect(check(null).status).toBe("unknown");
  });
});

describe("checkout speed", () => {
  const speed = (checkoutSpeed: SystemHealthInput["checkoutSpeed"]) =>
    buildSystemHealth({ ...ALL_WELL, checkoutSpeed }).find((c) => c.id === "checkout_speed")!;

  it("says how fast the payment window opens when it is quick", () => {
    const check = speed(ALL_WELL.checkoutSpeed);
    expect(check.status).toBe("healthy");
    expect(check.headline).toContain("1.4s");
  });

  it("asks for a look when one patient in ten waits too long, and says where the time goes", () => {
    const check = speed({
      samples: 30,
      p50Ms: 3000,
      p90Ms: 9000,
      stageP50Ms: { signup: 1800, create: 900, order: 2500 },
    });
    expect(check.status).toBe("attention");
    expect(check.fix.length).toBeGreaterThan(0);
    expect(check.evidence.join(" ")).toContain("creating a new account");
  });

  it("does not judge from a handful of payments", () => {
    const check = speed({
      samples: 3,
      p50Ms: 9000,
      p90Ms: 9000,
      stageP50Ms: { signup: null, create: null, order: null },
    });
    expect(check.status).toBe("unknown");
  });

  it("reads an unreadable table as not checked, never as fast", () => {
    expect(speed(null).status).toBe("unknown");
  });

  it("says where the clock stops, and that a sample is a window opened, not a payment", () => {
    // QA F-12: "7.1s typical" read as if it might include the patient's own
    // time in the Razorpay sheet. It does not -- the timer stops at
    // razorpay.open() -- and a sample is a sheet that opened, not a payment.
    const check = speed({
      samples: 32,
      p50Ms: 7100,
      p90Ms: 9100,
      stageP50Ms: { signup: 2000, create: 1500, order: 3000 },
    });
    expect(check.what).toMatch(/nothing the patient does inside it is counted/);
    expect(check.what).toMatch(/creating their account/);
    expect(check.evidence[0]).toMatch(/^32 payment windows opened/);
    expect(check.evidence.join(" ")).not.toMatch(/\b32 payments\b/);
  });
});
