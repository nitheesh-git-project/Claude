import {
  SCOPE_SECTIONS,
  adminScreenHref,
  type AdminQueueDomain,
  type AdminSectionKey,
  type InboxGroup,
  type InboxItem,
} from "@/lib/adminNav";
import {
  ADMIN_SCOPE_BLURBS,
  scopeCanManage,
  sectionsForScope,
  type AdminScope,
} from "@/lib/adminScope";
import { needsPerson, type HealthCheck, type HealthCheckId } from "@/lib/systemHealth";

// What the back office opens on, for all four desks.
//
// One question: what needs me? So Home is one list of jobs (`buildTodo`), one
// number that is the sum of that list, today's sessions, and two or three
// figures that are not jobs. The number was once worked out seven ways across
// the dashboard (a headline, a "Needs you" cell, three urgent jobs, a Queues
// card, a feed pin, a health banner, a strip on every Money screen) and an
// owner had to work out whether they were the same things. They are one list
// now, and every count of it comes from `todoTotal`.
//
// This is emphasis, never permission: the routes decide what a desk may work,
// and a row is listed only for a desk that can clear it.

export type AdminHomeCounts = {
  sessionsToday: number;
  unassignedToday: number;
  /** Today's time came and nobody was on it. */
  missedToday?: number;
  /** Booked for today and never paid for: not a session yet, so named apart
   *  and never in `sessionsToday`. */
  awaitingPaymentToday?: number;
  /** Sessions booked for the seven days after today. */
  sessionsNextWeek: number;
  /** `todoTotal` of the list this desk is shown. */
  todoTotal: number;
  /** All-time and net of cash held: what Who to pay shows and the Pay
   *  button sends, never date-scoped. Null when this desk cannot open Money. */
  owedToTherapistsPaise: number | null;
  /** Hospitals' share earned and not paid. Null when it could not be read. */
  owedToHospitalsPaise: number | null;
  /** What patients owe right now: the total on Money -> Patients owe. Null
   *  when this desk cannot open Money. */
  patientsOwePaise: number | null;
};

/** Structurally a StatStrip `StatCell`, minus the interactive fields. Declared
 *  here so this module stays free of component (and React) imports. */
export type AdminHomeCell = {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  accent?: string;
  href?: string;
};

/** The line that tells a limited admin why their menu is shorter than a
 *  colleague's. Null for `full`, which has nothing to explain. */
export type AdminAccessNote = {
  blurb: string;
  /** Section labels this scope can open **and change**, in menu order. */
  sections: string[];
  /** Ones it can open and only read. */
  readOnly: string[];
  /** The ones it cannot, named: "Money is not yours to open" is an answer, a
   *  missing menu entry is a mystery. */
  withheld: string[];
};

export type AdminHome = {
  greeting: string;
  headline: string;
  cells: AdminHomeCell[];
  accessNote: AdminAccessNote | null;
};

const money = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** A link only where the scope may work what it opens. */
function link(scope: AdminScope, section: AdminSectionKey, tab: string, view?: string): string | undefined {
  return scopeCanManage(scope, section) ? adminScreenHref(section, tab, view) : undefined;
}

function sessionsTodayCell(scope: AdminScope, counts: AdminHomeCounts): AdminHomeCell {
  return {
    label: "Sessions today",
    value: String(counts.sessionsToday),
    note: [
      counts.sessionsToday === 0
        ? "Nothing booked for today"
        : counts.unassignedToday > 0
          ? `${counts.unassignedToday} with no therapist yet`
          : counts.missedToday
            ? `${counts.missedToday} had nobody on ${plural(counts.missedToday, "it", "them")}`
            : "Every one has a therapist",
      ...(counts.awaitingPaymentToday ? [`${counts.awaitingPaymentToday} more not paid yet`] : []),
    ].join(". "),
    accent: counts.unassignedToday > 0 || counts.missedToday ? "bg-amber-500" : "bg-teal-500",
    href: link(scope, "sessions", "all", "today"),
  };
}

function nextWeekCell(scope: AdminScope, counts: AdminHomeCounts): AdminHomeCell {
  return {
    label: "Next 7 days",
    value: String(counts.sessionsNextWeek),
    unit: plural(counts.sessionsNextWeek, "session", "sessions"),
    note: "Booked after today",
    accent: "bg-teal-500",
    href: link(scope, "sessions", "schedule"),
  };
}

