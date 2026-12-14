import { describe, expect, it } from "vitest";
import {
  FAQ_TOPICS,
  faqTopicOf,
  groupFaqsByTopic,
  guessFaqTopic,
  isFaqTopic,
  parseFaqTopicInput,
} from "./faqTopics";
import { defaultFaqs } from "./faqDefaults";
import { homeVisitCoverageFaq } from "./faqLiveFacts";

// The questions published on the site (scripts/faq-refresh-2026-11.sql), with
// the heading each should land under before anyone tags a row.
const PUBLISHED: [string, string][] = [
  ["What physiotherapy services do you offer?", "getting-started"],
  ["What problems can physiotherapy help with?", "getting-started"],
  ["How does online physiotherapy work?", "getting-started"],
  ["Is online physiotherapy right for everyone?", "getting-started"],
  ["Can older parents or children have sessions?", "getting-started"],
  ["Who are your physiotherapists?", "getting-started"],
  ["Is this for emergencies?", "getting-started"],
  ["How do I book a session?", "booking"],
  ["Can I book for my mother, father or someone else in my family?", "booking"],
  ["Can I choose my physiotherapist or language?", "booking"],
  ["Can I book from outside India?", "booking"],
  ["My hospital referred me. What do I do?", "getting-started"],
  ["Do I need medical reports or a doctor's note to book?", "booking"],
  ["What happens in my first session?", "getting-started"],
  ["How do I get ready for a video session?", "video"],
  ["Do I need to install an app?", "video"],
  ["How do I join my video session?", "video"],
  ["What if my internet drops during the call?", "video"],
  ["How long is a session?", "video"],
  ["How do I book a home visit?", "home-visits"],
  ["What if you don't do home visits where I live?", "home-visits"],
  ["How do I get ready for a home visit?", "home-visits"],
  ["How much does it cost?", "payments"],
  ["How do I pay?", "payments"],
  ["Can I get a receipt for insurance or my employer?", "payments"],
  ["Can I use a promo code or get a free session?", "payments"],
  ["Can I pay later or pay in cash?", "payments"],
  ["I paid, but my booking isn't confirmed. What should I do?", "payments"],
  ["How do I buy a treatment programme?", "programmes"],
  ["How do I book the sessions in my programme?", "programmes"],
  ["How many sessions will I need?", "programmes"],
  ["Do I have to do exercises between sessions?", "programmes"],
  ["How do I cancel, and will I get a refund?", "payments"],
  ["Can I change my time or my physiotherapist?", "booking"],
  ["Where do I see my health information and plan?", "your-data"],
  ["Who can see my medical information?", "your-data"],
  ["Can I close my account?", "your-data"],
  ["Can I invite someone and get a reward?", "payments"],
  ["How do I give feedback or get help?", "getting-started"],
];

describe("guessFaqTopic", () => {
  it.each(PUBLISHED)("%s -> %s", (question, topic) => {
    expect(guessFaqTopic(question)).toBe(topic);
  });

  it("files every shipped fallback answer somewhere other than the catch-all where it has a home", () => {
    const topics = defaultFaqs({ leadTimeHours: 12, refundHours: 24 }).map((f) => guessFaqTopic(f.question));
    expect(topics).toEqual([
      "getting-started", // What happens in a session?
      "video",
      "payments",
      "booking",
      "booking", // How soon can I be seen?
      "your-data", // Who sees the scans and reports I upload?
      "home-visits", // What if I need hands-on treatment?
    ]);
  });

  it("puts the live coverage answer under Home visits", () => {
    const faq = homeVisitCoverageFaq(["Chennai"]);
    expect(faq && guessFaqTopic(faq.question)).toBe("home-visits");
  });

  it("falls back to Getting started for a question with no clue in it", () => {
    expect(guessFaqTopic("Why should I trust you?")).toBe("getting-started");
  });
});

describe("faqTopicOf", () => {
  it("uses the admin's topic over the guess", () => {
    expect(faqTopicOf({ question: "How do I pay?", topic: "booking" })).toBe("booking");
  });

  it("guesses when the topic is missing, null or not one the page knows", () => {
    expect(faqTopicOf({ question: "How do I pay?" })).toBe("payments");
    expect(faqTopicOf({ question: "How do I pay?", topic: null })).toBe("payments");
    expect(faqTopicOf({ question: "How do I pay?", topic: "billing" })).toBe("payments");
  });
});

describe("groupFaqsByTopic", () => {
  it("keeps topic order, keeps each row's own order, and drops empty headings", () => {
    const rows = [
      { id: "a", question: "How do I pay?" },
      { id: "b", question: "What happens in my first session?" },
      { id: "c", question: "Can I get a receipt for insurance or my employer?" },
      { id: "d", question: "Anything", topic: "your-data" },
    ];
    const groups = groupFaqsByTopic(rows);
    expect(groups.map((g) => g.topic)).toEqual(["getting-started", "payments", "your-data"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual(["a", "c"]);
    expect(groups[1].label).toBe("Payments & refunds");
  });

  it("returns nothing for no rows", () => {
    expect(groupFaqsByTopic([])).toEqual([]);
  });

  it("covers all seven headings on the published set", () => {
    const groups = groupFaqsByTopic(PUBLISHED.map(([question]) => ({ question })));
    expect(groups.map((g) => g.topic)).toEqual(FAQ_TOPICS.map((t) => t.key));
  });
});

describe("parseFaqTopicInput", () => {
  it("reads a known key, blank as automatic, absent as unchanged", () => {
    expect(parseFaqTopicInput("video")).toEqual({ ok: true, topic: "video" });
    expect(parseFaqTopicInput("")).toEqual({ ok: true, topic: null });
    expect(parseFaqTopicInput(null)).toEqual({ ok: true, topic: null });
    expect(parseFaqTopicInput(undefined)).toEqual({ ok: true, topic: undefined });
  });

  it("refuses anything else", () => {
    expect(parseFaqTopicInput("billing")).toEqual({ ok: false });
    expect(parseFaqTopicInput(3)).toEqual({ ok: false });
    expect(isFaqTopic("Getting started")).toBe(false);
  });
});
