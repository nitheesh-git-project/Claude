"use client";

import { programmeWaitBadge, programmeWaitState } from "@/lib/programmeWait";
import { PaidUnservableChip, type UnservableInfo } from "@/components/admin/PaidUnservableVisitPanel";
import { describeSessionPayment } from "@/lib/sessionPaymentState";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import RefundChip from "@/components/admin/RefundChip";
import { describeRefund } from "@/lib/refundState";
import { formatClinicDate } from "@/lib/formatDateTime";
import { useSearchParams } from "next/navigation";
import SessionDetailDrawer, {
  type SessionDetailAppointment,
} from "@/components/admin/SessionDetailDrawer";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import JoinSessionButton from "@/components/JoinSessionButton";
import DataExportButtons from "@/components/admin/DataExportButtons";
import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import StatStrip from "@/components/dashboard/StatStrip";
import type { CsvColumn } from "@/lib/csvExport";
import { RatingChip } from "@/components/feedback/RatingDisplay";
import { formatSlotRange, istDateKey, istMinutesOfDay } from "@/lib/formatSlotRange";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { sessionListPricePaise } from "@/lib/sessionListPrice";
import DateField from "@/components/system/DateField";
import { rowActivationProps } from "@/lib/rowActivation";
import { formatRupees } from "@/lib/formatMoney";
import { awaitsPatientPayment, awaitsPayLaterApproval, missedNeedsFollowUp, needsConfirming, needsTherapist, type ProgrammePick } from "@/lib/sessionAssignQueue";
import { programmeQueryMatches, type ProgrammeTag } from "@/lib/programmeId";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import TapToAssignChip from "@/components/admin/TapToAssignChip";
import { timeRequestAwaitsClinic } from "@/lib/homeVisitTimeRequest";

// useSyncExternalStore with nothing to subscribe to: false while hydrating,
// true after -- the "has this mounted" flag without a setState in an effect.
const noSubscribe = () => () => {};

// The one list of sessions.
//
// This replaces four separate lists of the same appointments rows: "All
// Bookings" (approvals tab), "Session Story", the Calendar's day panel, and
// the Home Visit queue. They were never different data -- only different
// filters and different subsets of the columns -- so an admin could never
// tell which one was authoritative. Filters are cheap; parallel screens that
// drift apart are not.
//
// A home visit is a row here with mode = Home visit, not a separate world
// (docs/rules/home-visit.md: "Home Visit is a delivery mode, not a parallel booking
// system"). Everything specific to a visit -- address, travel fee, cash --
// lives in the shared session drawer, behind the same click as everything
// else about that session.

type Person = { id: string; full_name: string | null };
type Category = {
  id: string;
  title: string;
  price_paise: number;
  duration_minutes: number;
  active?: boolean;
};
type SortKey = "date" | "time" | "therapist" | "patient" | "category" | "price" | "status";

const STATUS_STYLES: Record<string, string> = {
  requested: "text-amber-700 bg-amber-50",
  confirmed: "text-purple-700 bg-purple-50",
  completed: "text-teal-700 bg-teal-50",
  cancelled: "text-red-700 bg-red-50",
};

function SortHeader({
  label,
  sortKeyName,
  sortKey,
  sortDir,
  onToggle,
  title,
}: {
  label: string;
  sortKeyName: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onToggle: (key: SortKey) => void;
  title?: string;
}) {
  const active = sortKey === sortKeyName;
  return (
    <th
      onClick={() => onToggle(sortKeyName)}
      title={title}
      className={`py-2 pr-3 font-semibold cursor-pointer select-none whitespace-nowrap transition ${
        active ? "text-slate-900" : "hover:text-slate-800"
      }`}
    >
      {label} {active && (sortDir === "asc" ? "▲" : "▼")}
    </th>
  );
}

const FILTER_STORAGE_KEY = "admin.allSessions.filters";

type SavedFilters = {
  search?: string;
  /** Superseded by `search`; read so an older saved filter still restores. */
  sessionCode?: string;
  programme?: string;
  mode: "all" | "online" | "home_visit";
  status: string;
  payment: string;
  therapist: string;
  patient: string;
};

function selectCls() {
  return "p-2 rounded-lg border border-slate-300 text-xs bg-white";
}

