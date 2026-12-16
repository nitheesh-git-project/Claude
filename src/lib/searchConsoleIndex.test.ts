import { describe, expect, it } from "vitest";
import { gscInspectionRequest, gscInspectionUrl, parseInspection, summariseIndex, uncheckedPage, type GscIndexInput } from "./searchConsoleIndex";
import { GSC_INDEX_CHECKING_NOTE, GSC_NOTE, searchIndex } from "./statsBentoSearch";
import { BENTO_UNREADABLE } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";

const NOW = Date.parse("2026-12-15T06:00:00Z");

const answer = (verdict: string, coverageState?: string, lastCrawlTime?: string) => ({
  inspectionResult: { indexStatusResult: { verdict, coverageState, lastCrawlTime } },
});

describe("the URL Inspection request", () => {
  it("asks about the page's address on the live site, under the property", () => {
    expect(gscInspectionUrl("/")).toBe("https://moverestorephysio.com/");
    expect(gscInspectionUrl("/faq")).toBe("https://moverestorephysio.com/faq");
    expect(gscInspectionRequest("sc-domain:moverestorephysio.com", "/book")).toEqual({
      inspectionUrl: "https://moverestorephysio.com/book",
      siteUrl: "sc-domain:moverestorephysio.com",
      languageCode: "en-GB",
    });
  });
});

describe("reading an inspection", () => {
  it("only Google's PASS verdict counts as indexed, with its words and crawl date", () => {
    expect(parseInspection("/", answer("PASS", "Submitted and indexed", "2026-12-13T10:00:00Z"))).toEqual({
      path: "/",
      state: "indexed",
      coverage: "Submitted and indexed",
      lastCrawlMs: Date.parse("2026-12-13T10:00:00Z"),
    });
    for (const verdict of ["NEUTRAL", "FAIL", "PARTIAL", ""]) {
      expect(parseInspection("/faq", answer(verdict, "Crawled - currently not indexed")).state).toBe("not-indexed");
    }
    expect(parseInspection("/x", answer("NEUTRAL", "URL is unknown to Google")).lastCrawlMs).toBeNull();
  });

  it("refuses an answer that is not an inspection, so the page reads as unchecked, not as not indexed", () => {
    expect(() => parseInspection("/", {})).toThrow();
    expect(() => parseInspection("/", null)).toThrow();
    expect(uncheckedPage("/").state).toBe("unchecked");
  });

  it("puts the pages that need a look first", () => {
    const s = summariseIndex([
      parseInspection("/", answer("PASS")),
      uncheckedPage("/terms"),
      parseInspection("/faq", answer("NEUTRAL", "Discovered - currently not indexed")),
    ]);
    expect(s).toMatchObject({ total: 3, indexed: 1, notIndexed: 1, unchecked: 1 });
    expect(s.sorted.map((p) => p.path)).toEqual(["/faq", "/terms", "/"]);
  });
});

function ctx(gscIndex: GscIndexInput | undefined): BentoCtx {
  const inputs = { nowMs: NOW, gscIndex } as unknown as BentoInputs;
  return { inputs, f: { range: "today", mode: "all", country: "all" }, nowMs: NOW };
}
const text = (w: { panes: unknown }) => JSON.stringify(w.panes);

describe("the indexing widget", () => {
  it("says Search Console is not connected, never a zero", () => {
    for (const g of [{ state: "not-set-up" } as const, undefined]) {
      expect(text(searchIndex(ctx(g)))).toContain(GSC_NOTE);
      expect(text(searchIndex(ctx(g)))).not.toMatch(/"value":"0/);
    }
  });

  it("says it is checking on the day's first read, and that it couldn't read when Google failed", () => {
    expect(text(searchIndex(ctx({ state: "checking" })))).toContain(GSC_INDEX_CHECKING_NOTE);
    expect(text(searchIndex(ctx({ state: "unreadable" })))).toContain(BENTO_UNREADABLE);
  });

  it("counts indexed pages out of those it could check, whatever the range buttons say", () => {
    const pages = [
      parseInspection("/", answer("PASS", "Submitted and indexed", "2026-12-13T10:00:00Z")),
      parseInspection("/faq", answer("NEUTRAL", "Crawled - currently not indexed")),
      uncheckedPage("/terms"),
    ];
    const w = searchIndex(ctx({ state: "ok", data: { pages, asOfMs: NOW } }));
    const t = text(w);
    expect(t).toContain('"value":"1 of 2"');
    expect(t).toContain("1 not indexed");
    expect(t).toContain("1 couldn't be checked");
    expect(t).toContain("Crawled - currently not indexed");
    expect(t).toContain('["/faq","No"');
    expect(t).toContain('["/terms","Couldn\'t check"');
    expect(w.subtitle).toMatch(/checked .* IST$/);
  });
});