/**
 * Everyone the clinic owes, as one figure: Home and This month both show it,
 * and both open the one list it adds up. A hospitals' balance that could not
 * be read is said, never counted as nothing owed.
 */
export function owedOut(
  therapistsPaise: number | null,
  hospitalsPaise: number | null
): { value: string; note: string; accent: string } {
  if (therapistsPaise === null) {
    // A dash, not ₹0, when it could not be worked out: zero is an answer.
    return { value: "-", note: "Couldn't be worked out", accent: "bg-slate-400" };
  }
  const hospitals = hospitalsPaise ?? 0;
  const total = therapistsPaise + hospitals;
  const note =
    hospitalsPaise === null
      ? "To therapists. What hospitals are owed couldn't be worked out"
      : total === 0
        ? "Everyone is paid"
        : hospitals === 0
          ? "To therapists, less any cash they hold"
          : therapistsPaise === 0
            ? "To hospitals, their share of sessions done"
            : `${money(therapistsPaise)} to therapists, ${money(hospitals)} to hospitals`;
  return { value: money(total), note, accent: total > 0 || hospitalsPaise === null ? "bg-amber-500" : "bg-emerald-500" };
}

function owedCell(scope: AdminScope, counts: AdminHomeCounts): AdminHomeCell {
  return {
    label: "You owe",
    ...owedOut(counts.owedToTherapistsPaise, counts.owedToHospitalsPaise),
    href: link(scope, "money", "payouts", "owed"),
  };
}

function patientsOweCell(scope: AdminScope, counts: AdminHomeCounts): AdminHomeCell {
  const owed = counts.patientsOwePaise;
  return {
    label: "Patients owe you",
    value: owed === null ? "-" : money(owed),
    note: owed === null ? "Couldn't be worked out" : "Right now, from patients who pay later",
    accent: owed === null ? "bg-slate-400" : owed > 0 ? "bg-amber-500" : "bg-emerald-500",
    href: link(scope, "money", "owing"),
  };
}

function headlineFor(counts: AdminHomeCounts): string {
  const n = counts.todoTotal;
  const today =
    counts.sessionsToday === 0
      ? "No sessions today."
      : `${counts.sessionsToday} ${plural(counts.sessionsToday, "session", "sessions")} today.`;
  return n > 0
    ? `${n} ${plural(n, "thing needs", "things need")} you. ${today}`
    : `Nothing needs you right now. ${today}`;
}

const GREETINGS: Record<AdminScope, string> = {
  full: "The clinic today",
  operations: "Operations today",
  finance: "Money today",
  clinical: "Clinical today",
};

function cellsFor(scope: AdminScope, counts: AdminHomeCounts): AdminHomeCell[] {
  const today = sessionsTodayCell(scope, counts);
  switch (scope) {
    case "operations":
    case "clinical":
      return [today, nextWeekCell(scope, counts)];
    case "finance":
      return [owedCell(scope, counts), patientsOweCell(scope, counts)];
    default:
      return [today, owedCell(scope, counts), patientsOweCell(scope, counts)];
  }
}

function accessNoteFor(scope: AdminScope): AdminAccessNote | null {
  if (scope === "full") return null;
  const allowed = sectionsForScope(scope);
  return {
    blurb: ADMIN_SCOPE_BLURBS[scope],
    // Finance has one screen under Prices & areas, so "you don't: Prices &
    // areas" alone would contradict its own menu.
    sections: SCOPE_SECTIONS.filter((s) => scopeCanManage(scope, s.key))
      .map((s) => s.label)
      .concat(scopeCanManage(scope, "money") && !allowed.includes("catalog") ? ["Offers & codes"] : []),
    readOnly: SCOPE_SECTIONS.filter(
      (s) => allowed.includes(s.key) && !scopeCanManage(scope, s.key)
    ).map((s) => s.label),
    withheld: SCOPE_SECTIONS.filter((s) => !allowed.includes(s.key)).map((s) => s.label),
  };
}

export function buildAdminHome(scope: AdminScope, counts: AdminHomeCounts): AdminHome {
  return {
    greeting: GREETINGS[scope] ?? GREETINGS.full,
    headline: headlineFor(counts),
    cells: cellsFor(scope, counts),
    accessNote: accessNoteFor(scope),
  };
}

