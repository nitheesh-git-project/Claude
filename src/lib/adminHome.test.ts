import { describe, expect, it } from "vitest";
import { approvalsElsewhere, buildAdminHome, buildTodo, healthTodoItem, owedOut, todoTotal, type AdminHomeCounts } from "@/lib/adminHome";
import { ADMIN_SCOPES, scopeCanManage, sectionsForScope, type AdminScope } from "@/lib/adminScope";
import { ADMIN_SECTIONS, type AdminSectionKey, type InboxGroup, type InboxItem } from "@/lib/adminNav";
import type { HealthCheck } from "@/lib/systemHealth";

const ZERO: AdminHomeCounts = {
  sessionsToday: 0,
  unassignedToday: 0,
  sessionsNextWeek: 0,
  todoTotal: 0,
  owedToTherapistsPaise: 0,
  owedToHospitalsPaise: 0,
  patientsOwePaise: 0,
};

const BUSY: AdminHomeCounts = {
  sessionsToday: 9,
  unassignedToday: 2,
  sessionsNextWeek: 31,
  todoTotal: 21,
  owedToTherapistsPaise: 4_250_00,
  owedToHospitalsPaise: 750_00,
  patientsOwePaise: 1_200_00,
};

const param = (href: string, key: string) => new URL(href, "https://x.test").searchParams.get(key);
const workable = (scope: AdminScope) => sectionsForScope(scope).filter((s) => scopeCanManage(scope, s));

describe("buildAdminHome", () => {
  it("says the one number and today's sessions in the headline, for every desk", () => {
    for (const scope of ADMIN_SCOPES) {
      expect(buildAdminHome(scope, BUSY).headline, scope).toBe("21 things need you. 9 sessions today.");
      expect(buildAdminHome(scope, ZERO).headline, scope).toBe("Nothing needs you right now. No sessions today.");
    }
    expect(buildAdminHome("full", { ...ZERO, todoTotal: 1, sessionsToday: 1 }).headline).toBe(
      "1 thing needs you. 1 session today."
    );
  });

  it("repeats no job in the figures: they are sessions and balances only", () => {
    const labels = (scope: AdminScope) => buildAdminHome(scope, BUSY).cells.map((c) => c.label);
    expect(labels("full")).toEqual(["Sessions today", "You owe", "Patients owe you"]);
    expect(labels("finance")).toEqual(["You owe", "Patients owe you"]);
    expect(labels("operations")).toEqual(["Sessions today", "Next 7 days"]);
    expect(labels("clinical")).toEqual(["Sessions today", "Next 7 days"]);
  });

  it("links a figure only to a screen that exists and that this desk works", () => {
    for (const scope of ADMIN_SCOPES) {
      for (const cell of buildAdminHome(scope, BUSY).cells) {
        if (!cell.href) continue;
        const section = param(cell.href, "section") as AdminSectionKey;
        expect(scopeCanManage(scope, section), `${scope} ${cell.label}`).toBe(true);
        const tabs = ADMIN_SECTIONS.find((s) => s.key === section)!.tabs.map((t) => t.key);
        expect(tabs, `${scope} ${cell.label}`).toContain(param(cell.href, "tab"));
      }
    }
  });

  it("says a balance it could not work out is missing, never ₹0", () => {
    const cells = buildAdminHome("finance", { ...BUSY, owedToTherapistsPaise: null, patientsOwePaise: null }).cells;
    expect(cells.map((c) => c.value)).toEqual(["-", "-"]);
  });

  it("adds therapists and hospitals into one figure, and says when hospitals are missing from it", () => {
    expect(buildAdminHome("full", BUSY).cells[1]).toMatchObject({
      value: "₹5,000",
      note: "₹4,250 to therapists, ₹750 to hospitals",
    });
    expect(owedOut(0, 0)).toMatchObject({ value: "₹0", note: "Everyone is paid" });
    expect(owedOut(4_250_00, 0).note).toBe("To therapists, less any cash they hold");
    expect(owedOut(0, 750_00).note).toBe("To hospitals, their share of sessions done");
    // Unreadable is not "nothing owed", even when therapists are all paid.
    const missing = owedOut(0, null);
    expect(missing.note).toContain("couldn't be worked out");
    expect(missing.accent).toBe("bg-amber-500");
  });

  it("groups a large balance the Indian way", () => {
    const home = buildAdminHome("finance", { ...BUSY, owedToTherapistsPaise: 12_34_567_00, owedToHospitalsPaise: 0 });
    expect(home.cells[0].value).toBe("₹12,34,567");
  });

  it("says what happened to today's sessions, not only that they exist", () => {
    const note = (counts: Partial<AdminHomeCounts>) =>
      buildAdminHome("full", { ...ZERO, sessionsToday: 3, ...counts }).cells[0];
    expect(note({}).note).toBe("Every one has a therapist");
    // One whose time passed with nobody on it is not "covered".
    expect(note({ missedToday: 1 })).toMatchObject({ note: "1 had nobody on it", accent: "bg-amber-500" });
    // An unpaid booking is not one of today's sessions, and is not hidden.
    expect(note({ awaitingPaymentToday: 2 }).note).toBe("Every one has a therapist. 2 more not paid yet");
  });

  it("names what a limited desk cannot open, and tells a full admin nothing", () => {
    expect(buildAdminHome("full", ZERO).accessNote).toBeNull();
    const note = buildAdminHome("clinical", ZERO).accessNote;
    expect(note?.sections).toEqual(["Home", "Sessions", "Programmes", "People"]);
    expect(note?.withheld).toEqual(["Money", "Prices & areas", "History", "Settings"]);
  });
});

// ---- The To-do list ---------------------------------------------------

