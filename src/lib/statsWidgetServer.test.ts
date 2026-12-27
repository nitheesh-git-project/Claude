import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/googleAnalyticsServer", () => ({ loadGaWidget: async () => null }));

import { clearGoogleTokenCache } from "./googleApi";
import { writeStatsWidget } from "./statsWidgetServer";

// Google and the database are both stood in for: what matters here is which
// sheet is written, with what, and that nothing happens when it is not set up.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const SHEET = "1zt0EjxU132D7f0TXcEP4V67";
const NOW = Date.parse("2026-12-27T18:04:00+05:30");
const reads: string[] = [];
const calls: { url: string; init: RequestInit }[] = [];
let failTable = "";
let sheetStatus = 200;

const admin = {
  from(table: string) {
    reads.push(table);
    const answer = { data: failTable === table ? null : [], error: failTable === table ? { message: "down" } : null };
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok) };
    for (const m of ["select", "or", "gte", "lt", "order", "range", "limit"]) q[m] = () => q;
    return q;
  },
} as never;

beforeEach(() => {
  reads.length = calls.length = 0;
  failTable = "";
  sheetStatus = 200;
  clearGoogleTokenCache();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://oauth2.googleapis.com/")) return Response.json({ access_token: "t", expires_in: 3600 });
    return Response.json(sheetStatus === 200 ? {} : { error: { message: "The caller does not have permission" } }, { status: sheetStatus });
  });
  vi.stubEnv("STATS_WIDGET_SHEET_ID", SHEET);
  vi.stubEnv("STATS_WIDGET_ACCOUNT_EMAIL", "r@p.iam.gserviceaccount.com");
  vi.stubEnv("STATS_WIDGET_ACCOUNT_PRIVATE_KEY", privateKey.replace(/\n/g, "\\n"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const written = () => JSON.parse(String(calls.at(-1)!.init.body)) as { valueInputOption: string; data: { range: string; values: (string | number)[][] }[] };

describe("writeStatsWidget", () => {
  it("reads and writes nothing until a sheet is set up", async () => {
    vi.stubEnv("STATS_WIDGET_SHEET_ID", "");
    expect(await writeStatsWidget(admin, NOW)).toBe("not-set-up");
    expect([reads, calls]).toEqual([[], []]);
  });

  it("writes the whole range of that one sheet, as plain values", async () => {
    expect(await writeStatsWidget(admin, NOW)).toBe("written");
    expect(calls.at(-1)!.url).toBe(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET}/values:batchUpdate`);
    const body = written();
    expect(body.valueInputOption).toBe("RAW");
    expect(body.data[0].range).toBe("Today!A1:AA15");
    expect(body.data[0].values.find((r) => r[0] === "Paid bookings")![1]).toBe(0);
  });

  it("a table that could not be read leaves its figures empty and still writes the rest", async () => {
    failTable = "razorpay_refunds";
    await writeStatsWidget(admin, NOW);
    const rows = Object.fromEntries(written().data[0].values.map((r) => [r[0], r[1]]));
    expect(rows["Total sales (paise)"]).toBe("");
    expect(rows["Checkouts opened"]).toBe(0);
  });

  it("a sheet Google refuses is a failure, never a quiet success", async () => {
    sheetStatus = 403;
    await expect(writeStatsWidget(admin, NOW)).rejects.toThrow("permission");
  });
});