// ---- The To-do list ---------------------------------------------------

// Which kind of work a desk reads first. Ordering only: nothing is removed
// here, because what a desk may work is the routes' decision.
const QUEUE_ORDER: Record<AdminScope, AdminQueueDomain[]> = {
  full: [],
  operations: ["scheduling", "approvals", "growth", "clinical", "money", "risk", "health"],
  finance: ["money", "approvals", "growth", "clinical", "scheduling", "risk", "health"],
  clinical: ["clinical", "scheduling", "approvals", "money", "growth", "risk", "health"],
};

/** How many jobs may say "Do first". Eight did at once, and a list where
 *  everything is first says nothing about where to start. */
export const DO_FIRST_LIMIT = 3;

/**
 * Every job waiting on this desk, as one flat list: the urgent ones first
 * (soonest harm on top), then the ones where somebody is stuck until they are
 * answered, then this desk's own kind of work, otherwise the page's order. Only the first few keep `urgent`: the rest stay next in line,
 * and their own sentence still says what is late.
 *
 * A row is in it only when something is waiting and this desk can clear it.
 * Workable rather than merely openable: Finance reads Sessions and cannot
 * assign one, so a session with no therapist is not waiting on Finance.
 */
export function buildTodo(
  groups: InboxGroup[],
  workable: readonly AdminSectionKey[],
  scope: AdminScope
): InboxItem[] {
  const order = QUEUE_ORDER[scope] ?? [];
  return groups
    .flatMap((g, i) => {
      const at = order.indexOf(g.domain);
      const rank = at === -1 ? order.length : at;
      return g.items.map((item) => ({ item, rank, i }));
    })
    .filter(({ item }) => item.count > 0 && workable.includes(item.workSection ?? item.section))
    .map((row, index) => ({ ...row, index }))
    .sort(
      (a, b) =>
        Number(Boolean(b.item.urgent)) - Number(Boolean(a.item.urgent)) ||
        (a.item.urgent ? (a.item.urgency ?? 3) - (b.item.urgency ?? 3) : 0) ||
        Number(Boolean(b.item.needsAnswer)) - Number(Boolean(a.item.needsAnswer)) ||
        (a.item.needsAnswer && b.item.needsAnswer ? (a.item.urgency ?? 3) - (b.item.urgency ?? 3) : 0) ||
        a.rank - b.rank ||
        a.index - b.index
    )
    .map(({ item }, at) => (item.urgent && at >= DO_FIRST_LIMIT ? { ...item, urgent: false } : item));
}

/** What the list adds up to: the headline, the Home badge and the phone's
 *  menu badge all read this one figure. */
export function todoTotal(items: Pick<InboxItem, "count">[]): number {
  return items.reduce((sum, i) => sum + i.count, 0);
}

/**
 * System Health as one row of the list, or none when nothing there needs a
 * person. It names what is wrong, because "3 checks" sends the reader looking
 * and a sentence sends them to the fix. Red when one of them is broken: those
 * failures (a missing webhook secret, a dead Google sign-in) show on no other
 * screen. `listedAlready` names checks whose own rows are on the list.
 */
export function healthTodoItem(checks: HealthCheck[], listedAlready: readonly HealthCheckId[] = []): InboxItem | null {
  const waiting = checks
    .filter((c) => needsPerson(c.status) && !listedAlready.includes(c.id))
    .sort((a, b) => Number(b.status === "broken") - Number(a.status === "broken"));
  if (waiting.length === 0) return null;
  return {
    label: waiting.length === 1 ? `Something to fix: ${waiting[0].label}` : "Things to fix behind the scenes",
    count: waiting.length,
    section: "settings",
    tab: "health",
    hint: waiting.length === 1 ? waiting[0].headline : `${waiting.map((c) => c.label).join(", ")}.`,
    urgent: waiting[0].status === "broken",
    urgency: 1,
  };
}

/**
 * What waits for a yes on another screen, named on Approvals: an owner looks
 * for "things to approve" there, and a recommendation worth thousands sat
 * unseen under Sessions. Each row opens the screen that answers it.
 */
export function approvalsElsewhere(todo: InboxItem[]): InboxItem[] {
  return todo.filter((i) => i.approval && !(i.section === "today" && i.tab === "approvals"));
}
