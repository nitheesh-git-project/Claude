import { describe, expect, it } from "vitest";
import type { BSiteVisit, BentoInputs } from "./statsBentoInputs";
import { seenSince, visitCounts, visitRecordStart, visitSourceNote, visitsIn, visitsKnownFrom } from "./statsVisits";

const MIN = 60_000;
const DAY = 86_400_000;
// 10 Dec 2026, 14:46 IST; its clinic day began at 18:30 UTC the evening before.
const NOW = Date.parse("2026-12-10T09:16:00Z");
const TODAY = Date.parse("2026-12-09T18:30:00Z");
const at = (t: number) => new Date(t).toISOString();
const visit = (id: string | null, t: number, more: Partial<BSiteVisit> = {}): BSiteVisit => ({ visitor_id: id, user_id: null, started_at: at(t), last_at: at(t), steps: [], country: "IN", city: null, device: null, source: null, ...more });
const ga = (...days: [string, number][]) => ({ state: "ok", data: { daily: days.map(([date, sessions]) => ({ date, sessions, device: "mobile" })) } }) as unknown as BentoInputs["ga"];
const off = { state: "not-set-up" } as BentoInputs["ga"];
const today = { fromMs: TODAY, toMs: TODAY + DAY };
const all = { fromMs: 0, toMs: NOW + 1 };

describe("counting visits one way", () => {
  it("counts a refused visit as well as a followed one", () => {
    expect(visitsIn(visitCounts({ visits: [visit("a", NOW), visit(null, NOW - MIN)], ga: off }, true)!, today)).toBe(2);
  });

  it("lets Google fill the days before the record began, and never adds the two up for one day", () => {
    const visits = [visit("a", TODAY - DAY + MIN), visit("b", TODAY + MIN)];
    const counts = visitCounts({ visits, ga: ga(["2026-12-08", 30], ["2026-12-09", 12], ["2026-12-10", 50]) }, true)!;
    expect(visitsIn(counts, { fromMs: TODAY - 2 * DAY, toMs: TODAY - DAY })).toBe(30);
    // The day it began was part over: the larger.
    expect(visitsIn(counts, { fromMs: TODAY - DAY, toMs: TODAY })).toBe(12);
    // From the next day on it is the site's own, whatever Google says.
    expect(visitsIn(counts, today)).toBe(1);
  });

  it("uses the site's own only for a stretch of hours, and for one country", () => {
    const i = { visits: [visit("a", NOW), visit("b", NOW, { country: "AE" }), visit(null, NOW, { country: null })], ga: ga(["2026-12-01", 9]) };
    expect(visitsIn(visitCounts(i, false)!, all)).toBe(3);
    expect(visitsIn(visitCounts(i, true, "india")!, all)).toBe(1);
    expect(visitsIn(visitCounts(i, true)!, all)).toBe(12);
  });

  it("is unknown, never zero, when the record could not be read", () => {
    expect(visitCounts({ visits: null, ga: ga(["2026-12-10", 9]) }, true)).toBeNull();
    expect(visitSourceNote({ visits: null, ga: off }, 0)).toBeNull();
  });

  it("says from which day the figures are the site's own", () => {
    const visits = [visit("a", TODAY + MIN), visit("b", TODAY - DAY)];
    expect(visitRecordStart(visits)).toBe(TODAY - DAY);
    expect(visitSourceNote({ visits, ga: off }, TODAY - DAY)).toBeNull();
    expect(visitSourceNote({ visits, ga: off }, 0)).toBe("Counted by the site since 9 Dec 2026. Earlier days are not known.");
    expect(visitSourceNote({ visits, ga: ga(["2026-12-01", 1]) }, 0)).toContain("Earlier days come from Google Analytics");
    // Nothing is compared with a day nobody counted in full.
    expect(visitsKnownFrom({ visits, ga: off })).toBe(TODAY);
    expect(visitsKnownFrom({ visits: [], ga: off })).toBe(Infinity);
  });
});

describe("who is here now", () => {
  const since = NOW - 5 * MIN;
  it("counts a browser once, however many records saw it, and a signed-in one as its person", () => {
    const seen = seenSince(
      {
        visits: [visit("a", NOW - 20 * MIN, { last_at: at(NOW - MIN) }), visit("b", NOW - MIN, { user_id: "p1" }), visit("c", NOW - 20 * MIN), visit(null, NOW)],
        cookies: [{ visitor_id: "a", created_at: at(NOW - MIN) }, { visitor_id: "b", created_at: at(NOW - MIN) }],
        activity: [{ actor_id: "p1", actor_role: "patient", created_at: at(NOW) }, { actor_id: "sweep", actor_role: "system", created_at: at(NOW) }],
      },
      since
    );
    expect(seen).toEqual({ all: 2, publicNow: 1, signedIn: 1 });
  });

  it("is unknown when any of the three could not be read", () => {
    for (const k of ["visits", "cookies", "activity"]) expect(seenSince({ visits: [], cookies: [], activity: [], [k]: null }, since), k).toBeNull();
  });
});
