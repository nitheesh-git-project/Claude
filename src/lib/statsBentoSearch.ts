// The Bento page's Google Search Console widgets (Live section): how the site
// shows up in Google Search. Figures come from searchConsoleServer.ts, never
// from the clinic's own records, so until Search Console is connected they
// say so rather than show a figure the page does not have.
//
// "Pages Google has indexed" is the state now, not a window: it asks Google
// about each sitemap page once a day (searchConsoleIndex.ts).
//
// Search Console runs two to three days behind and keeps no "today", so the
// widgets answer the 7D, 30D, 90D and All buttons; Today and picked dates say
// so instead of showing another window's figures as theirs.

import { countryInfo } from "./countryPricing";
import { formatClinicDateShort, formatClinicTime } from "./formatDateTime";
import { bentoDayPreset, bentoFiltersNoun } from "./statsBento";
import { countText, unreadableWidget, type BentoBlock, type BentoWidgetData } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import { gscCountryCode, gscDeviceLabel, type GscRow, type GscWindow } from "./searchConsoleReport";
import { summariseIndex } from "./searchConsoleIndex";

export const GSC_NOTE = "Google Search Console isn't connected to this page yet. Google's search figures will show here once it is.";
export const GSC_TODAY_NOTE = "Google Search Console reports run two to three days behind, so there is no figure for today. Pick the last 7, 30 or 90 days, or All time.";
export const GSC_CUSTOM_NOTE = "Google Search Console keeps whole-day reports for the last 7, 30 or 90 days and All time. Pick one of those in the time range to see search performance.";

type Id = "searchOverview" | "searchQueries" | "searchPages" | "searchWhere" | "searchIndex";

function blockedWidget(id: Id, title: string, text: string): BentoWidgetData {
  return { id, title, ...(text === GSC_NOTE ? { notConnected: GSC_NOTE } : {}), panes: [{ label: "", blocks: [{ k: "empty", text, tone: "off" }] }] };
}

/** The Search Console figures for this widget's range, or the widget to show instead. */
function gscWindow(c: BentoCtx, id: Id, title: string) {
  const g = c.inputs.gsc;
  if (!g || (g as { state?: string }).state === "not-set-up") return { blocked: blockedWidget(id, title, GSC_NOTE) };
  const range = bentoDayPreset(c.f);
  if (!range) return { blocked: blockedWidget(id, title, GSC_CUSTOM_NOTE) };
  if (range === "today") return { blocked: blockedWidget(id, title, GSC_TODAY_NOTE) };
  if (g.state !== "ok") return { blocked: unreadableWidget(id, title) };
  const window = g.data.byRange[range];
  if (!window) return { blocked: unreadableWidget(id, title) };
  return { window, asOfMs: g.data.asOfMs };
}

/** "From Google Search Console · as of 10:52 am IST", so the page says how fresh the kept reports are. */
function subtitle(asOfMs: number | undefined): string {
  return asOfMs ? `From Google Search Console · as of ${formatClinicTime(asOfMs)} IST` : "From Google Search Console";
}

const ctrText = (pct: number) => `${pct.toFixed(1)}%`;
const positionText = (p: number) => (p > 0 ? p.toFixed(1) : "-");

function noResults(c: BentoCtx): BentoBlock {
  return { k: "note", text: `Google showed the site in no search results ${bentoFiltersNoun(c.f)}.` };
}

export function searchOverview(c: BentoCtx): BentoWidgetData {
  const title = "Google search performance";
  const g = gscWindow(c, "searchOverview", title);
  if (g.blocked) return g.blocked;
  const t = g.window.totals;
  const blocks: BentoBlock[] = t
    ? [
        {
          k: "tiles",
          min: 120,
          items: [
            { label: "Clicks", value: countText(t.clicks), tone: "brand" },
            { label: "Impressions", value: countText(t.impressions), tone: "indigo" },
            { label: "Click rate", value: ctrText(t.ctr) },
            { label: "Average position", value: positionText(t.position) },
          ],
        },
        {
          k: "note",
          text: `Counted ${bentoFiltersNoun(c.f)}. An impression is the site appearing in a Google result, a click is someone choosing it. Position 1-10 is the first page.`,
        },
      ]
    : [noResults(c)];
  return { id: "searchOverview", title, subtitle: subtitle(g.asOfMs), panes: [{ label: "", blocks }] };
}

function rowsTable(rows: GscRow[], first: string, label: (key: string) => string, caption: string): BentoBlock {
  return {
    k: "table",
    columns: [first, "Clicks", "Impressions", "Click rate", "Position"],
    rows: rows.slice(0, 10).map((r) => [label(r.key), countText(r.clicks), countText(r.impressions), ctrText(r.ctr), positionText(r.position)]),
    caption,
  };
}

