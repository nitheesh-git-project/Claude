import { describe, expect, it } from "vitest";
import { failedSteps, MAINTENANCE_MONITOR_CONFIG } from "./opsAlert";

describe("failedSteps", () => {
  it("lists only failed steps, in order", () => {
    expect(failedSteps({ a: "ok", b: "failed", c: "ok", d: "failed" })).toEqual(["b", "d"]);
  });
  it("is empty when every step ran", () => {
    expect(failedSteps({ a: "ok" })).toEqual([]);
  });
});

describe("maintenance monitor", () => {
  it("matches the 30-minute pg_cron schedule in schema.sql", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/schema.sql", "utf8");
    expect(sql).toMatch(/'maintenance-sweep',\s*'\*\/30 \* \* \* \*'/);
    expect(MAINTENANCE_MONITOR_CONFIG.schedule.value).toBe("*/30 * * * *");
  });
});
