"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";

const PHONE_QUERY = "(max-width: 639px)";
function subscribePhone(onChange: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const media = window.matchMedia(PHONE_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const phoneNow = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(PHONE_QUERY).matches : false);
// The server cannot know the width: it renders the wide order, and a phone re-stacks after hydrating.
const phoneOnServer = () => false;
import {
  BADGE_MEANINGS,
  BENTO_REPORT_SECTIONS,
  BENTO_SECTION_GROUPS,
  bentoReportLabel,
  BENTO_COUNTRIES,
  BENTO_MODES,
  BENTO_HOME,
  bentoPhoneStack,
  bentoTabletSpans,
  BENTO_SECTION_WIDGETS,
  BENTO_SECTIONS,
  BENTO_WIDGET_TITLES,
  BENTO_KPI_WIDGETS,
  HOME_SIZES,
  addHomeItem,
  bentoFiltersLabel,
  bentoFiltersSlug,
  bentoTile,
  bentoWidgetSection,
  defaultHomeLayout,
  homeSizeOf,
  isDefaultHomeLayout,
  moveHomeItem,
  moveHomeItemBefore,
  parseBentoSection,
  parseHomeLayout,
  removeHomeItem,
  resizeHomeItem,
  serializeHomeLayout,
  widgetFilterParam,
  widgetsOffHome,
  type BentoCountry,
  type BentoFilters,
  type BentoMode,
  type BentoSection,
  type BentoSpan,
  type BentoWidgetId,
  type HomeLayout,
} from "@/lib/statsBento";
import { plural, splitConnected, widgetsCsv, zipFiles, type BentoWidgetData } from "@/lib/statsBentoBlocks";
import { phoneOpenCount, placeCards, widgetSummary, type CardShape, type PlacedCard } from "@/lib/statsBentoCards";
import { periodText, type RegistrationsData, type TodayData, type VisitorTag, type VisitorsData } from "@/lib/statsPeople";
import { parseStatsReport } from "@/lib/statsReports";
import type { SettingGroup } from "@/lib/statsSettings";
import type { StatsDrillLink } from "@/lib/statsDrill";
import { useDialogChrome } from "@/lib/useDialogChrome";
import { formatClinicDateTime, formatClinicTime } from "@/lib/formatDateTime";
import { BentoBlocks } from "./BentoBlocks";
import StatsCloseDoor, { useCloseDoor } from "./StatsCloseDoor";
import RangePicker, { type RangeChoice } from "./RangePicker";
import { RegistrationsScreen, ReportsList, SettingsScreen, TodayScreen, VisitorsScreen } from "./Screens";

// Its globe and place names are large: read only when the section is opened.
const LiveView = dynamic(() => import("./LiveView"), {
  ssr: false,
  loading: () => <p className="bx-label" role="status">Opening Live View…</p>,
});

// The stats page behind the door: sections in groups down the side (a tab bar
// along the bottom of a phone or tablet), Today first with who came and what
// waits, the lists of people (Screens.tsx), and every card in its own section
// with one set of filters over them (range, mode, country). The figures arrive built on the server (statsBento*.ts); this file
// only arranges them, remembers the viewer's theme and their own Home (Edit
// mode: which widgets, in what order, at what size) in this browser, and
// writes reports: the CSV from the figures on screen, the PDF on the server
// from the same filters (/api/stats-report).

const THEME_KEY = "mr-stats-theme";
/** Before Edit mode, Home only took pins; still read so nobody loses theirs. */
const PINS_KEY = "mr-stats-pins";
const HOME_KEY = "mr-stats-home";
const REFRESH_MS = 60_000;
/** How long a refresh may take before the page says it didn't happen. */
const REFRESH_GIVE_UP_MS = 20_000;

const ICONS: Record<string, string> = {
  overview: "M3 11l9-7 9 7M5 9.5V20h14V9.5",
  analytics: "M4 4v16h16M7.5 15l3.5-4.5 3 2.5L19 7",
  liveview: "M12 21a9 9 0 100-18 9 9 0 000 18M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3",
  visitors: "M12 13a1.5 1.5 0 100-3 1.5 1.5 0 000 3M7.5 7.5a6.4 6.4 0 000 8M16.5 7.5a6.4 6.4 0 010 8M4.6 4.6a10.5 10.5 0 000 13.8M19.4 4.6a10.5 10.5 0 010 13.8",
  registrations: "M9.5 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7M3 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M19 7v6M16 10h6",
  reports: "M6 3h9l4 4v14H6zM15 3v4h4M9 17v-3M12.5 17v-6M16 17v-4",
  settings: "M4 7h9M19 7h1M16 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5M4 17h1M11 17h9M8 19.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5",
  menu: "M4 7h16M4 12h16M4 17h16",
  sessions: "M4 6.5h16V20H4zM4 10.5h16M8.5 3v4M15.5 3v4",
  money: "M3 6.5h18v11H3zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5M6.5 9.5v5M17.5 9.5v5",
  catalog: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  trust: "M12 3l8 3v6c0 4.8-3.4 7.9-8 9-4.6-1.1-8-4.2-8-9V6zM8.8 12l2.2 2.2 4.3-4.4",
  health: "M3 12h4l2.5-6 5 12 2.5-6h4",
  filter: "M4 6h16M7 12h10M10 18h4",
  arrow: "M7 17L17 7M9 7h8v8",
  refresh: "M20 11a8 8 0 00-14.6-4.5M4 4v3.5h3.5M4 13a8 8 0 0014.6 4.5M20 20v-3.5h-3.5",
  edit: "M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16zM13.5 6.5l4 4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  chevron: "M6 9l6 6 6-6",
  door: "M6 21V4a1 1 0 011-1h10a1 1 0 011 1v17M4 21h16M14 12h.01",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  calendar: "M4 6.5h16V20H4zM4 10.5h16M8.5 3v4M15.5 3v4",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  logo: "M4 17c3-1 4.5-4 6-7s3-6 6-6M8 20c2.5 0 4.5-2 6-5s3-5 6-5",
  moon: "M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12M12 15a3 3 0 100-6 3 3 0 000 6",
  eyeOff: "M3 3l18 18M10.6 5.1A10.7 10.7 0 0112 5c6.4 0 10 7 10 7a17.4 17.4 0 01-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.8-1.3M9.9 9.9a3 3 0 004.2 4.2",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/** The screens looked at most, one tap away on a phone or a tablet. */
const PHONE_TABS: { id: BentoSection; label: string }[] = [
  { id: "overview", label: "Today" },
  { id: "visitors", label: "Visitors" },
  { id: "registrations", label: "Registered" },
  { id: "analytics", label: "Dashboard" },
];

function sectionWord(s: BentoSection): string {
  return BENTO_SECTIONS.find((x) => x.id === s)?.label ?? s;
}

type PeopleList<T> = { filters: BentoFilters; data: T | null; widgets: Partial<Record<BentoWidgetId, BentoWidgetData>> };

export type BentoBoardProps = {
  widgets: Record<BentoWidgetId, BentoWidgetData>;
  filters: BentoFilters;
  /** Today's figures and who is behind them, whatever range is picked. */
  today: TodayData;
  /** The two lists of people, and the cards under each: everybody, over the range each list stands for. */
  people: Record<"visitors", PeopleList<VisitorsData>> & Record<"registrations", PeopleList<RegistrationsData>>;
  /** The clinic's own values the figures are worked out with; null when they couldn't be read. */
  settings: SettingGroup[] | null;
  /** Each widget's own mode and country, when it has one. */
  overrides: Partial<Record<BentoWidgetId, { mode: BentoMode; country: BentoCountry }>>;
  badges: Partial<Record<string, string>>;
  envName: "Staging" | "Production";
  live: { now: number } | null;
  nowMs: number;
  belowDebugBar: boolean;
  /** A signed-in admin who can manage People: may show full names (logged). */
  canReveal: boolean;
  /** While names are shown, when that ends; null while initials show. */
  namesUntil: number | null;
  /** The signed-in admin's initials for the header, or null (door only). */
  viewerInitials: string | null;
  /** Where each widget's rows live in the back office: a signed-in admin's own screens only. */
  drills?: Partial<Record<BentoWidgetId, StatsDrillLink>>;
};

export default function BentoBoard({ widgets, filters, today, people, settings, overrides, badges, envName, live, nowMs, belowDebugBar, canReveal, namesUntil, viewerInitials, drills = {} }: BentoBoardProps) {
  const router = useRouter();
  const onPhone = useSyncExternalStore(subscribePhone, phoneNow, phoneOnServer);
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const door = useCloseDoor();
  const section = parseBentoSection(params.get("s"));
  const report = section === "reports" ? parseStatsReport(params.get("r")) : null;
  // Opening a screen from a button that goes away with the old one: the new title takes the focus.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const toTitle = useRef(false);
  useEffect(() => {
    if (!toTitle.current) return;
    toTitle.current = false;
    titleRef.current?.focus({ preventScroll: true });
  }, [section, report]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showing, setShowing] = useState<VisitorTag | "all">("all");
  const [dark, setDark] = useState(false);
  const [home, setHome] = useState<HomeLayout>(defaultHomeLayout);
  // Edit mode works on a copy: Done keeps it, Cancel throws it away.
  const [draft, setDraft] = useState<HomeLayout | null>(null);
  const [dragId, setDragId] = useState<BentoWidgetId | null>(null);
  const [dropId, setDropId] = useState<BentoWidgetId | "end" | null>(null);
  const [editNote, setEditNote] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const focusAfter = useRef<string | null>(null);
  const [refresh, setRefresh] = useState<{ state: "idle" | "busy" | "failed"; from: number; sawPending: boolean }>({ state: "idle", from: 0, sawPending: false });
  /** What Live View last read, while it is open: the header says the same number. */
  const [liveRead, setLiveRead] = useState<{ now: number | null; asOfMs: number } | null>(null);
  const [panel, setPanel] = useState<"" | "report" | "names" | "filters">("");
  const [linkNote, setLinkNote] = useState("");
  const [expanded, setExpanded] = useState<BentoWidgetId | null>(null);
  // "Removed from Home" from a widget's menu, with a way back.
  const [homeUndo, setHomeUndo] = useState<{ text: string; before: HomeLayout } | null>(null);
  const [revealFrom, setRevealFrom] = useState<BentoWidgetId | "page">("page");
  const [namesBusy, setNamesBusy] = useState(false);
  const [namesError, setNamesError] = useState("");
  const [filterOpen, setFilterOpen] = useState<BentoWidgetId | "">("");
  const [repSecs, setRepSecs] = useState<(typeof BENTO_REPORT_SECTIONS)[number][]>(["analytics", "money", "sessions"]);
  const [repFmt, setRepFmt] = useState<"pdf" | "csv">("pdf");
  const [repDone, setRepDone] = useState("");
  const [repBusy, setRepBusy] = useState(false);
  const [repError, setRepError] = useState("");

  // This browser's own choices, read once it is in the browser.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from storage after mount
      setDark(window.localStorage.getItem(THEME_KEY) === "dark");
      setHome(parseHomeLayout(window.localStorage.getItem(HOME_KEY), window.localStorage.getItem(PINS_KEY)));
    } catch {
      // Storage blocked: light theme, Home as shipped.
    }
  }, []);

  // A refresh is done when its read has come back with new figures; one that
  // comes back with the same moment, or never, did not happen, and the page
  // says so rather than leaving old figures looking new.
  useEffect(() => {
    if (refresh.state !== "busy") return;
    if (pending && !refresh.sawPending) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the transition this click started
      setRefresh((r) => ({ ...r, sawPending: true }));
      return;
    }
    if (!pending && refresh.sawPending) {
      setRefresh((r) => ({ ...r, state: nowMs > r.from ? "idle" : "failed" }));
    }
  }, [pending, nowMs, refresh.state, refresh.sawPending]);

  useEffect(() => {
    if (refresh.state !== "busy") return;
    const t = window.setTimeout(() => setRefresh((r) => (r.state === "busy" ? { ...r, state: "failed" } : r)), REFRESH_GIVE_UP_MS);
    return () => window.clearTimeout(t);
  }, [refresh.state]);

  // After a move with the arrow buttons, keep focus on the button pressed.
  useEffect(() => {
    if (!focusAfter.current) return;
    const el = document.querySelector<HTMLElement>(`[data-edit-focus="${focusAfter.current}"]`);
    focusAfter.current = null;
    el?.focus();
  });

  // Live figures stay live: a fresh read once a minute while the tab is shown.
  useEffect(() => {
    if (section !== "overview" && section !== "visitors" && section !== "registrations") return;
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(tick);
  }, [router, section]);

  // Names shown lapse on their own: read again the moment the pass ends.
  useEffect(() => {
    if (!namesUntil) return;
    const wait = Math.max(1000, namesUntil - Date.now() + 1000);
    const t = window.setTimeout(() => router.refresh(), Math.min(wait, 2_147_000_000));
    return () => window.clearTimeout(t);
  }, [namesUntil, router]);

  const setUrl = useCallback(
    (change: (p: URLSearchParams) => void, server: boolean) => {
      const next = new URLSearchParams(params.toString());
      change(next);
      const q = next.toString();
      const url = q ? `/stats?${q}` : "/stats";
      if (server) {
        startTransition(() => router.push(url, { scroll: false }));
      } else {
        // A section is already on the page: switch without a new read.
        window.history.pushState(null, "", url);
      }
    },
    [params, router]
  );

  const refreshNow = () => {
    if (refresh.state === "busy") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setRefresh({ state: "failed", from: nowMs, sawPending: false });
      return;
    }
    setRefresh({ state: "busy", from: nowMs, sawPending: false });
    startTransition(() => router.refresh());
  };

  const keepLiveRead = useCallback((now: number | null, asOfMs: number) => setLiveRead({ now, asOfMs }), []);
  // The page itself knows how to ask at the door.
  const doorEnded = useCallback(() => router.refresh(), [router]);

  const goSection = (s: BentoSection) => {
    // Leaving Home mid-edit keeps the edit, as Done would.
    if (draft) saveHome(draft);
    setFilterOpen("");
    if (s !== "visitors") setShowing("all");
    setPanel("");
    setUrl((p) => {
      p.delete("r");
      if (s === "overview") p.delete("s");
      else p.set("s", s);
    }, false);
    window.scrollTo({ top: 0 });
  };

  /** From one of Today's figures to the people behind it, so the list is today's too. */
  const goFromToday = (s: BentoSection, show?: VisitorTag) => {
    toTitle.current = true;
    goSection(s);
    if (s !== "visitors") return;
    setShowing(show ?? "all");
    if (!params.get("range")) return;
    const p = new URLSearchParams(params.toString());
    for (const k of ["range", "from", "to", "r"]) p.delete(k);
    p.set("s", s);
    startTransition(() => router.replace(`/stats?${p}`, { scroll: false }));
  };

  const openReport = (id: string | null) => {
    toTitle.current = true;
    setPanel("");
    setFilterOpen("");
    setUrl((p) => {
      p.set("s", "reports");
      if (id) p.set("r", id);
      else p.delete("r");
    }, false);
    window.scrollTo({ top: 0 });
  };

  const setFilter = (key: "mode" | "country", value: string, fallback: string) =>
    setUrl((p) => {
      if (value === fallback) p.delete(key);
      else p.set(key, value);
    }, true);

  // The time range picker's choice: a quick range, or a stretch of one's own (checked again on the server).
  const pickRange = (c: RangeChoice) =>
    setUrl((p) => {
      p.delete("from");
      p.delete("to");
      if (c.range === "custom") {
        p.set("range", "custom");
        p.set("from", c.from);
        p.set("to", c.to);
      } else p.set("range", c.range); // Always said: the list of visitors stands for today until a time is picked.
    }, true);

  const clearFilters = () =>
    setUrl((p) => {
      for (const k of ["mode", "country"]) p.delete(k);
    }, true);

  // The view as a link: the address already holds every filter.
  const copyLink = async () => {
    const href = window.location.href;
    try {
      await navigator.clipboard.writeText(href);
      setLinkNote("Link copied. It opens this exact view, and still asks for the door's identity.");
    } catch {
      setLinkNote("Couldn't copy here. The address bar holds the same link.");
    }
  };

  const setWidgetFilter = (id: BentoWidgetId, mode: BentoMode, country: BentoCountry) =>
    setUrl((p) => {
      const v = widgetFilterParam(mode, country);
      if (v) p.set(`f_${id}`, v);
      else p.delete(`f_${id}`);
    }, true);

  const askToShowNames = (from: BentoWidgetId | "page") => {
    setRevealFrom(from);
    setNamesError("");
    setPanel("names");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const showNames = async () => {
    setNamesBusy(true);
    setNamesError("");
    try {
      const res = await fetch("/api/admin/stats-names", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: revealFrom }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setNamesError(res.status === 403 ? "You can't show names from this sign-in." : body?.error ?? "We couldn't show names just now. Please try again.");
        return;
      }
      setPanel("");
      startTransition(() => router.refresh());
    } catch {
      setNamesError("We couldn't reach the site. Names stay hidden - please try again.");
    } finally {
      setNamesBusy(false);
    }
  };

  const hideNames = async () => {
    setNamesBusy(true);
    try {
      await fetch("/api/admin/stats-names", { method: "DELETE" });
    } catch {
      // The pass lapses on its own within minutes either way.
    } finally {
      setNamesBusy(false);
      startTransition(() => router.refresh());
    }
  };

  const namesOn = namesUntil !== null;

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // Not remembered; still switched for now.
    }
  };

  // ---- Edit mode (Home only)

  function saveHome(next: HomeLayout) {
    const kept = isDefaultHomeLayout(next) ? defaultHomeLayout() : { ...next, custom: true };
    setHome(kept);
    setDraft(null);
    setShowAdd(false);
    setDragId(null);
    setDropId(null);
    try {
      if (kept.custom) window.localStorage.setItem(HOME_KEY, serializeHomeLayout(kept));
      else window.localStorage.removeItem(HOME_KEY);
      window.localStorage.removeItem(PINS_KEY);
    } catch {
      // Not remembered; still arranged for now.
    }
  }

  const startEditing = () => {
    setPanel("");
    setFilterOpen("");
    setDraft(home);
    setEditNote("Editing your cards. Move, resize, remove or add cards, then press Done.");
  };

  const cancelEditing = () => {
    setDraft(null);
    setShowAdd(false);
    setDragId(null);
    setDropId(null);
    setEditNote("Edit cancelled. Your cards are as they were.");
  };

  const finishEditing = () => {
    if (!draft) return;
    saveHome(draft);
    setEditNote("Your cards are saved in this browser.");
  };

  const titleOf = (id: BentoWidgetId) => BENTO_WIDGET_TITLES[id];

  const moveBy = (id: BentoWidgetId, delta: -1 | 1) => {
    if (!draft) return;
    const next = moveHomeItem(draft, id, delta);
    if (next === draft) return;
    setDraft(next);
    focusAfter.current = `${id}:${delta < 0 ? "up" : "down"}`;
    const at = next.items.findIndex((x) => x.id === id) + 1;
    setEditNote(`${titleOf(id)} moved to place ${at} of ${next.items.length}.`);
  };

  const dropOn = (target: BentoWidgetId | "end") => {
    if (!draft || !dragId) return;
    let next: HomeLayout;
    if (target === "end") {
      const moving = draft.items.find((x) => x.id === dragId);
      next = moving ? { custom: true, items: [...draft.items.filter((x) => x.id !== dragId), moving] } : draft;
    } else {
      next = moveHomeItemBefore(draft, dragId, target);
    }
    setDraft(next);
    const at = next.items.findIndex((x) => x.id === dragId) + 1;
    setEditNote(`${titleOf(dragId)} moved to place ${at} of ${next.items.length}.`);
    setDragId(null);
    setDropId(null);
  };

  const resize = (id: BentoWidgetId, span: BentoSpan, name: string) => {
    if (!draft) return;
    setDraft(resizeHomeItem(draft, id, span));
    setEditNote(`${titleOf(id)} is now ${name.toLowerCase()}.`);
  };

  const removeFromHome = (id: BentoWidgetId) => {
    if (!draft) return;
    setDraft(removeHomeItem(draft, id));
    setEditNote(`${titleOf(id)} removed from Today. It is still in ${sectionWord(bentoWidgetSection(id))}.`);
  };

  const addToHome = (id: BentoWidgetId) => {
    if (!draft) return;
    const next = addHomeItem(draft, id);
    setDraft(next);
    setEditNote(`${titleOf(id)} added at the end of your cards, place ${next.items.length}.`);
  };

  const resetHome = () => {
    setDraft(defaultHomeLayout());
    setEditNote("Your cards are back to the default layout. Press Done to keep it.");
  };

  // From a widget's menu, outside Edit mode: saved at once, with Undo.
  const removeFromHomeNow = (id: BentoWidgetId) => {
    const before = home;
    saveHome(removeHomeItem(home, id));
    setHomeUndo({ text: `${titleOf(id)} removed from Today. It is still in ${sectionWord(bentoWidgetSection(id))}.`, before });
  };

  const undoHome = () => {
    if (!homeUndo) return;
    saveHome(homeUndo.before);
    setHomeUndo(null);
    setEditNote("Your cards are back as they were.");
  };

  const downloadWidgetCsv = (id: BentoWidgetId) => {
    const stamp = formatClinicDateTime(nowMs);
    const name = `moverestore-stats-${envName.toLowerCase()}-${bentoFiltersSlug(filters)}-${id}.csv`;
    const text = `\uFEFF${widgetsCsv([shown[id]], `${scope} · made ${stamp} IST`)}`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setEditNote(`Downloaded ${name}.`);
  };

  // The lists of people and the cards under them stand for everybody, over their own range.
  const list = section === "visitors" || section === "registrations" ? people[section] : null;
  const shown = list ? { ...widgets, ...list.widgets } : widgets;
  const shownFilters = list?.filters ?? filters;
  const editing = section === "overview" && draft !== null;
  const homeNow = editing && draft ? draft : home;
  // A section says once what is not connected yet, instead of a card apiece.
  const { on: listed, waiting } = splitConnected(section === "overview" || section === "reports" ? [] : BENTO_SECTION_WIDGETS[section], shown);
  // A Home the viewer arranged keeps their order and widths. Everywhere else the
  // cards with something to show come first, and the rest close to a line each.
  const arranged = section === "overview" && (editing || homeNow.custom);
  const shipped = new Map(homeNow.items.map((x) => [x.id, x.span]));
  const tabletSpans = bentoTabletSpans(homeNow.items.map((x) => x.span));
  const asPlaced: PlacedCard[] = arranged
    ? homeNow.items.map((x, i) => ({ id: x.id, span: x.span, tablet: tabletSpans[i], shape: "full" }))
    : report
      ? [{ id: report.id, span: 12, tablet: 6, shape: "full" }]
      : placeCards(section === "overview" ? homeNow.items.map((x) => x.id) : listed, shown, (id) => (section === "overview" ? shipped.get(id) : undefined) ?? bentoTile(id).span);
  const visible = asPlaced.map((x) => x.id);
  const placed = new Map(asPlaced.map((x) => [x.id, x]));
  const fullIds = asPlaced.filter((x) => x.shape === "full").map((x) => x.id);
  // A phone stacks Home as shipped by what needs a person first. The elements
  // themselves move (not CSS order), so the keyboard meets them as seen.
  const fullOnPhone = section === "overview" ? bentoPhoneStack(fullIds) : fullIds;
  const stacked = onPhone && !arranged ? [...fullOnPhone, ...visible.filter((id) => placed.get(id)?.shape !== "full")] : visible;
  // One card at a time is a long way down: a phone opens a section on its first few, the rest a tap away.
  const closedOnPhone = new Set(onPhone && !arranged ? fullOnPhone.slice(phoneOpenCount(section)) : []);
  const filterWords = [
    filters.mode === "online" ? "Online" : filters.mode === "home" ? "Home visits" : null,
    filters.country === "india" ? "India" : filters.country === "abroad" ? "Outside India" : null,
  ].filter(Boolean);
  const scope = [envName, bentoFiltersLabel(shownFilters), (list ? "" : filterWords.join(" · ")) || "every mode and country"].join(" · ");
  // The filters in force beyond the default, each one removable on its own.
  const activeFilters: { key: string; label: string; remove: () => void }[] = [
    ...(filters.mode !== "all"
      ? [{ key: "mode", label: filters.mode === "online" ? "Online" : "Home visit", remove: () => setFilter("mode", "all", "all") }]
      : []),
    ...(filters.country !== "all"
      ? [{ key: "country", label: filters.country === "india" ? "India" : "Outside India", remove: () => setFilter("country", "all", "all") }]
      : []),
  ];
  // Live View is always today and everyone, so it takes no range, filter, name or report.
  const onLive = section === "liveview";
  const hasCards = !onLive && !list && section !== "settings" && (section !== "reports" || !!report);
  const activeNow = onLive && liveRead ? liveRead.now : (live?.now ?? null);
  const badge = (id: BentoSection) => (id === "liveview" && onLive && liveRead ? (liveRead.now ? liveRead.now.toLocaleString("en-IN") : "") : badges[id]);
  const title = report ? report.title : sectionWord(section);
  const when =
    section === "overview"
      ? `${today.date} · up to ${today.upTo} IST`
      : onLive
        ? "Today, everybody · refreshes by itself · all times IST"
        : section === "settings"
          ? "The values your figures are worked out with. Read only here; you change them in admin."
          : section === "reports" && !report
            ? "Pick a question, get the graph and the list behind it."
            : [
                `${periodText(shownFilters, nowMs)} IST`,
                section === "visitors" ? people.visitors.data && plural(people.visitors.data.total, "visit") : section === "registrations" ? people.registrations.data && `${people.registrations.data.total.toLocaleString("en-IN")} registered` : null,
              ].filter(Boolean).join(" · ");
  const openPanel = (p: "report" | "filters") => {
    setPanel(panel === p ? "" : p);
    // From the phone's menu at the top, a panel further down comes into view.
    window.setTimeout(() => document.getElementById(p === "report" ? "bx-report" : "bx-filters")?.scrollIntoView({ block: "nearest" }), 0);
    setRepDone("");
    setRepError("");
  };
  const names = () => (namesOn ? hideNames() : askToShowNames("page"));
  // A phone keeps the site, a refresh and this one menu above the sections.
  const pageMenu: MenuItem[] = [
    ...(onLive
      ? []
      : [
          ...(hasCards ? [{ key: "filters", label: activeFilters.length ? `Filters (${activeFilters.length} on)` : "Filters", icon: ICONS.filter, onSelect: () => openPanel("filters") }] : []),
          ...(editing || !hasCards ? [] : [{ key: "report", label: "Create report", icon: ICONS.download, onSelect: () => openPanel("report") }]),
          ...(section === "overview" && !editing ? [{ key: "edit", label: "Edit your cards", icon: ICONS.edit, onSelect: startEditing }] : []),
          { key: "link", label: "Copy a link to this view", icon: ICONS.link, onSelect: () => void copyLink() },
          ...(canReveal ? [{ key: "names", label: namesOn ? "Hide names" : "Show names", icon: namesOn ? ICONS.eyeOff : ICONS.eye, onSelect: names }] : []),
        ]),
    { key: "theme", label: dark ? "Light mode" : "Dark mode", icon: dark ? ICONS.sun : ICONS.moon, onSelect: toggleDark },
    { key: "door", label: "Close the door", icon: ICONS.door, onSelect: door.close },
  ];

  const makePdf = async (base: string) => {
    setRepBusy(true);
    setRepError("");
    setRepDone("");
    try {
      const own: Record<string, string> = {};
      for (const [id, o] of Object.entries(overrides)) {
        const v = o ? widgetFilterParam(o.mode, o.country) : null;
        if (v) own[id] = v;
      }
      const res = await fetch("/api/stats-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          range: filters.range,
          from: filters.custom?.from,
          to: filters.custom?.to,
          mode: filters.mode,
          country: filters.country,
          overrides: own,
          sections: repSecs,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setRepError(
          res.status === 401 || res.status === 404
            ? "Your pass to this page has ended, so the PDF wasn't made. Reload the page and come in again."
            : body?.error ?? "We couldn't make the PDF just now. Please try again."
        );
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `${base}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setRepDone(`Downloaded ${name} · ${repSecs.length === 1 ? "1 section" : `${repSecs.length} sections`} · names as initials`);
    } catch {
      setRepError("We couldn't reach the site, so the PDF wasn't made. Please try again.");
    } finally {
      setRepBusy(false);
    }
  };

  const makeReport = () => {
    if (!repSecs.length || repBusy) return;
    const stamp = formatClinicDateTime(nowMs);
    const base = `moverestore-stats-${envName.toLowerCase()}-${bentoFiltersSlug(filters)}`;
    if (repFmt === "pdf") {
      void makePdf(base);
      return;
    }
    const files = repSecs.map((s) => ({
      name: `${base}-${s}.csv`,
      text: widgetsCsv(BENTO_SECTION_WIDGETS[s].map((id) => widgets[id]), `${scope} · made ${stamp} IST`),
    }));
    const zip = zipFiles(files);
    const blob = new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${base}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setRepDone(`Downloaded ${base}.zip · ${repSecs.length === 1 ? "1 section" : `${repSecs.length} sections`} · ${stamp} IST`);
  };

  const card = (id: BentoWidgetId, index: number) => {
    const { span, tablet, shape } = placed.get(id) ?? { span: 6 as BentoSpan, tablet: 6, shape: "full" as CardShape };
    const tint = (section === "overview" ? BENTO_HOME.find((w) => w.id === id)?.tint : undefined) ?? bentoTile(id).tint;
    return (
      <BentoCard
        // Its own state starts over when a phone turns wide: a closed card there is an open one here.
        key={closedOnPhone.has(id) ? `${id}:closed` : id}
        data={shown[id]}
        shape={closedOnPhone.has(id) ? "fold" : shape}
        span={span}
        tint={shape === "full" && !closedOnPhone.has(id) ? tint : "card"}
        extraClass={[`bx-t${tablet}`, BENTO_KPI_WIDGETS.includes(id) ? "bx-kpi" : "", dragId === id ? "bx-dragging" : "", dropId === id ? "bx-dropping" : ""].filter(Boolean).join(" ")}
        showArrow={section === "overview"}
        onOpenSection={() => goSection(bentoWidgetSection(id))}
        override={overrides[id] ?? null}
        filterOpen={filterOpen === id}
        onToggleFilter={() => setFilterOpen(filterOpen === id ? "" : id)}
        onSetFilter={(m, c) => setWidgetFilter(id, m, c)}
        onRetry={refreshNow}
        drill={drills[id] ?? null}
        onExpand={() => setExpanded(id)}
        onCsv={() => downloadWidgetCsv(id)}
        onRemoveHome={section === "overview" && !editing ? () => removeFromHomeNow(id) : null}
        eye={canReveal && shown[id].hasNames ? { on: namesOn, onClick: () => (namesOn ? hideNames() : askToShowNames(id)) } : null}
        edit={
          editing
            ? {
                place: index + 1,
                count: visible.length,
                span,
                onMove: (d) => moveBy(id, d),
                onSize: (sp, name) => resize(id, sp, name),
                onRemove: () => removeFromHome(id),
                onDragStart: () => setDragId(id),
                onDragEnd: () => {
                  setDragId(null);
                  setDropId(null);
                },
                onDragOver: () => dragId && dragId !== id && setDropId(id),
                onDrop: () => dropOn(id),
              }
            : null
        }
      />
    );
  };

  const range = <RangePicker key={`${section}:${shownFilters.range}:${shownFilters.custom?.from ?? ""}:${shownFilters.custom?.to ?? ""}`} filters={shownFilters} nowMs={nowMs} onPick={pickRange} />;
  const linkButton = (
    <button type="button" className="bx-iconbtn bx-wideonly" aria-label="Copy a link to this view" title="Copy a link to this view" onClick={copyLink} data-testid="stats-copy-link">
      <Icon d={ICONS.link} size={17} />
    </button>
  );
  const namesButton = canReveal && (
    <button
      type="button"
      className="bx-pillbtn bx-wideonly"
      aria-pressed={namesOn}
      disabled={namesBusy}
      onClick={names}
    >
      <Icon d={namesOn ? ICONS.eyeOff : ICONS.eye} size={16} />
      {namesOn ? "Hide names" : "Show names"}
    </button>
  );
  // What works on cards: the filters, the order of one's own, and a report.
  const cardButtons = (
    <>
      <button
        type="button"
        className="bx-pillbtn bx-wideonly"
        aria-expanded={panel === "filters"}
        aria-controls="bx-filters"
        onClick={() => openPanel("filters")}
        data-testid="stats-filters"
      >
        <Icon d={ICONS.filter} size={16} />
        Filters
        {activeFilters.length > 0 && (
          <span className="bx-count" aria-label={`${activeFilters.length} on`}>
            {activeFilters.length}
          </span>
        )}
      </button>
      {linkButton}
      {section === "overview" && !editing && (
        <button type="button" className="bx-pillbtn bx-wideonly" onClick={startEditing} data-testid="stats-edit">
          <Icon d={ICONS.edit} size={16} />
          Edit
        </button>
      )}
      <button type="button" className="bx-pillbtn dark bx-wideonly" aria-expanded={panel === "report"} disabled={editing} onClick={() => openPanel("report")}>
        Create report
      </button>
    </>
  );

  return (
    <div className="bento" data-theme={dark ? "dark" : "light"} style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}>
      <div className="bx-outer">
        <div className="bx-shell" data-testid="stats-board">
          {/* A thin bar across the top while new figures are on their way: a filter, a refresh, a retry. */}
          <div className={`bx-progress${pending ? " on" : ""}`} aria-hidden="true" />
          <header className="bx-header">
            <div className="bx-row">
              <span className="bx-logo">
                <span className="bx-logo-mark">
                  <Icon d={ICONS.logo} />
                </span>
                <span className="bx-logo-text">
                  <strong>MoveRestore</strong>
                  <span>Stats</span>
                </span>
              </span>
              {/* Only the site these figures come from: staging says its data is test data. */}
              <span className={`bx-env ${envName === "Staging" ? "staging" : "live"}`} data-testid="stats-env">
                <span className="bx-envdot" aria-hidden="true" />
                <span className="bx-srnote">Figures from </span>
                {envName === "Staging" ? "Staging · test data" : "Production"}
              </span>
            </div>
            <span className={`bx-livepill${refresh.state === "failed" ? " bx-livefailed" : ""}`} data-testid="stats-live-pill">
              <span className="bx-livedot" aria-hidden="true" />
              {activeNow !== null ? `Live · ${activeNow.toLocaleString("en-IN")} active now` : "Live · can't tell right now"}
              {refresh.state === "failed" ? (
                <span className="bx-chip amber" role="status">{`Couldn't refresh · figures from ${formatClinicTime(nowMs)}`}</span>
              ) : (
                <UpdatedAgo key={onLive && liveRead ? liveRead.asOfMs : nowMs} />
              )}
            </span>
            <div className="bx-row" style={{ gap: 8 }}>
              <button
                type="button"
                className={`bx-iconbtn${refresh.state === "busy" ? " spin" : ""}`}
                aria-label={refresh.state === "busy" ? "Refreshing the figures" : "Refresh the figures"}
                title="Refresh the figures"
                aria-busy={refresh.state === "busy" || undefined}
                onClick={refreshNow}
                data-testid="stats-refresh"
              >
                <Icon d={ICONS.refresh} size={17} />
              </button>
              <button type="button" className="bx-iconbtn sq bx-wideonly" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleDark}>
                <Icon d={dark ? ICONS.sun : ICONS.moon} />
              </button>
              {viewerInitials ? (
                <span className="bx-avatar bx-wideonly" role="img" aria-label="Signed in as an admin">{viewerInitials}</span>
              ) : (
                <span className="bx-avatar bx-wideonly" role="img" aria-label="MoveRestore">MR</span>
              )}
              <span className="bx-wideonly">
                <StatsCloseDoor closing={door.closing} onClose={door.close} />
              </span>
              <span className="bx-phoneonly">
                <WidgetMenu title="this page" items={pageMenu} testId="stats-page-menu" />
              </span>
            </div>
            {door.problem && (
              <p role="alert" className="bx-error bx-doorproblem">
                {door.problem}
              </p>
            )}
          </header>

          <div className="bx-body">
            <nav className="bx-nav bx-side" aria-label="Stats sections">
              <SectionMenu section={section} badge={badge} onGo={goSection} />
            </nav>

            <main className={`bx-main${pending ? " bx-busy" : ""}`} aria-busy={pending || undefined}>
              <div className="bx-top">
                <div className="bx-heading">
                  {report && (
                    <button type="button" className="bx-pillbtn st-back" onClick={() => openReport(null)}>
                      ← All reports
                    </button>
                  )}
                  <h1 className="bx-title" tabIndex={-1} ref={titleRef}>{title}</h1>
                  <p className="bx-when" data-testid="stats-when">{when}</p>
                  {namesOn && <span className="bx-chip amber" data-testid="stats-names-on">{`Names shown until ${formatClinicTime(namesUntil)}`}</span>}
                </div>
                {(section !== "settings" && section !== "liveview" && (section !== "reports" || report)) && (
                  <div className="bx-controls">
                    {section !== "overview" && range}
                    {section === "overview" ? null : hasCards ? cardButtons : linkButton}
                    {namesButton}
                  </div>
                )}
              </div>

              {!onLive && panel === "names" && canReveal && !namesOn && (
                <section className="bx-panel bx-noprint" aria-labelledby="bx-names-title">
                  <h2 id="bx-names-title">Show full names?</h2>
                  <p>{`Full names replace initials for you, in this browser, for the next 15 minutes. Your name and the time go in the admin activity log.`}</p>
                  <div className="bx-row">
                    <button type="button" className="bx-pillbtn dark" onClick={showNames} disabled={namesBusy}>
                      {namesBusy ? "Showing…" : "Show names"}
                    </button>
                    <button type="button" className="bx-pillbtn" onClick={() => setPanel("")} disabled={namesBusy}>
                      Cancel
                    </button>
                  </div>
                  {namesError && <p role="alert">{namesError}</p>}
                </section>
              )}

              {section === "overview" && (
                <>
                  <TodayScreen today={today} onGo={goFromToday} onRetry={refreshNow} />
                  <div className="bx-top st-second">
                    <div className="bx-heading">
                      <h2>Your cards</h2>
                      <p className="bx-when">{`${periodText(filters, nowMs)} · all times IST`}</p>
                    </div>
                    <div className="bx-controls">
                      {range}
                      {cardButtons}
                    </div>
                  </div>
                </>
              )}
              {section === "visitors" && <VisitorsScreen data={people.visitors.data} show={showing} onShow={setShowing} onRetry={refreshNow} />}
              {section === "registrations" && <RegistrationsScreen data={people.registrations.data} onRetry={refreshNow} />}
              {section === "settings" && <SettingsScreen groups={settings} onRetry={refreshNow} />}
              {section === "reports" && !report && <ReportsList onOpen={openReport} />}

              {((hasCards && activeFilters.length > 0) || linkNote) && (
                <div className="bx-activebar">
                  {hasCards && activeFilters.length > 0 && (
                    <ul className="bx-fchips" aria-label="Filters on">
                      {activeFilters.map((f) => (
                        <li key={f.key}>
                          <button type="button" className="bx-fchip" onClick={f.remove} aria-label={`Remove the filter ${f.label}`}>
                            {f.label}
                            <Icon d={ICONS.close} size={13} />
                          </button>
                        </li>
                      ))}
                      {activeFilters.length > 1 && (
                        <li>
                          <button type="button" className="bx-fchip plain" onClick={clearFilters}>
                            Clear all
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                  <p className="bx-label" role="status" data-testid="stats-link-note">
                    {linkNote}
                  </p>
                </div>
              )}

              {hasCards && panel === "filters" && (
                <section className="bx-panel bx-noprint" id="bx-filters" aria-labelledby="bx-filters-title" data-testid="stats-filters-panel">
                  <div className="bx-editbar-row">
                    <h2 id="bx-filters-title">Filters for every card</h2>
                    <button type="button" className="bx-iconbtn" aria-label="Close the filters" onClick={() => setPanel("")}>
                      <Icon d={ICONS.close} size={16} />
                    </button>
                  </div>
                  <fieldset className="bx-fieldset">
                    <legend className="bx-label">Mode</legend>
                    <div className="bx-pillrow">
                      {BENTO_MODES.map((m) => (
                        <button key={m.key} type="button" className="bx-pick" aria-pressed={filters.mode === m.key} onClick={() => setFilter("mode", m.key, "all")}>
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="bx-fieldset">
                    <legend className="bx-label">Country</legend>
                    <div className="bx-pillrow">
                      {BENTO_COUNTRIES.map((c) => (
                        <button key={c.key} type="button" className="bx-pick" aria-pressed={filters.country === c.key} onClick={() => setFilter("country", c.key, "all")}>
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  {activeFilters.length > 0 && (
                    <button type="button" className="bx-pick" style={{ alignSelf: "flex-start" }} onClick={clearFilters}>
                      Clear every filter
                    </button>
                  )}
                </section>
              )}

              {editing && draft && (
                <section className="bx-panel bx-editbar" aria-labelledby="bx-edit-title" data-testid="stats-editbar">
                  <div className="bx-editbar-row">
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <h2 id="bx-edit-title">Editing your cards</h2>
                      <p>Drag a card by its handle, or use the arrows. Pick a size, or remove it. Saved in this browser when you press Done.</p>
                    </div>
                    <div className="bx-row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <button type="button" className="bx-pillbtn" aria-expanded={showAdd} onClick={() => setShowAdd(!showAdd)}>
                        <Icon d={ICONS.plus} size={16} />
                        Add cards
                      </button>
                      <button type="button" className="bx-pillbtn" onClick={resetHome} disabled={isDefaultHomeLayout(draft)}>
                        Reset to default
                      </button>
                      <button type="button" className="bx-pillbtn" onClick={cancelEditing}>
                        Cancel
                      </button>
                      <button type="button" className="bx-pillbtn dark" onClick={finishEditing}>
                        Done
                      </button>
                    </div>
                  </div>
                  {showAdd && (
                    <div className="bx-addlist" role="group" aria-label="Cards you can add to Today">
                      {widgetsOffHome(draft).length === 0 ? (
                        <p>Every card is already on Today.</p>
                      ) : (
                        widgetsOffHome(draft).map((g) => (
                          <div key={g.section} className="bx-addgroup">
                            <span className="bx-label">{sectionWord(g.section)}</span>
                            <div className="bx-pillrow">
                              {g.ids.map((id) => (
                                <button key={id} type="button" className="bx-pick" onClick={() => addToHome(id)} aria-label={`Add ${titleOf(id)} to Today`}>
                                  <Icon d={ICONS.plus} size={14} /> {titleOf(id)}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </section>
              )}
              <p className="bx-srnote" role="status">{editNote}</p>
              {homeUndo && section === "overview" && !editing && (
                <div className="bx-undo" role="status" data-testid="stats-home-undo">
                  <span>{homeUndo.text}</span>
                  <button type="button" className="bx-pick" onClick={undoHome}>
                    Undo
                  </button>
                  <button type="button" className="bx-iconbtn" aria-label="Dismiss" onClick={() => setHomeUndo(null)}>
                    <Icon d={ICONS.close} size={14} />
                  </button>
                </div>
              )}

              {hasCards && panel === "report" && (
                <section className="bx-panel bx-noprint" id="bx-report" aria-labelledby="bx-rep-title">
                  <h2 id="bx-rep-title">Create a report</h2>
                  <p>{`The figures on this page, as they stand: ${scope}.`}</p>
                  <div className="bx-pillrow" role="group" aria-label="Sections in the report">
                    {BENTO_REPORT_SECTIONS.map((s) => (
                      <button key={s} type="button" className="bx-pick" aria-pressed={repSecs.includes(s)} onClick={() => { setRepSecs(repSecs.includes(s) ? repSecs.filter((x) => x !== s) : [...repSecs, s]); setRepDone(""); }}>
                        {bentoReportLabel(s)}
                      </button>
                    ))}
                  </div>
                  <div className="bx-pillrow" role="group" aria-label="Report format">
                    <button type="button" className="bx-pick" aria-pressed={repFmt === "pdf"} onClick={() => { setRepFmt("pdf"); setRepDone(""); }}>
                      PDF
                    </button>
                    <button type="button" className="bx-pick" aria-pressed={repFmt === "csv"} onClick={() => { setRepFmt("csv"); setRepDone(""); }}>
                      CSV (one file per section)
                    </button>
                  </div>
                  <p>{repFmt === "pdf" ? "On the clinic's letterhead, laid out like the data exports. Names print as initials." : "Every figure as a row, ready for a spreadsheet."}</p>
                  <div className="bx-row">
                    <button type="button" className="bx-pillbtn dark" onClick={makeReport} disabled={!repSecs.length || repBusy} aria-describedby="bx-rep-count">
                      {repBusy ? "Making the PDF…" : repFmt === "pdf" ? "Download the PDF" : "Download the CSVs"}
                    </button>
                    <span id="bx-rep-count" className="bx-label">
                      {repSecs.length ? (repSecs.length === 1 ? "1 section" : `${repSecs.length} sections`) : "Pick at least one section"}
                    </span>
                  </div>
                  <p role="status">{repDone}</p>
                  {repError && <p role="alert" className="bx-error">{repError}</p>}
                </section>
              )}

              {onLive && (
                <div data-testid="stats-section-liveview">
                  <LiveView dark={dark} askAgain={nowMs} onSection={goSection} onFigures={keepLiveRead} onDoorEnded={doorEnded} />
                </div>
              )}
              {section === "visitors" && <h2 className="st-h2">Everybody, taken together</h2>}
              {section === "registrations" && <h2 className="st-h2">Accounts and approvals</h2>}
              {section !== "liveview" && section !== "settings" && (section !== "reports" || report) && <div className={`bx-grid${editing ? " bx-editing" : ""}${section === "analytics" ? " bx-analytics" : ""}`} data-testid={`stats-section-${section}`}>
                {stacked.map((id) => card(id, visible.indexOf(id)))}
                {waiting.length > 0 && (
                  <section className="bx-card bx-s12 bx-t6 t-card" aria-labelledby="bx-w-waiting" data-testid="stats-not-connected">
                    <div className="bx-cardhd">
                      <h2 id="bx-w-waiting">Not connected yet</h2>
                    </div>
                    <ul className="bx-waiting">
                      {waiting.map((w) => (
                        <li key={w.note}>
                          <p>{w.note}</p>
                          <p className="bx-label">{`Will show here: ${w.titles.join(", ")}.`}</p>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {editing && (
                  <div
                    className={`bx-dropend bx-s12${dropId === "end" ? " bx-dropping" : ""}`}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      setDropId("end");
                    }}
                    onDragLeave={() => setDropId(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn("end");
                    }}
                  >
                    {visible.length === 0 ? "No cards yet. Add some from the bar above." : "Drop a card here to move it to the end"}
                  </div>
                )}
              </div>}
            </main>
          </div>
        </div>
      </div>
      <nav className="bx-tabbar" aria-label="Stats sections">
        {PHONE_TABS.map((t) => (
          <button key={t.id} type="button" aria-current={t.id === section ? "page" : undefined} onClick={() => goSection(t.id)}>
            <Icon d={ICONS[t.id]} size={23} />
            {t.label}
          </button>
        ))}
        <button type="button" aria-haspopup="dialog" aria-expanded={menuOpen} aria-current={PHONE_TABS.some((t) => t.id === section) ? undefined : "page"} onClick={() => setMenuOpen(true)}>
          <Icon d={ICONS.menu} size={23} />
          More
        </button>
      </nav>
      {menuOpen && (
        <MoreSheet
          onClose={() => setMenuOpen(false)}
          section={section}
          badge={badge}
          onGo={(id) => {
            setMenuOpen(false);
            goSection(id);
          }}
        />
      )}
      {expanded && (
        <ExpandedWidget
          data={shown[expanded]}
          drill={drills[expanded] ?? null}
          onRetry={refreshNow}
          onClose={() => setExpanded(null)}
        />
      )}
    </div>
  );
}

/** Every section in its group, as the sidebar and the phone's "More" both list them. */
function SectionMenu({ section, badge, onGo }: { section: BentoSection; badge: (id: BentoSection) => string | undefined; onGo: (id: BentoSection) => void }) {
  return BENTO_SECTION_GROUPS.map((group) => (
    <div key={group} className="bx-navgroup" role="group" aria-label={group}>
      <span className="bx-navhead" aria-hidden="true">{group}</span>
      {BENTO_SECTIONS.filter((s) => s.group === group).map((s) => (
        <button key={s.id} type="button" className="bx-navbtn" aria-current={s.id === section ? "page" : undefined} onClick={() => onGo(s.id)}>
          <span className="bx-navchip">
            <Icon d={ICONS[s.id]} />
          </span>
          <span className="bx-navlabel">{s.label}</span>
          {badge(s.id) && (
            <span className="bx-badge" title={`${badge(s.id)} ${BADGE_MEANINGS[s.id] ?? ""}`.trim()}>
              {badge(s.id)}
              {BADGE_MEANINGS[s.id] && <span className="bx-srnote">{` ${BADGE_MEANINGS[s.id]}`}</span>}
            </span>
          )}
        </button>
      ))}
    </div>
  ));
}

function MoreSheet({ onClose, ...menu }: { onClose: () => void; section: BentoSection; badge: (id: BentoSection) => string | undefined; onGo: (id: BentoSection) => void }) {
  const { panelRef, dialogProps } = useDialogChrome({ onClose, label: "All sections" });
  return (
    <div className="st-sheetwrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panelRef} {...dialogProps} tabIndex={-1} className="st-sheet st-more-sheet" data-testid="stats-more">
        <button type="button" className="bx-iconbtn" aria-label="Close" onClick={onClose}>
          <Icon d={ICONS.close} size={16} />
        </button>
        <SectionMenu {...menu} />
      </div>
    </div>
  );
}

/** One widget across the whole screen, in a dialog, to read a long list or a wide chart. */
function ExpandedWidget({ data, drill, onRetry, onClose }: { data: BentoWidgetData; drill: StatsDrillLink | null; onRetry: () => void; onClose: () => void }) {
  const headId = `bx-x-${data.id}`;
  const { panelRef, dialogProps } = useDialogChrome({ onClose, labelledBy: headId });
  const [pane, setPane] = useState(0);
  const current = data.panes[Math.min(pane, data.panes.length - 1)];
  return (
    <div className="bx-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panelRef} {...dialogProps} tabIndex={-1} className="bx-card t-card bx-modal-panel" data-testid="stats-expanded">
        <div className="bx-cardhd">
          <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <h2 id={headId}>{data.title}</h2>
            {(current.subtitle ?? data.subtitle) && <span className="bx-sub">{current.subtitle ?? data.subtitle}</span>}
          </div>
          <span className="bx-cardbtns">
            {drill && (
              <a className="bx-pillbtn" href={drill.href} target="_blank" rel="noopener noreferrer">
                {`Open ${drill.label}`}
                <Icon d={ICONS.external} size={14} />
                <span className="bx-srnote"> (opens in a new tab)</span>
              </a>
            )}
            <button type="button" className="bx-iconbtn" aria-label={`Close ${data.title}`} onClick={onClose}>
              <Icon d={ICONS.close} size={17} />
            </button>
          </span>
        </div>
        {data.panes.length > 1 && (
          <div className="bx-tabs" role="group" aria-label={`${data.title} view`}>
            {data.panes.map((p, i) => (
              <button key={p.label} type="button" aria-pressed={i === pane} onClick={() => setPane(i)}>
                {p.label}
              </button>
            ))}
          </div>
        )}
        <BentoBlocks blocks={current.blocks} onRetry={onRetry} />
      </div>
    </div>
  );
}

/**
 * A widget's ⋯ menu: everything one can do with it, in one place. A
 * disclosure (a button and the list it shows), closed by Escape, by a click
 * elsewhere and by choosing; focus goes back to the button.
 */
type MenuItem = { key: string; label: string; icon: string; onSelect: () => void } | { key: string; label: string; icon: string; href: string };

function WidgetMenu({ title, items, onOpenChange, testId = "stats-widget-menu" }: { title: string; items: MenuItem[]; onOpenChange?: (open: boolean) => void; testId?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = `bx-menu-${title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
  const setBoth = useCallback(
    (v: boolean) => {
      setOpen(v);
      onOpenChange?.(v);
    },
    [onOpenChange]
  );
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setBoth(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setBoth(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setBoth]);
  if (items.length === 0) return null;
  return (
    <span className="bx-menuwrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="bx-iconbtn"
        aria-label={`More for ${title}`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setBoth(!open)}
        data-testid={testId}
      >
        <Icon d={ICONS.more} size={18} />
      </button>
      {open && (
        <ul className="bx-menu" id={listId} aria-label={`What you can do with ${title}`}>
          {items.map((it) => (
            <li key={it.key}>
              {"href" in it ? (
                <a href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => setBoth(false)}>
                  <Icon d={it.icon} size={16} />
                  <span>{it.label}</span>
                  <span className="bx-srnote"> (opens in a new tab)</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBoth(false);
                    button.current?.focus();
                    it.onSelect();
                  }}
                >
                  <Icon d={it.icon} size={16} />
                  <span>{it.label}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

/** "· updated 12 s ago", counting up from the moment the figures arrived. */
function UpdatedAgo() {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return <span className="bx-updated">{s < 5 ? "· updated just now" : s < 60 ? `· updated ${s} s ago` : `· updated ${Math.floor(s / 60)} min ago`}</span>;
}

function BentoCard({
  data,
  shape,
  span,
  tint,
  extraClass,
  showArrow,
  onOpenSection,
  override,
  filterOpen,
  onToggleFilter,
  onSetFilter,
  onRetry,
  drill,
  onExpand,
  onCsv,
  onRemoveHome,
  eye,
  edit,
}: {
  data: BentoWidgetData;
  /** "line" says its one sentence, "fold" is a line that opens, "full" is the card as built. */
  shape: CardShape;
  span: number;
  tint: string;
  extraClass: string;
  showArrow: boolean;
  onOpenSection: () => void;
  override: { mode: BentoMode; country: BentoCountry } | null;
  filterOpen: boolean;
  onToggleFilter: () => void;
  onSetFilter: (m: BentoMode, c: BentoCountry) => void;
  onRetry: () => void;
  /** Where this widget's rows live in the back office (admins only). */
  drill: StatsDrillLink | null;
  onExpand: () => void;
  onCsv: () => void;
  /** Present on Home outside Edit mode. */
  onRemoveHome: (() => void) | null;
  eye: { on: boolean; onClick: () => void } | null;
  /** Present while Home is being edited. */
  edit: {
    place: number;
    count: number;
    span: BentoSpan;
    onMove: (delta: -1 | 1) => void;
    onSize: (span: BentoSpan, name: string) => void;
    onRemove: () => void;
    onDragStart: () => void;
    onDragEnd: () => void;
    onDragOver: () => void;
    onDrop: () => void;
  } | null;
}) {
  const [pane, setPane] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // A card with its own filter opens itself, so the filter is seen to be on.
  const [open, setOpen] = useState(!!override);
  const folds = shape === "fold" && !edit;
  const line = shape === "line" && !edit && !override && !filterOpen;
  const closed = line || (folds && !open);
  const summary = closed ? widgetSummary(data) : null;
  const current = data.panes[Math.min(pane, data.panes.length - 1)];
  const headId = `bx-w-${data.id}`;
  const sectionName = BENTO_SECTIONS.find((x) => x.id === bentoWidgetSection(data.id))?.label ?? "its section";
  const menu = [
    { key: "expand", label: "Expand", icon: ICONS.expand, onSelect: onExpand },
    ...(showArrow ? [{ key: "section", label: `Open in ${sectionName}`, icon: ICONS.arrow, onSelect: onOpenSection }] : []),
    ...(data.filterable ? [{ key: "filter", label: override ? "Change this card's filter" : "Filter this card only", icon: ICONS.filter, onSelect: onToggleFilter }] : []),
    { key: "csv", label: "Download as CSV", icon: ICONS.download, onSelect: onCsv },
    ...(drill ? [{ key: "drill", label: `Open ${drill.label} in the admin`, icon: ICONS.external, href: drill.href }] : []),
    ...(eye ? [{ key: "names", label: eye.on ? "Hide names" : "Show names", icon: eye.on ? ICONS.eyeOff : ICONS.eye, onSelect: eye.onClick }] : []),
    ...(onRemoveHome ? [{ key: "remove", label: "Remove from Today", icon: ICONS.close, onSelect: onRemoveHome }] : []),
  ];
  const size = edit ? homeSizeOf(edit.span) : null;
  const subtitle = current.subtitle ?? data.subtitle;
  const mode = override?.mode ?? "all";
  const country = override?.country ?? "all";
  const note = [mode === "online" ? "Online" : mode === "home" ? "Home visit" : null, country === "india" ? "India" : country === "abroad" ? "Outside India" : null].filter(Boolean).join(" · ");
  return (
    <section
      className={`bx-card bx-s${span} t-${tint} ${extraClass}${edit ? " bx-card-edit" : ""}${folds ? ` bx-fold${open ? " bx-open" : ""}` : ""}${closed ? " bx-closed" : ""}${menuOpen ? " bx-menuopen" : ""}`}
      aria-labelledby={headId}
      data-widget={data.id}
      draggable={edit ? true : undefined}
      onDragStart={
        edit
          ? (e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", data.id);
              edit.onDragStart();
            }
          : undefined
      }
      onDragEnd={edit ? edit.onDragEnd : undefined}
      onDragOver={
        edit
          ? (e) => {
              e.preventDefault();
              edit.onDragOver();
            }
          : undefined
      }
      onDrop={
        edit
          ? (e) => {
              e.preventDefault();
              edit.onDrop();
            }
          : undefined
      }
    >
      {edit && (
        <div className="bx-edittools" role="group" aria-label={`Arrange ${data.title}`}>
          <span className="bx-grip" aria-hidden="true" title="Drag to move">
            <Icon d={ICONS.grip} size={18} />
          </span>
          <span className="bx-label">{`${edit.place} of ${edit.count}`}</span>
          <button type="button" className="bx-iconbtn" aria-label={`Move ${data.title} earlier`} disabled={edit.place === 1} onClick={() => edit.onMove(-1)} data-edit-focus={`${data.id}:up`}>
            <Icon d={ICONS.up} size={16} />
          </button>
          <button type="button" className="bx-iconbtn" aria-label={`Move ${data.title} later`} disabled={edit.place === edit.count} onClick={() => edit.onMove(1)} data-edit-focus={`${data.id}:down`}>
            <Icon d={ICONS.down} size={16} />
          </button>
          <span className="bx-seg bx-sizes" role="group" aria-label={`Size of ${data.title}`}>
            {HOME_SIZES.map((sz) => (
              <button key={sz.key} type="button" aria-pressed={size === sz.key} aria-label={`${sz.name}`} title={sz.name} onClick={() => edit.onSize(sz.span, sz.name)}>
                {sz.label}
              </button>
            ))}
          </span>
          <button type="button" className="bx-iconbtn bx-remove" aria-label={`Remove ${data.title} from Today`} onClick={edit.onRemove}>
            <Icon d={ICONS.close} size={16} />
          </button>
        </div>
      )}
      <div className="bx-cardhd">
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <h2 id={headId}>
            {folds ? (
              <button type="button" className="bx-foldbtn" aria-expanded={open} aria-controls={open ? `${headId}-body` : undefined} onClick={() => setOpen(!open)}>
                {data.title}
              </button>
            ) : (
              data.title
            )}
          </h2>
          {summary ? (
            <span className="bx-foldline">
              {summary.tone && <span className={`bx-dot tone-${summary.tone}`} aria-hidden="true" />}
              {summary.text}
            </span>
          ) : (
            subtitle && <span className="bx-sub">{subtitle}</span>
          )}
        </div>
        <span className="bx-cardbtns" hidden={!!edit}>
          {!edit && !(folds && !open) && <WidgetMenu title={data.title} items={menu} onOpenChange={setMenuOpen} />}
          {folds && (
            <span className="bx-foldmark" aria-hidden="true">
              <Icon d={ICONS.chevron} size={18} />
            </span>
          )}
        </span>
      </div>
      {override && !filterOpen && <span className="bx-chip indigo" style={{ alignSelf: "flex-start" }}>{`Only this card: ${note}`}</span>}
      {filterOpen && (
        <div className="bx-filter" role="group" aria-label={`Filters for ${data.title}`}>
          <span className="bx-sub">Only for this card · overrides the page filter</span>
          <div className="bx-pillrow">
            {BENTO_MODES.map((m) => (
              <button key={m.key} type="button" className="bx-pick" aria-pressed={mode === m.key} onClick={() => onSetFilter(m.key, country)}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="bx-pillrow">
            {BENTO_COUNTRIES.map((c) => (
              <button key={c.key} type="button" className="bx-pick" aria-pressed={country === c.key} onClick={() => onSetFilter(mode, c.key)}>
                {c.label}
              </button>
            ))}
          </div>
          {override && (
            <button type="button" className="bx-pick" style={{ alignSelf: "flex-start" }} onClick={() => onSetFilter("all", "all")}>
              Use the page filter again
            </button>
          )}
        </div>
      )}
      {!closed && (
        <div className="bx-cardbody" id={`${headId}-body`} inert={edit ? true : undefined}>
          {data.panes.length > 1 && (
            <div className="bx-tabs" role="group" aria-label={`${data.title} view`}>
              {data.panes.map((p, i) => (
                <button key={p.label} type="button" aria-pressed={i === pane} onClick={() => setPane(i)}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <BentoBlocks blocks={current.blocks} onRetry={onRetry} figureLink={edit ? null : drill} />
        </div>
      )}
    </section>
  );
}

