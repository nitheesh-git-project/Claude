// Which of the site's public pages Google has indexed, as pure functions: the
// URL Inspection request for one page and how its answer is read back.
//
// Search Console's own "Pages" report has no API, so the stats page asks
// about each page in the sitemap, one call per page (Google allows 2,000 a
// day per property; the server keeps the answers for a day). Pages Google
// found some other way are not asked about, so the count can differ a little
// from the Pages report. The server half is searchConsoleServer.ts; the
// widget is in statsBentoSearch.ts.
//
// Dependency-free, so it is unit-tested without Google.

import { PRODUCTION_ORIGIN } from "./seo";

/** The page's full address on the live site, as Google knows it. */
export function gscInspectionUrl(path: string): string {
  return path === "/" ? `${PRODUCTION_ORIGIN}/` : `${PRODUCTION_ORIGIN}${path}`;
}

/** The body of one `urlInspection/index:inspect` call. */
export function gscInspectionRequest(siteUrl: string, path: string) {
  return { inspectionUrl: gscInspectionUrl(path), siteUrl, languageCode: "en-GB" };
}

export type GscIndexPage = {
  path: string;
  /** "unchecked" is a page whose check could not run: never counted as not indexed. */
  state: "indexed" | "not-indexed" | "unchecked";
  /** Google's own words for the page's state ("Submitted and indexed",
   *  "Crawled - currently not indexed"), when it gave them. */
  coverage: string | null;
  lastCrawlMs: number | null;
};

export type GscIndexData = { pages: GscIndexPage[]; asOfMs: number };

/** What the page knows about indexing. "checking" is the first read of the
 *  day, still running after the page was sent. */
export type GscIndexInput =
  | { state: "not-set-up" }
  | { state: "checking" }
  | { state: "unreadable" }
  | { state: "ok"; data: GscIndexData };

/** Reads one inspection answer. Throws when it is not the expected shape, so
 *  the caller marks that page "unchecked" rather than guessing. */
export function parseInspection(path: string, answer: unknown): GscIndexPage {
  const status = (answer as { inspectionResult?: { indexStatusResult?: Record<string, unknown> } } | null)?.inspectionResult?.indexStatusResult;
  if (!status || typeof status !== "object") throw new Error("unexpected URL Inspection answer");
  const verdict = typeof status.verdict === "string" ? status.verdict : "";
  const coverage = typeof status.coverageState === "string" && status.coverageState.trim() ? status.coverageState.trim() : null;
  const crawl = typeof status.lastCrawlTime === "string" ? Date.parse(status.lastCrawlTime) : NaN;
  return {
    path,
    state: verdict === "PASS" ? "indexed" : "not-indexed",
    coverage,
    lastCrawlMs: Number.isFinite(crawl) ? crawl : null,
  };
}

/** A page whose check failed. */
export function uncheckedPage(path: string): GscIndexPage {
  return { path, state: "unchecked", coverage: null, lastCrawlMs: null };
}

/** Counts, and the pages in the order a person needs them: not indexed first,
 *  then the ones that could not be checked, then the indexed ones. */
export function summariseIndex(pages: GscIndexPage[]) {
  const rank = { "not-indexed": 0, unchecked: 1, indexed: 2 } as const;
  const sorted = [...pages].sort((a, b) => rank[a.state] - rank[b.state] || a.path.localeCompare(b.path));
  const count = (s: GscIndexPage["state"]) => pages.filter((p) => p.state === s).length;
  return { total: pages.length, indexed: count("indexed"), notIndexed: count("not-indexed"), unchecked: count("unchecked"), sorted };
}
