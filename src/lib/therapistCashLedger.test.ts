import { describe, expect, it } from "vitest";
import { computeNetPayout, therapistPayLine } from "./therapistCashLedger";

describe("therapistPayLine", () => {
  it("is the whole amount, with nothing to explain, when they hold no cash", () => {
    expect(therapistPayLine({ owedPaise: 948_300, cashHeldPaise: 0 })).toEqual({ paise: 948_300, working: null });
  });

  it("leads with what will be sent and says how the cash made it so", () => {
    const line = therapistPayLine({ owedPaise: 948_300, cashHeldPaise: 280_000 });
    expect(line.paise).toBe(668_300);
    expect(line.paise).toBe(computeNetPayout({ owedPaise: 948_300, cashHeldPaise: 280_000 }).netPayablePaise);
    expect(line.working).toBe("₹9,483 earned, less the ₹2,800 cash you already hold.");
  });

  it("names what they hand over when the cash is more than they earned", () => {
    const line = therapistPayLine({ owedPaise: 100_000, cashHeldPaise: 280_000 });
    expect(line.paise).toBe(0);
    expect(line.working).toContain("hand over the other ₹1,800");
  });
});