export function searchQueries(c: BentoCtx): BentoWidgetData {
  const title = "Top search queries";
  const g = gscWindow(c, "searchQueries", title);
  if (g.blocked) return g.blocked;
  const blocks: BentoBlock[] = g.window.queries.length
    ? [
        rowsTable(g.window.queries, "Search", (k) => k, `What people typed into Google before the site appeared, ${bentoFiltersNoun(c.f)}. Google leaves out rare searches.`),
      ]
    : [noResults(c)];
  return { id: "searchQueries", title, subtitle: subtitle(g.asOfMs), panes: [{ label: "", blocks }] };
}

export function searchPages(c: BentoCtx): BentoWidgetData {
  const title = "Top pages in search";
  const g = gscWindow(c, "searchPages", title);
  if (g.blocked) return g.blocked;
  const blocks: BentoBlock[] = g.window.pages.length
    ? [rowsTable(g.window.pages, "Page", (k) => k, `The pages Google showed, ${bentoFiltersNoun(c.f)}.`)]
    : [noResults(c)];
  return { id: "searchPages", title, subtitle: subtitle(g.asOfMs), panes: [{ label: "", blocks }] };
}

function countryLabel(key: string): string {
  const two = gscCountryCode(key);
  return (two && countryInfo(two)?.name) || key.toUpperCase();
}

function wherePane(window: GscWindow, c: BentoCtx, which: "countries" | "devices"): BentoBlock[] {
  const rows = which === "countries" ? window.countries : window.devices;
  if (!rows.length) return [noResults(c)];
  return [
    rowsTable(rows, which === "countries" ? "Country" : "Device", which === "countries" ? countryLabel : gscDeviceLabel, `Where the searchers were, ${bentoFiltersNoun(c.f)}.`),
  ];
}

export function searchWhere(c: BentoCtx): BentoWidgetData {
  const title = "Search by country & device";
  const g = gscWindow(c, "searchWhere", title);
  if (g.blocked) return g.blocked;
  return {
    id: "searchWhere",
    title,
    subtitle: subtitle(g.asOfMs),
    panes: [
      { label: "Countries", blocks: wherePane(g.window, c, "countries") },
      { label: "Devices", blocks: wherePane(g.window, c, "devices") },
    ],
  };
}

// ---------------------------------------------------------------- indexing

export const GSC_INDEX_CHECKING_NOTE = "Checking each page with Google now. This takes a minute; the figures show on the next refresh.";

/** Which sitemap pages Google has indexed. Not tied to the range buttons:
 *  it is the state now, checked once a day. */
export function searchIndex(c: BentoCtx): BentoWidgetData {
  const id = "searchIndex";
  const title = "Pages Google has indexed";
  const g = c.inputs.gscIndex;
  if (!g || (g as { state?: string }).state === "not-set-up") return blockedWidget(id, title, GSC_NOTE);
  if (g.state === "checking") return blockedWidget(id, title, GSC_INDEX_CHECKING_NOTE);
  if (g.state !== "ok") return unreadableWidget(id, title);
  const s = summariseIndex(g.data.pages);
  const sub = `From Google Search Console · checked ${formatClinicDateShort(g.data.asOfMs)}, ${formatClinicTime(g.data.asOfMs)} IST`;
  if (s.total === 0) {
    return { id, title, subtitle: sub, panes: [{ label: "", blocks: [{ k: "note", text: "The sitemap lists no pages to check." }] }] };
  }
  const chips = [
    ...(s.notIndexed ? [{ text: `${countText(s.notIndexed)} not indexed`, tone: "rose" as const }] : []),
    ...(s.unchecked ? [{ text: `${countText(s.unchecked)} couldn't be checked`, tone: "slate" as const }] : []),
  ];
  const stateWord = { indexed: "Yes", "not-indexed": "No", unchecked: "Couldn't check" } as const;
  return {
    id,
    title,
    subtitle: sub,
    panes: [
      {
        label: "",
        blocks: [
          { k: "big", value: `${countText(s.indexed)} of ${countText(s.total - s.unchecked)}`, label: "sitemap pages are in Google's index", size: "lg", chips },
          {
            k: "table",
            columns: ["Page", "Indexed", "Google's status", "Last crawled"],
            rows: s.sorted.map((p) => [p.path, stateWord[p.state], p.coverage ?? "-", p.lastCrawlMs === null ? "-" : formatClinicDateShort(p.lastCrawlMs)]),
            caption: "Each page in the sitemap, as Google's URL Inspection reports it.",
          },
          {
            k: "note",
            text: "Checked once a day, not tied to the range buttons. Only the sitemap's pages are asked about, so Search Console's own Pages report can count a few more.",
          },
        ],
      },
    ],
  };
}
