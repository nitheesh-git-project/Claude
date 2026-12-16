// The headings /faq sorts its questions under.
//
// Forty-odd questions in one list read as a wall: a visitor with a payment
// question scrolled past every booking and video answer to find it. Each
// question now sits under one topic. An admin picks it in Catalog -> FAQ;
// a row with no topic (every row written before the column existed, or a
// database that does not have the column yet) is placed by the words in its
// question, so the page is grouped from the first deploy and nobody has to
// tag forty rows before it looks right. A topic the admin chose always wins
// over the guess.
//
// Dependency-free so the guess is unit-tested against the real questions.

export const FAQ_TOPICS = [
  { key: "getting-started", label: "Getting started", icon: "fa-seedling" },
  { key: "booking", label: "Booking", icon: "fa-calendar-check" },
  { key: "video", label: "Video sessions", icon: "fa-video" },
  { key: "home-visits", label: "Home visits", icon: "fa-house-medical" },
  { key: "payments", label: "Payments & refunds", icon: "fa-indian-rupee-sign" },
  { key: "programmes", label: "Programmes", icon: "fa-list-check" },
  { key: "your-data", label: "Your data", icon: "fa-shield-halved" },
] as const;

export type FaqTopic = (typeof FAQ_TOPICS)[number]["key"];

const TOPIC_KEYS: ReadonlySet<string> = new Set(FAQ_TOPICS.map((t) => t.key));

export function isFaqTopic(value: unknown): value is FaqTopic {
  return typeof value === "string" && TOPIC_KEYS.has(value);
}

export function faqTopicLabel(topic: FaqTopic): string {
  return FAQ_TOPICS.find((t) => t.key === topic)?.label ?? topic;
}

// First match wins, so the order matters: "How much does a home visit cost?"
// is a home-visit question before it is a payment one, and "How do I book the
// sessions in my programme?" belongs with programmes, not booking. Only the
// question is read; answers mention booking and paying in passing too often.
const GUESSES: [FaqTopic, RegExp][] = [
  ["home-visits", /\bhome[- ]visits?\b|\bin[- ]home\b|hands-on/],
  ["video", /\bvideo\b|\bapp\b|internet|\bthe call\b|how long is a session/],
  ["payments", /\bcost|\bpay|\bpaid\b|refund|receipt|insurance|promo|free session|reward|\bprice|\bfees?\b/],
  ["programmes", /programme|\bprogram\b|package|how many sessions|exercises/],
  ["your-data", /information|\baccount\b|privacy|\bdata\b|scans|reports i upload|who (sees|can see)/],
  ["booking", /\bbook|cancel|reschedul|change my time|choose my|outside india|appointment|how soon/],
];

/** The topic a question's own words point to; "Getting started" otherwise. */
export function guessFaqTopic(question: string): FaqTopic {
  const q = question.toLowerCase();
  for (const [topic, pattern] of GUESSES) {
    if (pattern.test(q)) return topic;
  }
  return "getting-started";
}

/** The admin's choice when it is a topic this page knows, else the guess. */
export function faqTopicOf(row: { question: string; topic?: string | null }): FaqTopic {
  return isFaqTopic(row.topic) ? row.topic : guessFaqTopic(row.question);
}

export type FaqTopicGroup<T> = {
  topic: FaqTopic;
  label: string;
  icon: string;
  rows: T[];
};

/**
 * The rows under their headings, headings in FAQ_TOPICS order and rows in
 * the order they came (the admin's display order). A heading with no rows
 * is left out rather than shown empty.
 */
export function groupFaqsByTopic<T extends { question: string; topic?: string | null }>(
  rows: T[]
): FaqTopicGroup<T>[] {
  const byTopic = new Map<FaqTopic, T[]>();
  for (const row of rows) {
    const topic = faqTopicOf(row);
    const list = byTopic.get(topic);
    if (list) list.push(row);
    else byTopic.set(topic, [row]);
  }
  return FAQ_TOPICS.filter((t) => byTopic.has(t.key)).map((t) => ({
    topic: t.key,
    label: t.label,
    icon: t.icon,
    rows: byTopic.get(t.key)!,
  }));
}

/**
 * What the admin form posts for a topic: a known key, or "" / null for
 * "let the page decide". Anything else is refused (undefined means "not
 * sent", which an update leaves alone).
 */
export function parseFaqTopicInput(
  value: unknown
): { ok: true; topic: FaqTopic | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, topic: undefined };
  if (value === null || value === "") return { ok: true, topic: null };
  if (isFaqTopic(value)) return { ok: true, topic: value };
  return { ok: false };
}

/**
 * Said beside a saved question whose topic could not be stored: the column is
 * newer than the table, and a database it has not reached yet still takes the
 * question (placed by its own words on /faq).
 */
export const FAQ_TOPIC_NOT_SAVED =
  "Saved, but the topic was not: this database does not have FAQ topics yet. The question is placed by its own words until it does.";
