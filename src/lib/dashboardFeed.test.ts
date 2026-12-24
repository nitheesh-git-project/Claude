import { describe, it, expect } from "vitest";
import {
  buildHospitalFeed,
  buildPatientFeed,
  homeExercisesFeedItem,
  buildAdminFeed,
  queueRollup,
  sortFeed,
  countNeedsYou,
  type FeedItem,
} from "@/lib/dashboardFeed";
import { sectionsForScope } from "@/lib/adminScope";
import { ADMIN_ACTIVITY_LABELS } from "@/lib/adminActivityLog";

function item(id: string, at: string, needsYou = false): FeedItem {
  return { id, at, icon: "fa-circle", tone: "info", title: id, needsYou };
}

describe("sortFeed", () => {
  it("pins what is waiting on the viewer above what is merely recent", () => {
    // The case that exposed this: a programme paid for a month ago with
    // sessions still unbooked dates from the payment, so sorting purely by
    // date sank it further the longer it went unanswered.
    const sorted = sortFeed([
      item("recent-news", "2026-09-02T10:00:00Z"),
      item("old-but-yours", "2026-08-01T10:00:00Z", true),
    ]);
    expect(sorted[0].id).toBe("old-but-yours");
  });

  it("still reads newest first inside each group", () => {
    const sorted = sortFeed([
      item("older-need", "2026-08-01T10:00:00Z", true),
      item("newer-need", "2026-09-01T10:00:00Z", true),
      item("older-news", "2026-07-01T10:00:00Z"),
      item("newer-news", "2026-09-02T10:00:00Z"),
    ]);
    expect(sorted.map((i) => i.id)).toEqual([
      "newer-need",
      "older-need",
      "newer-news",
      "older-news",
    ]);
  });

  it("drops items with no timestamp rather than sorting them to one end", () => {
    expect(sortFeed([item("no-date", ""), item("dated", "2026-09-01T10:00:00Z")])).toHaveLength(1);
  });

  it("honours the limit", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      item(`i${i}`, new Date(Date.UTC(2026, 8, i + 1)).toISOString())
    );
    expect(sortFeed(many)).toHaveLength(12);
    expect(sortFeed(many, 3)).toHaveLength(3);
  });

  it("counts only what is waiting on the viewer", () => {
    expect(
      countNeedsYou([item("a", "2026-09-01T10:00:00Z", true), item("b", "2026-09-02T10:00:00Z")])
    ).toBe(1);
  });
});

describe("sortFeed crowding", () => {
  it("does not let one kind of item fill the whole feed", () => {
    // The case that exposed it: a patient with a dozen abandoned checkouts
    // saw twelve "Payment not completed" lines and never saw that they had
    // sessions they had paid for and never booked.
    const noisy = Array.from({ length: 12 }, (_, i) =>
      item(`noise-${i}`, `2026-09-0${(i % 9) + 1}T10:00:00Z`, true)
    ).map((i) => ({ ...i, title: "Payment not completed" }));
    const buried = { ...item("important", "2026-08-01T10:00:00Z", true), title: "4 sessions still to book" };

    const sorted = sortFeed([...noisy, buried]);
    expect(sorted.filter((i) => i.title === "Payment not completed")).toHaveLength(3);
    expect(sorted.some((i) => i.title === "4 sessions still to book")).toBe(true);
  });

  it("keeps the newest of a repeated kind, not an arbitrary three", () => {
    const rows = ["2026-09-03", "2026-09-01", "2026-09-02"].map((d, i) => ({
      ...item(`r${i}`, `${d}T10:00:00Z`),
      title: "Same thing",
    }));
    const sorted = sortFeed([...rows, { ...item("extra", "2026-08-01T10:00:00Z"), title: "Same thing" }]);
    expect(sorted).toHaveLength(3);
    expect(sorted[0].at.startsWith("2026-09-03")).toBe(true);
  });
});

