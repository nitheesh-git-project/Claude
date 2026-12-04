import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAY_AT_VISIT_LABEL, payAtVisitButtonLabel } from "./payAtVisit";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}

describe("the patient's word for a cash home visit", () => {
  it("is one label", () => {
    expect(PAY_AT_VISIT_LABEL).toBe("Pay at the visit");
    expect(payAtVisitButtonLabel("1,350")).toBe("Book - pay ₹1,350 at the visit");
  });

  it("is the only wording a patient-facing file uses for it", () => {
    const root = path.resolve(__dirname, "..");
    const files = walk(root).filter(
      (f) => !/[\\/](admin|therapist)[\\/]/.test(f) && !/payAtVisit\.ts$/.test(f) && !/AdminBusinessHealth|HomeVisitSettingsForm/.test(f)
    );
    const stale = /Pay at the door|>\s*Cash on visit\b|"Cash on visit"/;
    const offenders = files.filter((f) => stale.test(readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
    expect(offenders).toEqual([]);
  });
});