export default function AdminAllSessionsTab({
  appointments,
  homeVisits,
  people,
  categories,
  therapists,
  canSeeMoney,
  canManageSessions,
  programmePicks = {},
  programmeTags = {},
  patientOptions,
  unservable = {},
  programmeWait = null,
}: {
  appointments: SessionDetailAppointment[];
  // Keyed by appointment id on the way in. Only home-visit rows appear here,
  // and only these rows get the mode badge and the drawer's visit panel.
  homeVisits: HomeVisitRow[];
  people: Person[];
  categories: Category[];
  therapists: { id: string; full_name: string; active?: boolean }[];
  // Passed to SessionDetailDrawer, whose discretionary-refund form calls a
  // route guarded by requireAdminScope("money") -- a clinical admin can
  // open Sessions but not Money, so the form must not render for them.
  canSeeMoney: boolean;
  // Finance opens Sessions at `view`: they reconcile against what a session
  // was, and must not be able to cancel or reassign the sessions they are
  // reconciling. Every mutating control in the drawer already keys off this
  // flag, and requireAdminScope refuses them regardless -- this is the half
  // that stops them meeting a 403 with nothing explaining it.
  canManageSessions: boolean;
  // Unassigned programme sessions, keyed by appointment id: the programme's
  // therapist to pre-pick, and why they can't take it if the roster says so
  // (built on the server from rows the page already has -- see
  // programmeTherapistFor). The row's chip names them; the drawer offers
  // them as one tap.
  programmePicks?: Record<string, ProgrammePick>;
  // The programme each session was drawn from, keyed by appointment id:
  // PED_PKG001 with its progress (src/lib/adminProgrammesServer.ts). The row
  // shows it under the session ID and the Programme filter searches it --
  // new IDs, the old SP/HS codes, and a pasted PED_PKG001-2/6 all match.
  programmeTags?: Record<string, ProgrammeTag>;
  // Who the "Any patient" filter lists. `people` is every profile (it has to
  // be: it names therapists and patients on the rows), so offering it to the
  // patient filter listed therapists, hospitals and admins as patients.
  patientOptions?: Person[];
  // Paid home visits the clinic cannot serve as booked, keyed by appointment
  // id (paidUnservableVisitServer.ts). Drives the filter, the row chip and the
  // drawer's "Tell the patient".
  unservable?: Record<string, UnservableInfo>;
  // The clinic's two programme-wait thresholds and the render time, from the
  // server (programmeWait.ts). Lets a queued programme session say how long it
  // has waited: amber past the usual wait, red once the patient is offered a new time.
  programmeWait?: { confirmationHours: number; offerAfterHours: number; nowMs: number } | null;
}) {
  const peopleMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.full_name ?? "Unknown"])),
    [people]
  );
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const homeVisitMap = useMemo(() => new Map(homeVisits.map((v) => [v.id, v])), [homeVisits]);
  const waitChip = (a: SessionDetailAppointment) => {
    if (!programmeWait) return null;
    const badge = programmeWaitBadge(
      programmeWaitState(a, programmeWait.nowMs, {
        confirmationHours: programmeWait.confirmationHours,
        offerAfterHours: programmeWait.offerAfterHours,
      })
    );
    if (!badge) return null;
    return (
      <span
        data-testid="programme-wait-chip"
        className={`ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
          badge.tone === "bad" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
        }`}
      >
        {badge.label}
      </span>
    );
  };

  // Eight filters that an admin re-sets on every visit is eight small
  // annoyances a day. They are remembered in this browser and restored after
  // mount -- deliberately not in the URL, which belongs to "which screen am
  // I on", and deliberately not on the server, since this is a preference,
  // not data. Restored in an effect rather than in useState's initialiser so
  // the server-rendered HTML and the first client render still match.
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // One type-to-search box for what used to be two (Session ID, Programme ID)
  // plus a hunt through a dropdown of names: a patient, a therapist, a session
  // ID or a programme ID are all things an admin has in hand, and they can
  // tell which they typed.
  const [searchText, setSearchText] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "online" | "home_visit">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [therapistFilter, setTherapistFilter] = useState("all");
  const [patientFilter, setPatientFilter] = useState("all");
  // Declared with the filters because the ?view=session:<code> preset below
  // (global search) opens the drawer as it applies.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Restored from the browser's own store just after hydration (below). Not in
  // a useState initialiser, which also runs on the server where there is no
  // window; not in an effect, which would set state after paint and flash the
  // unfiltered list first. `filtersRestored` gates the save below so the
  // restore itself can't immediately overwrite what it just read.
  const [filtersRestored, setFiltersRestored] = useState(false);
  // Restored on the first render *after* hydration, never during it: the
  // server rendered no saved filters, so a hydration pass that applied them
  // mismatched, and React only showed them by discarding the server HTML and
  // re-rendering the whole tree. `mounted` is false while hydrating and true
  // on the very next render, so the restore (after the preset, below) lands
  // one render later, cleanly.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);

  // A filter preset this screen was linked with (?view=, built by
  // adminScreenHref) -- the Today screen's "Unassigned sessions" figure and
  // its "Sessions with no therapist" queue row both point here, and a link
  // that says twelve and opens nine hundred makes the reader redo the
  // filtering by hand.
  //
  // Applied during render rather than in an effect, so a deep link paints
  // filtered instead of painting the whole table and correcting itself a
  // frame later. Read through useSearchParams rather than at mount, because
  // every admin screen is already mounted (AdminShell hides the inactive
  // ones with CSS) -- a mount-time read would only ever fire on a full page
  // load, not when an admin already on the dashboard taps the figure.
  //
  // Every other filter is cleared first: a remembered therapist or date
  // range would hide rows the count on the previous screen included, which
  // is the same "the list disagrees with the number" bug in a subtler form.
  const viewParam = useSearchParams().get("view");
  const [appliedView, setAppliedView] = useState<string | null>(null);
  if (viewParam !== appliedView) {
    setAppliedView(viewParam);
    if (viewParam) {
      setFromDate("");
      setToDate("");
      setSearchText("");
      setModeFilter("all");
      setStatusFilter("all");
      setPaymentFilter("all");
      setTherapistFilter("all");
      setPatientFilter("all");
      // Programmes -> a programme's drawer links here with its ID, so the
      // list opens on exactly that programme's sessions.
      if (viewParam.startsWith("session:")) {
        // Global search: the list narrows to this session's code and its
        // drawer opens, so the result is the session and not a table it is
        // somewhere in.
        const code = viewParam.slice("session:".length);
        setSearchText(code);
        const match = appointments.find((a) => a.session_code === code);
        if (match) setSelectedId(match.id);
      } else if (viewParam.startsWith("programme:")) setSearchText(viewParam.slice("programme:".length));
      else if (viewParam === "unassigned") setStatusFilter("unassigned");
      else if (viewParam === "awaiting_payment") setStatusFilter("awaiting_payment");
      else if (viewParam === "missed_unassigned") setStatusFilter("missed_unassigned");
      else if (viewParam === "time_request") setStatusFilter("time_request");
      else if (viewParam === "paid_unservable") setStatusFilter("paid_unservable");
      else if (viewParam === "needs_confirming") setStatusFilter("needs_confirming");
      else if (viewParam === "pay_later_approval") setStatusFilter("pay_later_approval");
      else if (viewParam === "cancelled") setStatusFilter("cancelled");
      else if (viewParam === "no_show") setStatusFilter("no_show");
      else if (viewParam === "completed") setStatusFilter("completed");
      else if (viewParam === "home_visit") setModeFilter("home_visit");
      else if (viewParam === "unpaid") setPaymentFilter("unpaid");
      else if (viewParam === "pay_later") setPaymentFilter("pay_later");
      else if (viewParam === "refunded") setPaymentFilter("refunded");
      else if (viewParam === "refund_failed") setPaymentFilter("refund_failed");
      else if (viewParam === "refund_pending") setPaymentFilter("refund_pending");
      else if (viewParam === "today") {
        const key = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        setFromDate(key);
        setToDate(key);
      }
      // An unknown preset (a stale bookmark, a hand-edited URL) leaves the
      // cleared filters above as the whole answer: everything, rather than
      // nothing.
    }
  }

  // Runs after the ?view= preset above has had its say, and never over it:
  // a deep link (global search, a Today figure) names exactly what to show,
  // so remembered filters stand aside for it -- restoring them one render
  // later would quietly widen the list the link promised.
  if (mounted && !filtersRestored) {
    if (!viewParam) {
      let restored: Partial<SavedFilters> = {};
      try {
        const saved = window.localStorage.getItem(FILTER_STORAGE_KEY);
        if (saved) restored = JSON.parse(saved) as Partial<SavedFilters>;
      } catch {
        // A corrupt or unavailable store is not worth a broken screen.
      }
      // A date range is deliberately not restored: "last week" saved on Friday
      // is the wrong week on Monday, and a stale range that hides today's
      // sessions looks like missing data.
      // `sessionCode` and `programme` are the two boxes this replaced; a browser
      // that saved either keeps its search.
      const savedSearch = restored.search ?? restored.sessionCode ?? restored.programme;
      if (typeof savedSearch === "string") setSearchText(savedSearch);
      if (restored.mode === "all" || restored.mode === "online" || restored.mode === "home_visit") {
        setModeFilter(restored.mode);
      }
      if (typeof restored.status === "string") setStatusFilter(restored.status);
      if (typeof restored.payment === "string") setPaymentFilter(restored.payment);
      if (typeof restored.therapist === "string") setTherapistFilter(restored.therapist);
      if (typeof restored.patient === "string") setPatientFilter(restored.patient);
    }
    setFiltersRestored(true);
  }

  useEffect(() => {
    if (!filtersRestored) return;
    try {
      window.localStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({
          search: searchText,
          mode: modeFilter,
          status: statusFilter,
          payment: paymentFilter,
          therapist: therapistFilter,
          patient: patientFilter,
        } satisfies SavedFilters)
      );
    } catch {
      // Same as above -- saving a preference must never break the list.
    }
  }, [
    filtersRestored,
    searchText,
    modeFilter,
    statusFilter,
    paymentFilter,
    therapistFilter,
    patientFilter,
  ]);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const rows = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    const filtered = appointments
      .filter((a) => {
        if (!fromDate && !toDate) return true;
        const key = a.slot_time ? istDateKey(a.slot_time) : "";
        if (!key) return false;
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
        return true;
      })
      .filter((a) => {
        if (!query) return true;
        // Whichever of the four things the admin typed: the patient's or the
        // therapist's name, the session's ID, or the programme's ID (the new
        // PED_PKG001 with or without progress, or an old SP/HS code).
        const tag = programmeTags[a.id];
        const haystack = [
          peopleMap.get(a.patient_id) ?? "",
          a.therapist_id ? peopleMap.get(a.therapist_id) ?? "" : "",
          a.session_code ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (haystack.includes(query)) return true;
        return !!tag && programmeQueryMatches(searchText, [tag.code, ...tag.otherCodes]);
      })
      .filter((a) => {
        if (modeFilter === "all") return true;
        const isVisit = homeVisitMap.has(a.id);
        return modeFilter === "home_visit" ? isVisit : !isVisit;
      })
      .filter((a) => {
        if (statusFilter === "all") return true;
        // "Unassigned" is the one filter that isn't a status column -- it's
        // the question an admin actually asks ("who still needs someone on
        // them?"), so it lives in the same control rather than a second one.
        // Committed sessions only: an online booking nobody has paid for is
        // "Waiting on payment" below, not work (sessionAssignQueue.ts).
        if (statusFilter === "unassigned") {
          return needsTherapist(a, homeVisitMap.has(a.id));
        }
        if (statusFilter === "missed_unassigned") return missedNeedsFollowUp(a, homeVisitMap.has(a.id));
        if (statusFilter === "paid_unservable") return !!unservable[a.id];
        // A home visit whose patient asked for a new time
        // (homeVisitTimeRequest.ts) -- the same rule the Needs-you count uses.
        if (statusFilter === "time_request") {
          return timeRequestAwaitsClinic(a.status, homeVisitMap.get(a.id)?.time_request ?? null);
        }
        if (statusFilter === "awaiting_payment") {
          return awaitsPatientPayment(a, homeVisitMap.has(a.id));
        }
        if (statusFilter === "needs_confirming") return needsConfirming(a);
        if (statusFilter === "pay_later_approval") return awaitsPayLaterApproval(a);
        if (statusFilter === "no_show") return a.no_show;
        return a.status === statusFilter;
      })
      // The last three are refund states, not payment ones: payment_status
      // is CHECKed to unpaid/paid/failed and can never hold "refunded", so
      // the Refunded option matched nothing at all and quietly returned an
      // empty table. A refund lives on refund_status, which is where the
      // money column's own chip reads it from.
      .filter((a) =>
        paymentFilter === "all"
          ? true
          : paymentFilter === "refunded"
            ? a.refund_status === "processed"
            : paymentFilter === "refund_failed"
              ? a.refund_status === "failed"
              : paymentFilter === "refund_pending"
                ? a.refund_status === "manual_pending"
                // Trusted patients, where `unpaid` means the opposite of what
                // it means on every other row: the clinic is waiting to be
                // paid for work it did, rather than a checkout somebody
                // abandoned. Its own option, and excluded from Unpaid below,
                // or one filter counts rows the other calls a debt.
                : paymentFilter === "pay_later"
                  ? a.payment_terms === "pay_later"
                  : paymentFilter === "unpaid"
                    ? a.payment_status === "unpaid" && a.payment_terms !== "pay_later"
                    : a.payment_status === paymentFilter
      )
      .filter((a) => therapistFilter === "all" || a.therapist_id === therapistFilter)
      .filter((a) => patientFilter === "all" || a.patient_id === patientFilter);

    const resolved = filtered.map((a) => {
      const category = a.category_id ? categoryMap.get(a.category_id) : undefined;
      return {
        a,
        patientName: peopleMap.get(a.patient_id) ?? "Unknown",
        therapistName: a.therapist_id ? peopleMap.get(a.therapist_id) ?? "Unknown" : "Unassigned",
        categoryTitle: category?.title ?? "-",
        price: sessionListPricePaise(a, category?.price_paise),
        isVisit: homeVisitMap.has(a.id),
      };
    });

    const sorted = [...resolved].sort((x, y) => {
      let cmp = 0;
      switch (sortKey) {
        case "date":
          cmp =
            (x.a.slot_time ? new Date(x.a.slot_time).getTime() : 0) -
            (y.a.slot_time ? new Date(y.a.slot_time).getTime() : 0);
          break;
        case "time":
          cmp =
            (x.a.slot_time ? istMinutesOfDay(x.a.slot_time) : 0) -
            (y.a.slot_time ? istMinutesOfDay(y.a.slot_time) : 0);
          break;
        case "therapist":
          cmp = x.therapistName.localeCompare(y.therapistName);
          break;
        case "patient":
          cmp = x.patientName.localeCompare(y.patientName);
          break;
        case "category":
          cmp = x.categoryTitle.localeCompare(y.categoryTitle);
          break;
        case "price":
          cmp = x.price - y.price;
          break;
        case "status":
          cmp = x.a.status.localeCompare(y.a.status);
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [
    appointments,
    homeVisitMap,
    unservable,
    peopleMap,
    categoryMap,
    fromDate,
    toDate,
    searchText,
    programmeTags,
    modeFilter,
    statusFilter,
    paymentFilter,
    therapistFilter,
    patientFilter,
    sortKey,
    sortDir,
  ]);

  // Filtering, sorting and both exports run over the full `rows` set; only
  // what is painted is paged. That matters here more than anywhere else:
  // the dashboard server-renders every screen at once, so an unbounded
  // table is HTML every admin downloads whether they open this screen or
  // not, and this is the largest table on the page.
  const { rows: visibleRows, pager } = usePagedList(rows, {
    storageKey: "admin-sessions",
    // This is the screen an admin lives on, not a list they glance at --
    // ten rows made every working day a paging exercise. The per-browser
    // storageKey means anyone who has already chosen a size keeps it.
    defaultPageSize: 25,
    // A preset arriving from another screen is not a filter this reader
    // set, so it starts them at the top rather than on whatever page they
    // last left this table on.
    resetKey: appliedView ?? "",
  });

  // The drawer reads from the live prop rather than from a snapshot taken
  // when the row was clicked, so an edit made inside it (or by another admin)
  // is reflected the moment router.refresh() lands, instead of the drawer
  // showing stale values until it's closed and reopened.
  const selected = selectedId ? appointments.find((a) => a.id === selectedId) ?? null : null;

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function clearFilters() {
    setFromDate("");
    setToDate("");
    setSearchText("");
    setModeFilter("all");
    setStatusFilter("all");
    setPaymentFilter("all");
    setTherapistFilter("all");
    setPatientFilter("all");
  }

  const filtersActive =
    !!fromDate ||
    !!toDate ||
    !!searchText ||
    modeFilter !== "all" ||
    statusFilter !== "all" ||
    paymentFilter !== "all" ||
    therapistFilter !== "all" ||
    patientFilter !== "all";

  // The money columns follow canSeeMoney exactly as the screen's own chips
  // do. The export was the hole in that: the amount and the refund never
  // render in this table at all, so Operations and Clinical could not read
  // either one on screen and could download both -- a scope enforced in the
  // markup and not in the file the markup produces is not enforced.
  const moneyColumns: CsvColumn<(typeof rows)[number]>[] = canSeeMoney
    ? [
        { header: "Amount (INR)", value: (r) => (r.price / 100).toFixed(2) },
        { header: "Refund", value: (r) => describeRefund(r.a).label },
        {
          header: "Refunded on",
          value: (r) => (describeRefund(r.a).at ? formatClinicDate(describeRefund(r.a).at) : ""),
        },
      ]
    : [];

  const exportColumns: CsvColumn<(typeof rows)[number]>[] = [
    { header: "Session ID", value: (r) => r.a.session_code ?? "" },
    { header: "Programme", value: (r) => programmeTags[r.a.id]?.display ?? "" },
    { header: "Date", value: (r) => (r.a.slot_time ? istDateKey(r.a.slot_time) : "") },
    {
      header: "Time",
      value: (r) => formatSlotRange(r.a.slot_time, r.a.duration_minutes ?? BASE_DURATION_MINUTES),
    },
    { header: "Mode", value: (r) => (r.isVisit ? "Home visit" : "Online") },
    { header: "Patient", value: (r) => r.patientName },
    { header: "Therapist", value: (r) => r.therapistName },
    { header: "Category", value: (r) => r.categoryTitle },
    // The exports have to describe the same table -- a refunded session that
    // reads "paid" in a spreadsheet and "paid · Refunded ₹1,200" on screen is
    // two answers to one question -- so the money group sits here, where the
    // amount always was, and is empty for a desk that cannot read it.
    ...moneyColumns,
    { header: "Status", value: (r) => (r.a.no_show ? "no-show" : r.a.status) },
    { header: "Payment", value: (r) => describeSessionPayment(r.a).label },
    { header: "Patient rating", value: (r) => r.a.patient_rating ?? "" },
    { header: "Therapist rating", value: (r) => r.a.therapist_rating ?? "" },
  ];

  // A strip of the four figures an admin scans before reading any row --
  // the same shape every other dashboard opens with, computed over the
  // rows currently passing the filters so it always describes what is on
  // screen rather than the whole table.
  const visibleAppointments = rows.map((r) => r.a);
  const unassignedVisible = visibleAppointments.filter((a) =>
    needsTherapist(a, homeVisitMap.has(a.id))
  ).length;
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const todayVisible = visibleAppointments.filter(
    (a) =>
      a.slot_time &&
      a.status !== "cancelled" &&
      new Date(a.slot_time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === todayKey
  ).length;
  const cancelledVisible = visibleAppointments.filter((a) => a.status === "cancelled").length;
  // Presence in homeVisits is what makes a session a home visit -- that
  // list is already scoped to visit_mode = 'home_visit' upstream.
  const homeVisitsVisible = visibleAppointments.filter((a) => homeVisitMap.has(a.id)).length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-800">
            All Sessions
            <span className="ml-2 text-xs font-normal text-slate-500">
              {rows.length} of {appointments.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Every session and every home visit - upcoming, delivered and cancelled - with
            ratings from both sides. Click a row for the full record.
          </p>
        </div>
        <DataExportButtons
          filename="sessions"
          title="Sessions"
          subtitle="Every session and home visit passing the filters in view - upcoming, delivered and cancelled."
          rows={rows}
          columns={exportColumns}
        />
      </div>

      <div className="mb-4">
        <StatStrip
          cells={[
            {
              label: "Showing",
              value: String(rows.length),
              unit: rows.length === 1 ? "session" : "sessions",
              note: `of ${appointments.length} on record`,
              accent: "bg-teal-500",
            },
            // Three of these four figures are slices of the list right
            // below them, so tapping one filters to it rather than leaving
            // the reader to find the matching <select>. Tapping the applied
            // one clears it again.
            {
              label: "No therapist",
              value: String(unassignedVisible),
              note:
                unassignedVisible === 0
                  ? "All assigned"
                  : statusFilter === "unassigned"
                    ? "Showing these - tap to clear"
                    : "Tap to see only these",
              accent: unassignedVisible > 0 ? "bg-amber-500" : "bg-emerald-500",
              selected: statusFilter === "unassigned",
              onSelect: () =>
                setStatusFilter((f) => (f === "unassigned" ? "all" : "unassigned")),
            },
            {
              label: "Today",
              value: String(todayVisible),
              note: fromDate === todayKey && toDate === todayKey ? "Tap to clear" : "Tap to see only today",
              accent: "bg-blue-500",
              selected: fromDate === todayKey && toDate === todayKey,
              onSelect: () => {
                const on = fromDate === todayKey && toDate === todayKey;
                setFromDate(on ? "" : todayKey);
                setToDate(on ? "" : todayKey);
              },
            },
            {
              label: "Home visits",
              value: String(homeVisitsVisible),
              note: cancelledVisible > 0 ? `${cancelledVisible} cancelled in view` : "Travel sessions in view",
              accent: "bg-slate-400",
              selected: modeFilter === "home_visit",
              onSelect: () =>
                setModeFilter((m) => (m === "home_visit" ? "all" : "home_visit")),
            },
          ]}
        />
      </div>

      <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Search sessions by patient, therapist, session ID or programme ID"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search patient, therapist, session ID or programme ID"
            title="A name, a session ID such as SS0004, or a programme ID such as PED_PKG001 (an old SP or HS code works too)."
            className="p-2 rounded-lg border border-slate-300 text-xs w-full sm:w-80"
          />
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            From
            <DateField
              value={fromDate}
              onChange={setFromDate}
              ariaLabel="From date"
              className="w-36"
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            To
            <DateField
              value={toDate}
              onChange={setToDate}
              ariaLabel="To date"
              className="w-36"
            />
          </div>
          <select
            aria-label="Filter by delivery mode"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
            className={selectCls()}
          >
            <option value="all">Any mode</option>
            <option value="online">Online</option>
            <option value="home_visit">Home visit</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={selectCls()}
          >
            <option value="all">Any status</option>
            <option value="unassigned">Needs a therapist</option>
            <option value="missed_unassigned">Missed: no therapist</option>
            <option value="paid_unservable">Paid, cannot serve</option>
            <option value="time_request">Home visit: new time asked</option>
            <option value="awaiting_payment">Waiting on payment</option>
            <option value="needs_confirming">Assigned, not confirmed</option>
            <option value="pay_later_approval">Pay later to approve</option>
            <option value="requested">Requested</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-show</option>
          </select>
          <select
            aria-label="Filter by payment status"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className={selectCls()}
          >
            <option value="all">Any payment</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="pay_later">Pay later</option>
            <option value="refunded">Refunded</option>
            <option value="refund_pending">Refund to hand back</option>
            <option value="refund_failed">Refund failed</option>
          </select>
          <select
            aria-label="Filter by therapist"
            value={therapistFilter}
            onChange={(e) => setTherapistFilter(e.target.value)}
            className={selectCls()}
          >
            <option value="all">Any therapist</option>
            {therapists.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by patient"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            className={selectCls()}
          >
            <option value="all">Any patient</option>
            {(patientOptions ?? people)
              .filter((p) => p.full_name)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
          </select>
          {filtersActive && (
            <button
              onClick={clearFilters}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {filtersActive
            ? "These filters are remembered on this device - clear them to see everything."
            : "Filters are remembered on this device, except the date range."}{" "}
          Unpaid is normal for a cash-on-visit home visit - money changes hands at the door,
          so check the visit itself rather than reading payment status as “never paid”.
        </p>
      </div>

      {/* Below sm the thirteen-column table is a sideways scroll in which
          the patient and the status are never on screen together, so each
          session is a card. Same rows, same drawer on tap. */}
      <ul className="space-y-2 sm:hidden" data-testid="sessions-cards">
        {visibleRows.length === 0 ? (
          <li className="py-6 text-center text-xs text-slate-500">No sessions match these filters.</li>
        ) : (
          visibleRows.map(({ a, patientName, therapistName, price, isVisit, categoryTitle }) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setSelectedId(a.id)}
                className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-left text-xs transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-teal-600"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-slate-500">{a.session_code ?? "-"}</span>
                  <span
                    className={`capitalize font-semibold px-2 py-1 rounded-full ${
                      STATUS_STYLES[a.status] ?? "text-slate-600 bg-slate-100"
                    }`}
                  >
                    {a.no_show ? "No-show" : a.status}
                  </span>
                </span>
                <span className="mt-1.5 block font-bold text-slate-900">{patientName}</span>
                <span className="block text-slate-600">
                  {therapistName}
                  {needsTherapist(a, homeVisitMap.has(a.id)) && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Tap to assign
                    </span>
                  )}
                  {missedNeedsFollowUp(a, homeVisitMap.has(a.id)) && (
                    <span className="ml-1.5 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                      Missed - refund or move
                    </span>
                  )}
                  {unservable[a.id] && <PaidUnservableChip info={unservable[a.id]} />}
                  {waitChip(a)}
                  {awaitsPatientPayment(a, homeVisitMap.has(a.id)) && (
                    <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      Awaiting payment
                    </span>
                  )}
                  {needsConfirming(a) && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Tap to confirm
                    </span>
                  )}
                  {awaitsPayLaterApproval(a) && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Approve pay later
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-slate-500">
                  {a.slot_time
                    ? `${new Date(a.slot_time).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        timeZone: "Asia/Kolkata",
                      })}, ${formatSlotRange(a.slot_time, a.duration_minutes ?? BASE_DURATION_MINUTES)}`
                    : "No time set"}
                  {" · "}
                  {isVisit ? "Home visit" : "Online"} · {categoryTitle}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums text-slate-700">
                    ₹{formatRupees(price)}
                    {a.payment_status !== "paid" && <span className="font-normal text-slate-500"> (est.)</span>}
                  </span>
                  {/* The shared reading (sessionPaymentState.ts), not the raw
                      column: "unpaid" on a delivered pay-later session the
                      patient sees as Owed was two words for one debt. */}
                  <span className={`font-semibold px-2 py-0.5 rounded-full ${
                      describeSessionPayment(a).tone === "good"
                        ? "text-green-700 bg-green-50"
                        : describeSessionPayment(a).tone === "warn"
                          ? "text-amber-800 bg-amber-50"
                          : describeSessionPayment(a).tone === "bad"
                            ? "text-red-700 bg-red-50"
                            : "text-slate-600 bg-slate-100"
                    }`}>
                    {describeSessionPayment(a).label}
                  </span>
                  {canSeeMoney && <RefundChip row={a} className="flex w-fit text-[10px]" />}
                  {programmeTags[a.id] && <ProgrammeIdChip tag={programmeTags[a.id]} size="xs" />}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3 font-semibold">Session ID</th>
              <SortHeader label="Date" sortKeyName="date" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader
                label="Time"
                sortKeyName="time"
                sortKey={sortKey}
                sortDir={sortDir}
                onToggle={toggleSort}
                title="Sorts by time of day only, independent of date"
              />
              <th className="py-2 pr-3 font-semibold">Mode</th>
              <SortHeader label="Therapist" sortKeyName="therapist" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader label="Patient" sortKeyName="patient" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader label="Category" sortKeyName="category" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader label="Price" sortKeyName="price" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader label="Status" sortKeyName="status" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <th className="py-2 pr-3 font-semibold">Payment</th>
              <th className="py-2 pr-3 font-semibold">Patient Rating</th>
              <th className="py-2 pr-3 font-semibold">Therapist Rating</th>
              <th className="py-2 pr-3 font-semibold">Join</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={13} className="py-6 text-center text-slate-500">
                  No sessions match these filters.
                </td>
              </tr>
            ) : (
              visibleRows.map(({ a, patientName, therapistName, categoryTitle, price, isVisit }) => (
                <tr
                  key={a.id}
                  {...rowActivationProps(() => setSelectedId(a.id))}
                  className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition focus:outline-none focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-600"
                >
                  <td className="py-2 pr-3 text-slate-500 font-mono">
                    {a.session_code ?? "-"}
                    {programmeTags[a.id] && (
                      <span className="mt-1 flex">
                        <ProgrammeIdChip tag={programmeTags[a.id]} size="xs" />
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">
                    {a.slot_time
                      ? new Date(a.slot_time).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          timeZone: "Asia/Kolkata",
                        })
                      : "-"}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">
                    {formatSlotRange(a.slot_time, a.duration_minutes ?? BASE_DURATION_MINUTES)}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span
                      className={`font-semibold px-2 py-1 rounded-full ${
                        isVisit ? "text-teal-700 bg-teal-50" : "text-slate-600 bg-slate-100"
                      }`}
                    >
                      {isVisit ? "Home visit" : "Online"}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-bold text-slate-900">
                    {therapistName}
                    {needsTherapist(a, homeVisitMap.has(a.id)) && (
                      // The row already opens the drawer, where the
                      // assignment is made -- this says so. "needs one"
                      // named the problem without naming the action, and
                      // the drawer's own control used to read "Reschedule /
                      // Reassign", which is the wrong verb for a session
                      // nobody has ever been assigned to.
                      <TapToAssignChip pick={programmePicks[a.id]} />
                    )}
                    {missedNeedsFollowUp(a, homeVisitMap.has(a.id)) && (
                      // Its time passed with nobody on it: not an assign.
                      <span className="ml-1.5 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                        Missed - refund or move
                      </span>
                    )}
                    {unservable[a.id] && <PaidUnservableChip info={unservable[a.id]} />}
                    {waitChip(a)}
                    {awaitsPatientPayment(a, homeVisitMap.has(a.id)) && (
                      // Not work yet: it assigns itself once paid.
                      <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        Awaiting payment
                      </span>
                    )}
                    {needsConfirming(a) && (
                      // A therapist is on it and nobody confirmed it: the
                      // drawer's Confirm button is the action.
                      <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        Tap to confirm
                      </span>
                    )}
                    {awaitsPayLaterApproval(a) && (
                      <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        Approve pay later
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{patientName}</td>
                  <td className="py-2 pr-3 text-slate-500">{categoryTitle}</td>
                  <td className="py-2 pr-3 text-slate-700 font-semibold whitespace-nowrap tabular-nums">
                    ₹{formatRupees(price)}
                    {a.payment_status !== "paid" && (
                      <span className="text-slate-500 font-normal"> (est.)</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`capitalize font-semibold px-2 py-1 rounded-full ${
                        STATUS_STYLES[a.status] ?? "text-slate-600 bg-slate-100"
                      }`}
                    >
                      {a.no_show ? "No-show" : a.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    <span className={`font-semibold px-2 py-1 rounded-full ${
                      describeSessionPayment(a).tone === "good"
                        ? "text-green-700 bg-green-50"
                        : describeSessionPayment(a).tone === "warn"
                          ? "text-amber-800 bg-amber-50"
                          : describeSessionPayment(a).tone === "bad"
                            ? "text-red-700 bg-red-50"
                            : "text-slate-600 bg-slate-100"
                    }`}>
                      {describeSessionPayment(a).label}
                    </span>
                    {/* Under the payment rather than beside it: this column
                        is already narrow, and a refund is a second fact
                        about the same money -- and gated the same way the
                        amount is, since a desk that cannot read what was
                        paid must not read what was given back either. */}
                    {canSeeMoney && <RefundChip row={a} className="mt-1 flex w-fit text-[10px]" />}
                  </td>
                  <td className="py-2 pr-3">
                    {/* A chip, not five glyphs: "★ 4.0" scans down a column,
                        the bubble says there is a note behind it (hover to
                        read), and an excluded rating is struck through. */}
                    <RatingChip
                      rating={a.patient_rating}
                      feedback={a.patient_feedback}
                      excluded={a.patient_rating_excluded}
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <RatingChip
                      rating={a.therapist_rating}
                      feedback={a.therapist_feedback}
                      excluded={a.therapist_rating_excluded}
                    />
                  </td>
                  <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                    <JoinSessionButton
                      meetLink={a.meet_link}
                      slotTime={a.slot_time}
                      status={a.status}
                      durationMinutes={a.duration_minutes}
                      alwaysActive
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ListPager pager={pager} noun="session" />

      {selected && (
        <SessionDetailDrawer
          canSeeMoney={canSeeMoney}
          canManageSessions={canManageSessions}
          appointment={selected}
          peopleMap={peopleMap}
          categoryMap={categoryMap}
          therapists={therapists}
          categories={categories}
          homeVisit={homeVisitMap.get(selected.id) ?? null}
          programmePick={programmePicks[selected.id] ?? null}
          programmeTag={programmeTags[selected.id] ?? null}
          unservable={unservable[selected.id] ?? null}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
