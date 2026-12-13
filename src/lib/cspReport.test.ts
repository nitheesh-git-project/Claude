import { describe, expect, it } from "vitest";
import { parseCspReports, violationKey, withoutQuery } from "./cspReport";

describe("withoutQuery", () => {
  it("keeps the origin and path and drops tokens in the query or fragment", () => {
    expect(withoutQuery("https://moverestorephysio.com/reset-password?token_hash=abc#x")).toBe(
      "https://moverestorephysio.com/reset-password"
    );
    expect(withoutQuery("https://evil.example/pixel.gif?id=42")).toBe("https://evil.example/pixel.gif");
  });

  it("passes the browser's keywords through", () => {
    expect(withoutQuery("inline")).toBe("inline");
    expect(withoutQuery("data:image/png;base64,AAAA")).toBe("data");
    expect(withoutQuery("")).toBe("");
  });
});

describe("parseCspReports", () => {
  it("reads the report-uri shape", () => {
    const [v] = parseCspReports({
      "csp-report": {
        "document-uri": "https://moverestorephysio.com/r/ABC123?x=1",
        "effective-directive": "img-src",
        "blocked-uri": "https://cdn.example/cover.jpg?sig=secret",
        disposition: "report",
      },
    });
    expect(v).toEqual({
      directive: "img-src",
      blocked: "https://cdn.example/cover.jpg",
      page: "https://moverestorephysio.com/r/ABC123",
      source: null,
      disposition: "report",
    });
  });

  it("reads the Reporting API shape and ignores other report types", () => {
    const reports = parseCspReports([
      {
        type: "csp-violation",
        url: "https://moverestorephysio.com/book",
        body: {
          documentURL: "https://moverestorephysio.com/book?ref=x",
          effectiveDirective: "script-src-elem",
          blockedURL: "https://checkout.razorpay.com/v1/checkout.js",
          sourceFile: "https://moverestorephysio.com/_next/static/chunks/a.js?v=1",
          disposition: "enforce",
        },
      },
      { type: "deprecation", body: {} },
    ]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      directive: "script-src-elem",
      page: "https://moverestorephysio.com/book",
      source: "https://moverestorephysio.com/_next/static/chunks/a.js",
      disposition: "enforce",
    });
  });

  it("returns nothing for anything that is not a report", () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports("hello")).toEqual([]);
    expect(parseCspReports({ "csp-report": {} })).toEqual([]);
    expect(parseCspReports([{ type: "csp-violation", body: {} }])).toEqual([]);
  });

  it("caps a batch at twenty reports", () => {
    const one = { type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://a.example/x" } };
    expect(parseCspReports(Array.from({ length: 50 }, () => one))).toHaveLength(20);
  });
});

describe("violationKey", () => {
  it("is the same for the same violation on the same page", () => {
    const [a] = parseCspReports({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://x.example/1?a", "document-uri": "https://s.example/p?q" } });
    const [b] = parseCspReports({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://x.example/1?b", "document-uri": "https://s.example/p?r" } });
    expect(violationKey(a)).toBe(violationKey(b));
  });
});
