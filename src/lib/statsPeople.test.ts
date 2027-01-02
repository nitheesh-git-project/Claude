import { describe, expect, it } from "vitest";
import { parseBentoFilters } from "./statsBento";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import { buildRegistrations, buildToday, buildVisitors, PEOPLE_ROWS, periodText, visitFacts, visitFunnel, visitorNumber } from "./statsPeople";

const MIN = 60_000;
const DAY = 86_400_000;
// 10 Dec 2026, 14:46 IST.
const NOW = Date.parse("2026-12-10T09:16:00Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * MIN).toISOString();

type Row = Record<string, unknown>;
const page = (minutesAgo: number, p = "/") => ({ t: NOW - minutesAgo * MIN, k: "page", p });
const step = (minutesAgo: number, k: string, w?: string) => ({ t: NOW - minutesAgo * MIN, k, w });
const visit = (id: string | null, from: number, last: number, more: Row = {}): Row => ({ visitor_id: id, user_id: null, started_at: at(from), last_at: at(last), steps: id ? [page(from)] : [], country: "IN", city: "Mysuru", device: "Android phone", source: "whatsapp", ...more });
const person = (id: string, role: string, full_name: string, created: number, more: Row = {}): Row => ({ id, role, full_name, organization_name: null, created_at: at(created), approved: true, active: true, deleted_at: null, ...more });
const appt = (id: string, patient: string, created: number, more: Row = {}): Row => ({ id, patient_id: patient, created_at: at(created), slot_time: at(-60), status: "confirmed", payment_status: "paid", visit_mode: "online", category_id: "c1", amount_due_paise: 0, ...more });
const pay = (patient: string, appointment: string, when: number, paise: number): Row => ({ purpose: "consultation", status: "captured", amount_paise: paise, captured_amount_paise: paise, refunded_paise: 0, target_appointment_id: appointment, patient_id: patient, created_at: at(when + 1), captured_at: at(when) });

function ctx(rows: Row, query: Record<string, string> = { range: "today" }, names = false): BentoCtx {
  const base: Row = { nowMs: NOW, ga: { state: "not-set-up" }, categories: [{ id: "c1", title: "Knee pain" }], ...rows };
  const inputs = new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : []) }) as unknown as BentoInputs;
  return { inputs, f: parseBentoFilters((k) => query[k], NOW), nowMs: NOW, names };
}

// Asha came from WhatsApp, registered, booked and paid, all in one visit.
const ASHA = {
  profiles: [person("p1", "patient", "Asha Ramanathan", 50)],
  appointments: [appt("a1", "p1", 45)],
  payments: [pay("p1", "a1", 44, 49_900)],
  visits: [visit("v-asha", 60, 40, { user_id: "p1", steps: [page(60), page(55, "/book"), step(46, "checkout", "video"), step(44, "booked", "video")] })],
};

describe("the list of visitors", () => {
  it("tells one visit whole: who, from where, when, what they did and how it ended", () => {
    const v = buildVisitors(ctx(ASHA))!;
    expect(v.rows).toHaveLength(1);
    const row = v.rows[0];
    expect(row).toMatchObject({ who: "A••• R•••", sub: "Patient · first visit", time: "1:46 pm", place: "Mysuru, India", device: "Android phone", source: "WhatsApp link", stayed: "20 minutes", result: { text: "Paid ₹499", tone: "good" } });
    // Told by the clinic's own record, "booked" is not said twice.
    expect(row.steps.map((x) => x.text)).toEqual(["Opened Home", "Opened Book a session", "Registered as a patient", "Went to pay", "Started booking: Knee pain, video session", "Paid ₹499 for Knee pain, video session"]);
    expect(row.last).toBe("Paid ₹499 for Knee pain, video session");
    expect(row.tags).toEqual(expect.arrayContaining(["registered", "paid", "first"]));
  });

  it("gives somebody who is not signed in a number, the same one each time, never their id", () => {
    const v = buildVisitors(ctx({ visits: [visit("7f3c-secret", 300, 299), visit("7f3c-secret", 20, 2)] }))!;
    expect(v.rows.map((r) => r.who)).toEqual([`Visitor ${visitorNumber("7f3c-secret")}`, `Visitor ${visitorNumber("7f3c-secret")}`]);
    expect(v.rows.map((r) => r.sub)).toEqual(["Not registered · came before", "Not registered · first visit"]);
    expect(v.rows[0].tags).toContain("here");
    expect(JSON.stringify(v)).not.toContain("7f3c");
  });

  it("masks names on the server unless an admin is showing them", () => {
    for (const build of [buildVisitors, buildRegistrations, buildToday]) {
      expect(JSON.stringify(build(ctx(ASHA)))).not.toMatch(/Asha|Ramanathan|"p1"/);
      expect(JSON.stringify(build(ctx(ASHA, { range: "today" }, true)))).toContain("Asha Ramanathan");
    }
  });

  it("counts people who refused, and never gives them a row", () => {
    const v = buildVisitors(ctx({ visits: [visit("a", 30, 29), visit(null, 20, 20, { country: null, city: null }), visit(null, 10, 10)] }))!;
    expect(v).toMatchObject({ total: 3, notFollowed: 2, followed: 1 });
    expect(v.rows).toHaveLength(1);
  });

  it("says who went to pay and did not, with or without a booking on record", () => {
    const tried = visit("b", 30, 25, { steps: [page(30), step(27, "checkout", "video"), step(25, "pay-closed", "video")] });
    const held = { profiles: [person("p2", "patient", "Ravi Kumar", 5000)], appointments: [appt("a2", "p2", 28, { status: "requested", payment_status: "unpaid", amount_due_paise: 49_900 })], visits: [visit("c", 30, 25, { user_id: "p2" })] };
    for (const rows of [{ visits: [tried] }, held]) {
      const row = buildVisitors(ctx(rows))!.rows[0];
      expect(row.result).toEqual({ text: "Didn't pay", tone: "bad" });
      expect(row.tags).toContain("unpaid");
    }
  });

  it("tells a booking under one visit only, the one it was made in", () => {
    const rows = { ...ASHA, visits: [...ASHA.visits, visit("v-asha", 9, 4, { user_id: "p1" })] };
    const v = buildVisitors(ctx(rows))!;
    expect(v.rows.map((r) => r.result.text)).toEqual(["Used account", "Paid ₹499"]);
  });

  it("sends the newest two hundred at most and says how many there were", () => {
    const visits = Array.from({ length: PEOPLE_ROWS + 30 }, (_, i) => visit(`v${i}`, i + 10, i + 10));
    const v = buildVisitors(ctx({ visits }, { range: "7d" }))!;
    expect(v.rows).toHaveLength(PEOPLE_ROWS);
    expect(v.followed).toBe(PEOPLE_ROWS + 30);
  });

  it("is unknown, never empty, when a source could not be read", () => {
    for (const k of ["visits", "profiles", "appointments", "payments", "activity", "categories"]) expect(buildVisitors(ctx({ ...ASHA, [k]: null })), k).toBeNull();
    for (const k of ["visits", "profiles", "appointments", "payments", "activity", "categories"]) expect(buildRegistrations(ctx({ ...ASHA, [k]: null })), k).toBeNull();
  });
});