const item = (label: string, section: AdminSectionKey, count: number, extra: Partial<InboxItem> = {}): InboxItem => ({
  label,
  count,
  section,
  tab: "x",
  hint: "",
  ...extra,
});

const GROUPS: InboxGroup[] = [
  {
    title: "Approvals",
    icon: "i",
    domain: "approvals",
    items: [item("accounts", "today", 4, { workSection: "people" })],
  },
  {
    title: "Scheduling",
    icon: "i",
    domain: "scheduling",
    items: [item("no therapist", "sessions", 5, { urgent: true }), item("empty", "sessions", 0, { urgent: true })],
  },
  { title: "Clinical", icon: "i", domain: "clinical", items: [item("recommendations", "programmes", 2)] },
  {
    title: "Money",
    icon: "i",
    domain: "money",
    items: [
      item("payouts", "money", 3),
      // Opens on Sessions, sent with Money: every refund route is `money`.
      item("failed refund", "sessions", 1, { workSection: "money", urgent: true }),
    ],
  },
  { title: "Health", icon: "i", domain: "health", items: [item("system", "settings", 2)] },
];

const todo = (scope: AdminScope) => buildTodo(GROUPS, workable(scope), scope);

describe("buildTodo", () => {
  it("lists what is waiting, urgent first, and drops empty rows", () => {
    expect(todo("full").map((i) => i.label)).toEqual([
      "no therapist",
      "failed refund",
      "accounts",
      "recommendations",
      "payouts",
      "system",
    ]);
  });

  it("says do first for three jobs at most, soonest harm on top, and keeps the rest next in line", () => {
    const late = (label: string, urgency?: 1 | 2 | 3) => item(label, "sessions", 1, { urgent: true, urgency });
    const list = buildTodo(
      [
        {
          title: "Any",
          icon: "i",
          domain: "scheduling",
          items: [late("d"), late("b", 2), item("calm", "sessions", 1), late("c", 2), late("a", 1)],
        },
      ],
      workable("full"),
      "full"
    );
    expect(list.map((i) => i.label)).toEqual(["a", "b", "c", "d", "calm"]);
    expect(list.map((i) => Boolean(i.urgent))).toEqual([true, true, true, false, false]);
    // Not lost from the count: only the red label is rationed.
    expect(todoTotal(list)).toBe(5);
  });

  it("lists a job only for a desk that can clear it", () => {
    // Finance reads Sessions and People and changes neither.
    expect(todo("finance").map((i) => i.label)).toEqual(["failed refund", "payouts"]);
    expect(todo("operations").map((i) => i.label)).not.toContain("failed refund");
    expect(todo("operations").map((i) => i.label)).toContain("accounts");
  });

  it("puts what somebody is waiting to hear above other calm work", () => {
    const calm = (label: string, extra: Partial<InboxItem> = {}) => item(label, "sessions", 1, extra);
    const list = buildTodo(
      [
        {
          title: "Any",
          icon: "i",
          domain: "scheduling",
          items: [calm("tidy"), calm("asked", { needsAnswer: true }), calm("asked, sooner", { needsAnswer: true, urgency: 1 })],
        },
      ],
      workable("full"),
      "full"
    );
    expect(list.map((i) => i.label)).toEqual(["asked, sooner", "asked", "tidy"]);
  });

  it("names on Approvals the yes-or-no jobs that live on other screens", () => {
    const list = [
      item("accounts", "today", 4, { tab: "approvals", approval: true }),
      item("recommendations", "programmes", 2, { approval: true }),
      item("payouts", "money", 3),
    ];
    expect(approvalsElsewhere(list).map((i) => i.label)).toEqual(["recommendations"]);
  });

  it("puts a desk's own kind of work first among equals", () => {
    const calm = GROUPS.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, urgent: false })) }));
    const first = (scope: AdminScope) => buildTodo(calm, workable(scope), scope)[0].label;
    expect(first("clinical")).toBe("recommendations");
    expect(first("operations")).toBe("no therapist");
    expect(first("finance")).toBe("payouts");
  });

  it("adds up to the one number every badge and headline reads", () => {
    expect(todoTotal(todo("full"))).toBe(17);
    expect(todoTotal(todo("finance"))).toBe(4);
    expect(todoTotal([])).toBe(0);
  });

  it("does not reorder the groups it was given", () => {
    const before = JSON.stringify(GROUPS);
    for (const scope of ADMIN_SCOPES) todo(scope);
    expect(JSON.stringify(GROUPS)).toBe(before);
  });
});

describe("healthTodoItem", () => {
  const check = (id: HealthCheck["id"], status: HealthCheck["status"], label = id as string): HealthCheck => ({
    id,
    label,
    icon: "i",
    status,
    headline: `${label} is wrong`,
    fix: [],
    what: "",
    example: "",
    count: 0,
    evidence: [],
  });

  it("is nothing when no check asks for a person", () => {
    expect(healthTodoItem([check("payments", "healthy"), check("google", "off"), check("refunds", "unknown")])).toBeNull();
  });

  it("names one check and says what is wrong; red when it is broken", () => {
    const one = healthTodoItem([check("payments", "broken", "Payment confirmations")]);
    expect(one).toMatchObject({
      count: 1,
      urgent: true,
      label: "Something to fix: Payment confirmations",
      hint: "Payment confirmations is wrong",
      section: "settings",
      tab: "health",
    });
  });

  it("counts checks, broken first, and leaves out one listed by its own row", () => {
    const row = healthTodoItem(
      [check("refunds", "attention"), check("google", "broken"), check("sync", "broken")],
      ["sync"]
    );
    expect(row).toMatchObject({ count: 2, hint: "google, refunds.", urgent: true });
    expect(healthTodoItem([check("refunds", "attention")])?.urgent).toBe(false);
  });
});
