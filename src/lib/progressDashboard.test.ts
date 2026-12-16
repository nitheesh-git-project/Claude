import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DASHBOARD_REVIEWS, progressDashboards } from "@/lib/progressDashboard";
import { SHOWCASE_PROFILES, enabledShowcaseProfiles, formatMeterValue } from "@/lib/healthProfileShowcase";

const all = progressDashboards(SHOWCASE_PROFILES);
const byKind = Object.fromEntries(all.map((d) => [d.specialty, d]));

describe("progressDashboards", () => {
  it("draws one dashboard per kind of care offered, in the showcase's order", () => {
    expect(progressDashboards(enabledShowcaseProfiles([])).map((d) => d.specialty)).toEqual(["ortho"]);
    expect(progressDashboards(enabledShowcaseProfiles(["neuro", "pediatrics"])).map((d) => d.specialty)).toEqual([
      "ortho",
      "neuro",
      "pediatrics",
    ]);
    expect(all.map((d) => d.specialty)).toEqual(SHOWCASE_PROFILES.map((p) => p.specialty));
  });

  it.each(SHOWCASE_PROFILES.map((p) => [p.specialty, p] as const))(
    "%s: the headline runs from the showcase's first figure to its latest",
    (kind, profile) => {
      const d = byKind[kind];
      expect(d.headline.metric).toBe(profile.headline.metric);
      expect(d.headline.values).toHaveLength(DASHBOARD_REVIEWS.length);
      expect(formatMeterValue(profile.meter, d.headline.values[0])).toBe(profile.headline.from);
      expect(formatMeterValue(profile.meter, d.headline.values[3])).toBe(profile.headline.to);
      expect(d.headline.lowerIsBetter).toBe(profile.meter.lowerIsBetter);
    }
  );

  it("reads every measure from the sample records, one reading per review", () => {
    expect(byKind.ortho.headline.printed).toEqual(["7", "6", "4.5", "3"]);
    expect(byKind.ortho.measures.map((m) => m.values)).toEqual([
      ["88", "98", "106", "114"],
      ["-8", "-5", "-2", "0"],
      ["58", "66", "72", "78"],
    ]);
    expect(byKind.neuro.headline.printed).toEqual(["2", "2", "3", "4"]);
    expect(byKind.neuro.measures.map((m) => m.values[3])).toEqual(["42", "18.5", "0.36"]);
    expect(byKind.pediatrics.headline.printed).toEqual(["1", "2", "3", "4"]);
    expect(byKind.pediatrics.measures[1].values).toEqual(["Not yet", "Not yet", "Starting", "Yes"]);
    expect(byKind.pediatrics.measures[2].values[0]).toBe("10");
    expect(byKind.geriatric.headline.values).toEqual([0, 0, 2, 3]);
    expect(byKind.cardiopulmonary.headline.printed).toEqual(["285", "318", "346", "372"]);
    for (const d of all) {
      for (const m of d.measures) {
        expect(m.values).toHaveLength(4);
        expect(m.fills.every((f) => f >= 0 && f <= 1)).toBe(true);
      }
    }
  });

  it("says where the first visit stood, then the change since it", () => {
    expect(byKind.ortho.headline.changes).toEqual([
      "Where you start",
      "1 points lower than your first visit",
      "2.5 points lower than your first visit",
      "4 points lower than your first visit",
    ]);
    expect(byKind.neuro.headline.changes[1]).toBe("Same as your first visit");
  });

  it("marks each milestone reached only from the review it was reached at", () => {
    for (const d of all) {
      for (const m of d.milestones) {
        const firstReached = m.statuses.indexOf("reached");
        if (firstReached >= 0) expect(m.statuses.slice(firstReached).every((s) => s === "reached")).toBe(true);
      }
      // By the latest review at least one milestone is reached, and none is
      // reached at the first visit.
      expect(d.milestones.some((m) => m.statuses[3] === "reached")).toBe(true);
      expect(d.milestones.every((m) => m.statuses[0] !== "reached")).toBe(true);
    }
    expect(byKind.ortho.milestones.map((m) => m.statuses[3])).toEqual(["reached", "working", "planned", "planned"]);
    expect(byKind.ortho.milestones.map((m) => m.statuses[0])).toEqual(["working", "planned", "planned", "planned"]);
  });

  it("carries a goal, a summary for every review and an exercise plan", () => {
    for (const d of all) {
      expect(d.goal.length).toBeGreaterThan(10);
      expect(d.summaries).toHaveLength(4);
      expect(d.plan.length).toBeGreaterThan(0);
    }
  });

  it("never promises a result, and keeps figures out of the made-up summaries", () => {
    const words = all.flatMap((d) => [...d.summaries, ...d.plan, d.headline.hint, ...d.measures.map((m) => m.note)]).join(" ");
    expect(words).not.toMatch(/\b(cure|guarantee|pain-free|will be|promise)\b/i);
    // A summary is sample prose: a figure in it would have to be kept in step
    // with the sample records by hand.
    for (const d of all) for (const s of d.summaries) expect(s.replace(/10 (m|seconds|minutes)/g, "")).not.toMatch(/\d/);
  });
});

describe("the home page's progress card", () => {
  const card = readFileSync("src/components/home/mix/ProgressCard.tsx", "utf8");
  const deck = readFileSync("src/components/home/mix/ProgressDashboardDeck.tsx", "utf8");

  it("is the dashboard deck, labelled as a sample beside every dashboard", () => {
    expect(card).toContain("progressDashboards(profiles)");
    expect(card).toContain("<ProgressDashboardDeck");
    expect(deck).toContain("SAMPLE_NOTE");
  });

  it("never moves on its own: no interval, and timers only from the Play button", () => {
    expect(deck).not.toMatch(/setInterval/);
    const timers = deck.match(/setTimeout\(/g) ?? [];
    expect(timers.length).toBe(1);
    expect(deck).toMatch(/function playReviews\(\)[\s\S]*setTimeout\(/);
  });
});