describe("buildAdminFeed and the viewer's scope", () => {
  // The feed is a list of links to work. One pointing at a screen the
  // viewer cannot open is not a lighter version of the work -- findTab
  // falls back to the first allowed section, so the tap looks like it
  // worked and lands somewhere else.
  const queues = {
    pendingApprovals: { count: 2, since: "2026-09-01T09:00:00.000Z" },
    pendingRequests: { count: 1, since: "2026-09-02T09:00:00.000Z" },
    failedSyncs: { count: 3, since: "2026-09-03T09:00:00.000Z" },
  };

  function titles(items: FeedItem[]) {
    return items.map((i) => i.title);
  }

  it("keeps the Meet-sync item for a scope that can open Settings", () => {
    const items = buildAdminFeed({
      activity: [],
      ...queues,
      allowedSections: sectionsForScope("full"),
    });
    expect(titles(items).some((t) => t.includes("without a meeting link"))).toBe(true);
  });

  it("drops it for every scope that cannot -- they can neither reach nor fix it", () => {
    for (const scope of ["operations", "finance", "clinical"] as const) {
      const items = buildAdminFeed({
        activity: [],
        ...queues,
        allowedSections: sectionsForScope(scope),
      });
      expect(
        titles(items).some((t) => t.includes("without a meeting link")),
        scope
      ).toBe(false);
      // ...and the approvals queue, which every scope can open, survives.
      expect(titles(items).some((t) => t.includes("waiting for approval")), scope).toBe(true);
    }
  });

  it("is unrestricted when no scope is given, so existing callers are unchanged", () => {
    const items = buildAdminFeed({ activity: [], ...queues });
    expect(titles(items).some((t) => t.includes("without a meeting link"))).toBe(true);
  });

  it("never emits a feed link into a section the viewer cannot open", () => {
    for (const scope of ["full", "operations", "finance", "clinical"] as const) {
      const allowed = sectionsForScope(scope);
      const items = buildAdminFeed({ activity: [], ...queues, allowedSections: allowed });
      for (const item of items) {
        if (!item.href) continue;
        const section = new URL(item.href, "https://x.test").searchParams.get("section");
        expect(allowed, `${scope} feed item "${item.title}"`).toContain(section);
      }
    }
  });
});


// The bug: these three items stamped themselves `new Date()` at render, and
// the admin dashboard re-renders on every realtime event. So a signup that
// had been waiting three days read as "Just now" after any refresh -- worst
// possible behaviour for the one class of item that gets more urgent the
// longer it is ignored.
describe("a queue's date is the oldest thing in it, not the moment we looked", () => {
  const rows = [
    { created_at: "2026-09-03T10:00:00.000Z" },
    { created_at: "2026-09-01T08:00:00.000Z" },
    { created_at: "2026-09-02T09:00:00.000Z" },
  ];

  it("takes the oldest, whatever order the rows arrive in", () => {
    expect(queueRollup(rows)).toEqual({ count: 3, since: "2026-09-01T08:00:00.000Z" });
    expect(queueRollup([...rows].reverse()).since).toBe("2026-09-01T08:00:00.000Z");
  });

  it("counts every row, including one with no readable date", () => {
    const withGap = [...rows, { created_at: null }];
    expect(queueRollup(withGap).count).toBe(4);
    // A row with no date must not make the queue look newer than it is.
    expect(queueRollup(withGap).since).toBe("2026-09-01T08:00:00.000Z");
  });

  it("is empty for no rows, so no item is ever pushed with an invented date", () => {
    expect(queueRollup([])).toEqual({ count: 0, since: "" });
    expect(queueRollup(null)).toEqual({ count: 0, since: "" });
  });

  it("can date a queue by another column", () => {
    const sessions = [{ slotTime: "2026-09-05T06:00:00.000Z" }, { slotTime: "2026-09-04T06:00:00.000Z" }];
    expect(queueRollup(sessions, (s) => s.slotTime).since).toBe("2026-09-04T06:00:00.000Z");
  });

  it("puts that date on the feed item, and the same input always gives the same date", () => {
    const build = () =>
      buildAdminFeed({
        activity: [],
        pendingApprovals: queueRollup(rows),
      });
    const first = build().find((i) => i.title.includes("waiting for approval"));
    expect(first?.at).toBe("2026-09-01T08:00:00.000Z");

    // Built again a moment later -- which is what a refresh is -- it must
    // not have moved.
    const second = build().find((i) => i.title.includes("waiting for approval"));
    expect(second?.at).toBe(first?.at);
  });

  it("still counts correctly in the sentence", () => {
    const one = buildAdminFeed({
      activity: [],
      pendingApprovals: queueRollup([{ created_at: "2026-09-01T08:00:00.000Z" }]),
    });
    expect(one.some((i) => i.title === "1 signup waiting for approval")).toBe(true);
  });
});

