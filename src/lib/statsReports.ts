// The stats page's Reports: every question it can answer, in groups, each
// opening one card full width with its graph and the list behind it. A
// report is a card of the page under the words of the question; some of them
// are on another screen as well, and it is the same card there, so a report
// can never disagree with the Dashboard.

import { isBentoWidgetId, type BentoWidgetId } from "./statsBento";

export type StatsReport = { id: BentoWidgetId; title: string; what: string };

export const STATS_REPORTS: { group: string; items: StatsReport[] }[] = [
  {
    group: "Sales",
    items: [
      { id: "anSales", title: "Total sales by day", what: "Money that arrived, less discounts and refunds" },
      { id: "anBreakdown", title: "How the total adds up", what: "Sales, discounts and refunds, line by line" },
      { id: "anGross", title: "Sales before discounts", what: "What was sold, before anything came off" },
      { id: "anByType", title: "Sales by type", what: "Video sessions, home visits and programmes" },
      { id: "anByCondition", title: "Sales by condition", what: "Which conditions bring the money in" },
      { id: "anAverage", title: "Average payment by day", what: "What one payment brings in" },
      { id: "anPromo", title: "Sales by promo code", what: "Which codes were used, and what they cost" },
      { id: "anConversion", title: "How many finish paying", what: "Of everyone who went to pay" },
    ],
  },
  {
    group: "Where visitors come from",
    items: [
      { id: "anVisits", title: "Visits by day", what: "How many visits each day" },
      { id: "locations", title: "Visits by city", what: "City and country of each visit" },
      { id: "anPlaces", title: "Visits by country", what: "India and everywhere else" },
      { id: "sources", title: "Visits by source", what: "How they found you" },
      { id: "anDevices", title: "Visits by device", what: "Phone, tablet or computer" },
    ],
  },
  {
    group: "What visitors do",
    items: [
      { id: "anFunnel", title: "From visit to payment", what: "Where people stop, and how many" },
      { id: "anLanding", title: "Visits by first page", what: "The page they landed on" },
    ],
  },
  {
    group: "People",
    items: [
      { id: "regByDay", title: "Registrations by day", what: "New patients, therapists and hospitals" },
      { id: "anReturning", title: "New and returning patients", what: "Who paid for the first time, and who came back" },
      { id: "anCohorts", title: "Patients who came back", what: "Month by month, after their first payment" },
    ],
  },
  {
    group: "Sessions",
    items: [
      { id: "anCompleted", title: "Sessions completed by day", what: "Done with patients, no-shows left out" },
      { id: "sessByCondition", title: "Sessions by condition", what: "What patients came for" },
    ],
  },
  {
    group: "Google search",
    items: [
      { id: "searchOverview", title: "Google search performance", what: "How often the site was shown, and opened" },
      { id: "searchQueries", title: "Top search queries", what: "The words people typed" },
      { id: "searchPages", title: "Top pages in search", what: "Which pages Google sends people to" },
      { id: "searchWhere", title: "Search by country and device", what: "Where they searched from, and on what" },
      { id: "searchIndex", title: "Pages Google has indexed", what: "What can be found at all" },
    ],
  },
];

/** The report an address names (`?s=reports&r=anSales`), or null for the list. */
export function parseStatsReport(value: unknown): StatsReport | null {
  if (!isBentoWidgetId(value)) return null;
  return STATS_REPORTS.flatMap((g) => g.items).find((x) => x.id === value) ?? null;
}
