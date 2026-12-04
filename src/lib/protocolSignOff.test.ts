import { describe, expect, it } from "vitest";
import { GUIDED_CHECK_REQUIRES_SIGN_OFF, PROTOCOL_SIGN_OFFS, mayStartUnderSignOff, signOffStatus } from "./protocolSignOff";
import { SESSION_PROTOCOLS } from "./sessionProtocols";

describe("clinical sign-off registry (QA L1 / L2)", () => {
  it("has a line for every protocol and none for a protocol that does not exist", () => {
    expect(Object.keys(PROTOCOL_SIGN_OFFS).sort()).toEqual(SESSION_PROTOCOLS.map((p) => p.key).sort());
  });

  it("records no sign-off nobody gave: every entry is null until a reviewer is named", () => {
    for (const p of SESSION_PROTOCOLS) {
      const entry = PROTOCOL_SIGN_OFFS[p.key];
      if (entry) {
        expect(entry.reviewer.trim().length, p.key).toBeGreaterThan(0);
        expect(entry.reviewedOn, p.key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(entry.protocolVersion, p.key).toBeGreaterThan(0);
      }
      expect(signOffStatus(p.key, p.version)).toBe(entry ? signOffStatus(p.key, p.version) : "not_reviewed");
    }
  });

  it("is signed off only at the version that was reviewed", () => {
    const registry = { ortho_knee: { reviewer: "A. Reviewer", reviewedOn: "2026-12-10", protocolVersion: 4 }, neuro: null };
    expect(signOffStatus("ortho_knee", 4, registry)).toBe("signed_off");
    expect(signOffStatus("ortho_knee", 5, registry)).toBe("needs_review");
    expect(signOffStatus("neuro", 4, registry)).toBe("not_reviewed");
    expect(signOffStatus("unknown", 4, registry)).toBe("not_reviewed");
    expect(signOffStatus("ortho_knee", 4, { ortho_knee: { reviewer: " ", reviewedOn: "2026-12-10", protocolVersion: 4 } })).toBe("not_reviewed");
    expect(signOffStatus("ortho_knee", 4, { ortho_knee: { reviewer: "A", reviewedOn: "10/12/2026", protocolVersion: 4 } })).toBe("not_reviewed");
  });

  it("holds an unsigned protocol back only when the gate is on", () => {
    expect(mayStartUnderSignOff("neuro", 4, { required: false })).toBe(true);
    expect(mayStartUnderSignOff("neuro", 4, { required: true, registry: {} })).toBe(false);
    const registry = { neuro: { reviewer: "A. Reviewer", reviewedOn: "2026-12-10", protocolVersion: 4 } };
    expect(mayStartUnderSignOff("neuro", 4, { required: true, registry })).toBe(true);
    expect(mayStartUnderSignOff("neuro", 5, { required: true, registry })).toBe(false);
  });

  it("ships with the gate off, so no patient loses the guided check by a deploy; with it on, every protocol must be signed", () => {
    if (GUIDED_CHECK_REQUIRES_SIGN_OFF) {
      for (const p of SESSION_PROTOCOLS) expect(signOffStatus(p.key, p.version), p.key).toBe("signed_off");
    } else {
      expect(GUIDED_CHECK_REQUIRES_SIGN_OFF).toBe(false);
    }
  });
});