describe("an audit action reads as the sentence somebody wrote", () => {
  // The feed used to conjugate the action key, which produced confident
  // nonsense on every action whose verb is more than one word -- and those
  // are the money ones. `ADMIN_ACTIVITY_LABELS` already held a real sentence
  // for each; the feed simply was not reading it, so the Logs section and
  // the Today feed called the same action two different things.
  const mangled = /latered|paymented|returneded|approveed|offed/i;

  it("prints the written label rather than a conjugated key", () => {
    const items = buildAdminFeed({
      activity: [
        {
          id: "a1",
          action: "patient.set_pay_later",
          created_at: new Date().toISOString(),
          actor_name: "QA Admin",
          summary: "QA Patient E",
        },
      ],
    });
    // The subject is appended after the label, so this asserts the label is
    // what the line opens with rather than matching it whole.
    const titles = items.map((i) => i.title).join(" | ");
    expect(titles).toContain(ADMIN_ACTIVITY_LABELS["patient.set_pay_later"]);
    expect(titles).toContain("QA Patient E");
    expect(titles).not.toMatch(mangled);
  });

  it("mangles none of the multi-word money actions", () => {
    const actions = [
      "patient.set_pay_later",
      "pay_later.confirm_payment",
      "pay_later.reject_payment",
      "pay_later.write_off",
      "pay_later.reverse_write_off",
      "cash.mark_refund_returned",
      "care_plan.edit_and_approve",
    ] as const;
    const items = buildAdminFeed({
      activity: actions.map((action, i) => ({
        id: `a${i}`,
        action,
        created_at: new Date(Date.now() - i * 1000).toISOString(),
        actor_name: "QA Admin",
        summary: null,
      })),
    });
    for (const title of items.map((i) => i.title)) {
      expect(title).not.toMatch(mangled);
    }
  });

  it("still softens an action nobody has written a label for", () => {
    // A bare identifier is honest and searchable; mangled English is
    // neither. The mechanical path is for this case and nothing else.
    const items = buildAdminFeed({
      activity: [
        {
          id: "a1",
          action: "widget.update",
          created_at: new Date().toISOString(),
          actor_name: "QA Admin",
          summary: null,
        },
      ],
    });
    expect(items.map((i) => i.title)).toContain("Widget updated");
  });
});

describe("buildPatientFeed: unbooked sessions", () => {
  const u = (purchaseId: string, pending: number) => ({
    purchaseId,
    title: "QA Scheduling Condition",
    pending,
    since: "2026-10-01T10:00:00Z",
  });
  it("leaves one programme's unbooked sessions to Home's own card", () => {
    const items = buildPatientFeed({ appointments: [], conditionRequests: [], unscheduled: [u("a", 5)] });
    expect(items.filter((i) => i.title.includes("still to book"))).toEqual([]);
  });
  it("merges several programmes into one item rather than a stack of copies", () => {
    const items = buildPatientFeed({ appointments: [], conditionRequests: [], unscheduled: [u("a", 5), u("b", 5), u("c", 3)] });
    const unbooked = items.filter((i) => i.title.includes("still to book"));
    expect(unbooked).toHaveLength(1);
    expect(unbooked[0].title).toBe("13 sessions still to book across 3 programmes");
  });
});