describe("from a visit to a payment", () => {
  it("never has a later step larger than the one before", () => {
    const visits = [
      ...ASHA.visits,
      visit("b", 30, 30),
      visit("c", 30, 30, { steps: [page(30, "/book")] }),
      visit("d", 30, 30, { steps: [step(30, "pay-closed", "home")] }),
    ];
    const c = ctx({ ...ASHA, visits });
    const b = { fromMs: NOW - DAY, toMs: NOW };
    expect(visitFunnel(visitFacts(c)!, b, { mode: "all", country: "all" })).toEqual({ visited: 4, opened: 3, started: 2, paid: 1 });
    expect(visitFunnel(visitFacts(c)!, b, { mode: "home", country: "all" })).toMatchObject({ started: 1, paid: 0 });
  });
});

describe("the list of registrations", () => {
  it("says what came next from the payment first, so it never contradicts the status", () => {
    const r = buildRegistrations(ctx(ASHA))!;
    expect(r.rows[0]).toMatchObject({ who: "A••• R•••", as: "Patient", place: "Mysuru, India", source: "WhatsApp link", status: { text: "Paid" } });
    expect(r.rows[0].next).toBe("Paid ₹499 for Knee pain, video session, 2:02 pm");
    expect(buildRegistrations(ctx({ ...ASHA, payments: [] }))!.rows[0].next).toContain("Started booking: Knee pain");
  });

  it("lists patients, therapists and hospitals, newest first, and leaves staff out", () => {
    const profiles = [person("p1", "patient", "Asha R", 50), person("t1", "therapist", "Kiran V", 20, { approved: false }), person("h1", "hospital", "", 30, { organization_name: "Sunrise Hospital" }), person("x", "admin", "Boss", 10), person("old", "patient", "Old One", 5000)];
    const r = buildRegistrations(ctx({ profiles }))!;
    expect(r.rows.map((x) => x.as)).toEqual(["Therapist", "Hospital", "Patient"]);
    expect(r.byRole).toEqual({ patient: 1, therapist: 1, hospital: 1 });
    expect(r.rows[0].status.text).toBe("Needs approval");
    expect(r.rows[2]).toMatchObject({ next: "Nothing yet", place: "Not known", status: { text: "Not booked" } });
  });
});

describe("today", () => {
  it("is today whatever range the page is on", () => {
    const t = buildToday(ctx(ASHA, { range: "90d" }));
    expect(t.tiles.map((x) => [x.key, x.value])).toEqual([["visits", "1"], ["registered", "1"], ["paid", "₹499"], ["here", "0"]]);
  });
});

describe("the dates a screen covers", () => {
  const text = (query: Record<string, string>) => periodText(parseBentoFilters((k) => query[k], NOW), NOW);
  it("are written out, with the time it is up to", () => {
    expect(text({ range: "today" })).toBe("Thu 10 Dec 2026, up to 2:46 pm");
    expect(text({ range: "yesterday" })).toBe("Wed 9 Dec 2026");
    expect(text({ range: "7d" })).toBe("4 Dec to 10 Dec 2026, up to 2:46 pm");
  });
});