describe("buildPatientFeed: a programme session waiting on the clinic", () => {
  const base = { id: "a1", slot_time: "2026-11-12T12:30:00Z", status: "requested", created_at: "2026-11-01T00:00:00Z" };

  it("says booked - confirming your physiotherapist, not waiting for a physiotherapist", () => {
    const items = buildPatientFeed({
      appointments: [{ ...base, awaiting_programme_therapist: true }],
      conditionRequests: [],
    });
    const item = items.find((i) => i.id === "appt-a1");
    expect(item?.title).toBe("Video session booked - confirming your physiotherapist");
    expect(item?.tone).toBe("info");
    expect(item?.detail).toContain("12 Nov 2026");
  });

  it("keeps the old wording for a single consultation", () => {
    const items = buildPatientFeed({ appointments: [base], conditionRequests: [] });
    expect(items.find((i) => i.id === "appt-a1")?.title).toBe("Video session waiting for a physiotherapist");
  });

  it("names the therapist when one is assigned and only the confirmation is outstanding", () => {
    const items = buildPatientFeed({ appointments: [{ ...base, therapist_name: "Dr. Pooja N", payment_status: "paid" }], conditionRequests: [] });
    const item = items.find((i) => i.id === "appt-a1");
    expect(item?.title).toBe("Video session with Dr. Pooja N - the clinic is confirming");
    expect(item?.title).not.toContain("waiting for a physiotherapist");
  });

  it("says a pay-later booking waits for the clinic's approval", () => {
    const items = buildPatientFeed({
      appointments: [{ ...base, payment_terms: "pay_later", pay_later_approval: "pending" }],
      conditionRequests: [],
    });
    expect(items.find((i) => i.id === "appt-a1")?.title).toBe("Video session - waiting for the clinic to approve pay later");
  });
});

describe("the Home exercises row on a patient's Overview", () => {
  const plan = { planId: "p1", count: 4, publishedAt: "2026-10-10T10:00:00Z", lastPracticedAt: "2026-10-12T13:00:00Z", parent: false };
  it("is one calm row: neutral, never needs-you, linking to the card's anchor", () => {
    const [row] = buildPatientFeed({ appointments: [], conditionRequests: [], homeExercises: plan });
    expect(row).toMatchObject({ title: "Your home exercises", tone: "neutral", href: "/patient/dashboard/health-profile#home-exercises" });
    expect(row.needsYou).toBeFalsy();
    expect(row.detail).toBe("4 exercises from your physiotherapist, last practised together on 12 Oct 2026");
  });
  it("reads in the parent's voice for a child and says 1 exercise in the singular", () => {
    const item = homeExercisesFeedItem({ ...plan, count: 1, parent: true });
    expect(item?.detail).toBe("1 exercise from your child's physiotherapist, last practised together on 12 Oct 2026");
  });
  it("omits the practised clause when nothing was practised yet, and dates the row by publication", () => {
    const item = homeExercisesFeedItem({ ...plan, lastPracticedAt: null });
    expect(item?.detail).toBe("4 exercises from your physiotherapist");
    expect(item?.at).toBe(plan.publishedAt);
  });
  it("is absent with no plan, an empty plan, or a read that gave nothing", () => {
    expect(buildPatientFeed({ appointments: [], conditionRequests: [] })).toEqual([]);
    expect(buildPatientFeed({ appointments: [], conditionRequests: [], homeExercises: null })).toEqual([]);
    expect(homeExercisesFeedItem({ ...plan, count: 0 })).toBeNull();
  });
  it("renders the date in the clinic's zone, not the runtime's", () => {
    const item = homeExercisesFeedItem({ ...plan, lastPracticedAt: "2026-10-12T20:00:00Z" });
    expect(item?.detail).toContain("13 Oct 2026");
  });
});

describe("buildHospitalFeed (F-02)", () => {
  const at = "2026-11-20T10:00:00Z";
  const feed = buildHospitalFeed({
    referrals: [
      { id: "1", status: "pending_review", created_at: at, patient_name: "A" },
      { id: "2", status: "invite_sent", created_at: at, patient_name: "B" },
      { id: "3", status: "declined", created_at: at, patient_name: "C" },
      { id: "4", status: "converted", created_at: at, patient_name: "D" },
      { id: "5", status: "withdrawn", created_at: at, patient_name: "E" },
    ],
  });
  const byId = (id: string) => feed.find((f) => f.id === `ref-${id}`)!;
  it("only a referral still with the clinic reads as waiting on the clinic", () => {
    expect(byId("1").title).toBe("Referral waiting on the clinic - A");
    for (const id of ["2", "3", "4", "5"]) expect(byId(id).title).not.toContain("waiting on the clinic");
  });
  it("dates an update by when it happened, and shows no date when nothing records it", () => {
    const [declined, registered] = buildHospitalFeed({
      referrals: [
        { id: "6", status: "declined", created_at: at, changed_at: "2026-11-24T10:00:00Z", patient_name: "F" },
        { id: "7", status: "converted", created_at: at, patient_name: "G" },
      ],
    });
    expect(declined).toMatchObject({ at: "2026-11-24T10:00:00Z", undated: false });
    expect(registered.undated).toBe(true);
    expect(byId("1").undated).toBe(false);
  });
  it("names what happened to the others", () => {
    expect(byId("2").title).toBe("Registration link sent - B");
    expect(byId("3").title).toBe("Referral declined - C");
    expect(byId("3").tone).toBe("bad");
    expect(byId("4").title).toBe("Patient registered - D");
  });
});

describe("buildPatientFeed — pay-later sessions", () => {
  const appt = (over: Record<string, unknown>) => ({
    id: "s1",
    slot_time: "2026-11-30T10:00:00Z",
    created_at: "2026-11-20T10:00:00Z",
    status: "confirmed",
    payment_status: "unpaid",
    payment_terms: "pay_later",
    ...over,
  });
  const titles = (items: { title: string }[]) => items.map((i) => i.title);

  it("an upcoming session on terms says nothing is due up front", () => {
    const items = buildPatientFeed({ appointments: [appt({})], conditionRequests: [] });
    expect(titles(items)).toContain("Nothing to pay up front");
  });

  it("a delivered, owed session says it was added to what they owe -- never 'once it has happened'", () => {
    const items = buildPatientFeed({
      appointments: [appt({ status: "completed" })],
      conditionRequests: [],
      owedPayLaterIds: new Set(["s1"]),
    });
    expect(titles(items)).toContain("Added to what you owe");
    expect(titles(items)).not.toContain("Nothing to pay up front");
    const owed = items.find((i) => i.title === "Added to what you owe")!;
    expect(owed.needsYou).toBeFalsy();
    expect(owed.href).toBe("/patient/dashboard/payments#owed");
  });

  it("a delivered session that is not owed (written off) or unknown gets no payment item", () => {
    for (const owedPayLaterIds of [new Set<string>(), null]) {
      const items = buildPatientFeed({
        appointments: [appt({ status: "completed" })],
        conditionRequests: [],
        owedPayLaterIds,
      });
      expect(titles(items)).not.toContain("Added to what you owe");
      expect(titles(items)).not.toContain("Nothing to pay up front");
    }
  });

  it("a booking waiting for approval is not called booked", () => {
    const items = buildPatientFeed({
      appointments: [appt({ status: "requested", pay_later_approval: "pending" })],
      conditionRequests: [],
    });
    expect(titles(items).some((t) => t.includes("waiting for the clinic to approve pay later"))).toBe(true);
    expect(titles(items)).not.toContain("Nothing to pay up front");
  });

  it("a completed prepaid session that is unpaid is not told it isn't booked", () => {
    const items = buildPatientFeed({
      appointments: [appt({ status: "completed", payment_terms: "prepaid" })],
      conditionRequests: [],
    });
    const item = items.find((i) => i.title === "Payment not completed")!;
    expect(item.detail).toBe("This session has happened and isn't paid for yet.");
  });
});

describe("buildPatientFeed: who wrote the health profile", () => {
  const row = (status: string, by: string) =>
    buildPatientFeed({
      appointments: [],
      conditionRequests: [{ id: "c1", status, created_at: "2026-12-24T10:00:00Z", admin_notes: "Please check the date", submitted_by_role: by }],
    }).find((i) => i.id === "cond-c1");
  it("never tells a patient their answers were approved when someone else wrote them", () => {
    expect(row("approved", "therapist")?.title).toBe("Your health profile is ready");
    expect(row("approved", "admin")?.title).toBe("The clinic updated your health profile");
    expect(row("approved", "patient")?.title).toBe("Health profile approved");
  });
  it("keeps a physiotherapist's returned submission off the patient's list", () => {
    expect(row("declined", "therapist")).toBeUndefined();
    expect(row("declined", "patient")?.needsYou).toBe(true);
  });
});
