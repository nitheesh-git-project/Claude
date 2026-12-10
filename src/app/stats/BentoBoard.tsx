"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BENTO_COUNTRIES,
  BENTO_MODES,
  BENTO_NOT_HOME,
  BENTO_RANGES,
  BENTO_SECTION_WIDGETS,
  BENTO_SECTIONS,
  BENTO_WIDGET_TITLES,
  bentoRangeLabel,
  bentoTile,
  bentoVisibleWidgets,
  bentoWidgetSection,
  BENTO_HOME_COMPACT,
  parseBentoSection,
  parsePinnedWidgets,
  widgetFilterParam,
  type BentoCountry,
  type BentoFilters,
  type BentoMode,
  type BentoSection,
  type BentoWidgetId,
} from "@/lib/statsBento";
import { widgetsCsv, zipFiles, type BentoWidgetData } from "@/lib/statsBentoBlocks";
import { formatClinicDateTime, formatClinicTime } from "@/lib/formatDateTime";
import { BentoBlocks } from "./BentoBlocks";
import StatsCloseDoor from "./StatsCloseDoor";

// The stats page behind the door, as the chosen Bento canvas: a labelled
// sidebar of sections, one set of filters for every widget (range, mode,
// country), Home with money and orders first, and every widget in its own
// section. The figures arrive built on the server (statsBento*.ts); this file
// only arranges them, remembers the viewer's theme and pinned widgets in this
// browser, and writes reports from the same figures it shows.

const THEME_KEY = "mr-stats-theme";
const PINS_KEY = "mr-stats-pins";
const REFRESH_MS = 60_000;

const ICONS: Record<string, string> = {
  overview: "M3 11l9-7 9 7M5 9.5V20h14V9.5",
  live: "M12 13a1.5 1.5 0 100-3 1.5 1.5 0 000 3M7.5 7.5a6.4 6.4 0 000 8M16.5 7.5a6.4 6.4 0 010 8M4.6 4.6a10.5 10.5 0 000 13.8M19.4 4.6a10.5 10.5 0 010 13.8",
  people: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.5 3.5 0 010 6.5M18 14.8c2 .7 3.2 2.4 3.5 5.2",
  sessions: "M4 6.5h16V20H4zM4 10.5h16M8.5 3v4M15.5 3v4",
  money: "M3 6.5h18v11H3zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5M6.5 9.5v5M17.5 9.5v5",
  catalog: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  trust: "M12 3l8 3v6c0 4.8-3.4 7.9-8 9-4.6-1.1-8-4.2-8-9V6zM8.8 12l2.2 2.2 4.3-4.4",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4",
  health: "M3 12h4l2.5-6 5 12 2.5-6h4",
  filter: "M4 6h16M7 12h10M10 18h4",
  arrow: "M7 17L17 7M9 7h8v8",
  bell: "M6 9a6 6 0 1112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2 2 0 004 0",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  plus: "M12 5v14M5 12h14",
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

const REPORT_SECTIONS: Exclude<BentoSection, "overview">[] = ["money", "sessions", "people", "live", "catalog", "trust", "health", "settings"];

function sectionWord(s: BentoSection): string {
  return BENTO_SECTIONS.find((x) => x.id === s)?.label ?? s;
}

export type BentoBoardProps = {
  widgets: Record<BentoWidgetId, BentoWidgetData>;
  filters: BentoFilters;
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
};

export default function BentoBoard({ widgets, filters, overrides, badges, envName, live, nowMs, belowDebugBar, canReveal, namesUntil, viewerInitials }: BentoBoardProps) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const section = parseBentoSection(params.get("s"));
  const [dark, setDark] = useState(false);
  const [pins, setPins] = useState<BentoWidgetId[]>([]);
  const [panel, setPanel] = useState<"" | "add" | "report" | "names">("");
  const [revealFrom, setRevealFrom] = useState<BentoWidgetId | "page">("page");
  const [namesBusy, setNamesBusy] = useState(false);
  const [namesError, setNamesError] = useState("");
  const [filterOpen, setFilterOpen] = useState<BentoWidgetId | "">("");
  const [repSecs, setRepSecs] = useState<Exclude<BentoSection, "overview">[]>(["money", "sessions", "people"]);
  const [repFmt, setRepFmt] = useState<"pdf" | "csv">("pdf");
  const [repDone, setRepDone] = useState("");
  const [printing, setPrinting] = useState<Exclude<BentoSection, "overview">[] | null>(null);

  // This browser's own choices, read once it is in the browser.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from storage after mount
      setDark(window.localStorage.getItem(THEME_KEY) === "dark");
      setPins(parsePinnedWidgets(window.localStorage.getItem(PINS_KEY)));
    } catch {
      // Storage blocked: light theme, nothing pinned.
    }
  }, []);

  // Live figures stay live: a fresh read once a minute while the tab is shown.
  useEffect(() => {
    if (section !== "overview" && section !== "live") return;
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

  // "Create report" as a PDF: print only the chosen sections, then put the page back.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener("afterprint", done, { once: true });
    const t = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", done);
    };
  }, [printing]);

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

  const goSection = (s: BentoSection) => {
    setFilterOpen("");
    setUrl((p) => (s === "overview" ? p.delete("s") : p.set("s", s)), false);
    window.scrollTo({ top: 0 });
  };

  const setFilter = (key: "range" | "mode" | "country", value: string, fallback: string) =>
    setUrl((p) => (value === fallback ? p.delete(key) : p.set(key, value)), true);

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

  const togglePin = (id: BentoWidgetId) => {
    const next = pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];
    setPins(next);
    try {
      window.localStorage.setItem(PINS_KEY, JSON.stringify(next));
    } catch {
      // Not remembered; still pinned for now.
    }
  };

  const visible = bentoVisibleWidgets(section, pins, false);
  const filterWords = [
    filters.mode === "online" ? "Online" : filters.mode === "home" ? "Home visits" : null,
    filters.country === "india" ? "India" : filters.country === "abroad" ? "Outside India" : null,
  ].filter(Boolean);
  const scope = [envName, bentoRangeLabel(filters.range), filterWords.join(" · ") || "every mode and country"].join(" · ");
  const title = section === "overview" ? "Stats dashboard" : sectionWord(section);

  const makeReport = () => {
    if (!repSecs.length) return;
    const stamp = formatClinicDateTime(nowMs);
    const base = `moverestore-stats-${envName.toLowerCase()}-${filters.range}`;
    if (repFmt === "pdf") {
      setPrinting(repSecs);
      setRepDone(`Your browser's print window is open: choose "Save as PDF". Made ${stamp} IST.`);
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

  const card = (id: BentoWidgetId, inPrint = false) => {
    const tile = bentoTile(id);
    const compactHidden = section === "overview" && !pins.includes(id) && !BENTO_HOME_COMPACT.includes(id);
    return (
      <BentoCard
        key={`${inPrint ? "p-" : ""}${id}`}
        data={widgets[id]}
        span={section === "settings" && id === "settings" ? 12 : tile.span}
        tint={tile.tint}
        extraClass={compactHidden ? "bx-wide-only" : ""}
        showArrow={section === "overview" && !inPrint}
        onOpenSection={() => goSection(bentoWidgetSection(id))}
        override={overrides[id] ?? null}
        filterOpen={filterOpen === id}
        onToggleFilter={() => setFilterOpen(filterOpen === id ? "" : id)}
        onSetFilter={(m, c) => setWidgetFilter(id, m, c)}
        idPrefix={inPrint ? "p-" : ""}
        eye={canReveal && !inPrint && widgets[id].hasNames ? { on: namesOn, busy: namesBusy, onClick: () => (namesOn ? hideNames() : askToShowNames(id)) } : null}
      />
    );
  };

  return (
    <div className="bento" data-theme={dark ? "dark" : "light"} style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}>
      <div className="bx-outer">
        <div className="bx-shell" data-testid="stats-board">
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
              <span className="bx-env" role="group" aria-label="Which site's figures these are">
                <span aria-current={envName === "Staging" ? "true" : undefined}>Staging</span>
                <span aria-current={envName === "Production" ? "true" : undefined}>Production</span>
              </span>
              {envName === "Staging" && <span className="bx-chip amber">Test data</span>}
            </div>
            <span className="bx-livepill" data-testid="stats-live-pill">
              <span className="bx-livedot" aria-hidden="true" />
              {live ? `Live · ${live.now.toLocaleString("en-IN")} active now` : "Live · can't tell right now"}
              <UpdatedAgo key={nowMs} />
            </span>
            <div className="bx-row" style={{ gap: 8 }}>
              <button type="button" className="bx-iconbtn" aria-label="Alerts: open Trust & safety" onClick={() => goSection("trust")}>
                <Icon d={ICONS.bell} size={17} />
              </button>
              <button type="button" className="bx-iconbtn" aria-label="Messages: open System health" onClick={() => goSection("health")}>
                <Icon d={ICONS.mail} size={17} />
              </button>
              <button type="button" className="bx-iconbtn sq" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleDark}>
                <Icon d={dark ? ICONS.sun : ICONS.moon} />
              </button>
              {viewerInitials ? (
                <span className="bx-avatar" role="img" aria-label="Signed in as an admin">{viewerInitials}</span>
              ) : (
                <span className="bx-avatar" role="img" aria-label="MoveRestore">MR</span>
              )}
              <StatsCloseDoor />
            </div>
          </header>

          <div className="bx-body">
            <nav className="bx-nav" aria-label="Stats sections">
              {BENTO_SECTIONS.map((s) => (
                <button key={s.id} type="button" className="bx-navbtn" aria-current={s.id === section ? "page" : undefined} onClick={() => goSection(s.id)}>
                  <span className="bx-navchip">
                    <Icon d={ICONS[s.id]} />
                  </span>
                  <span className="bx-navlabel">{s.label}</span>
                  {badges[s.id] && <span className="bx-badge">{badges[s.id]}</span>}
                </button>
              ))}
            </nav>

            <main className={`bx-main${pending ? " bx-busy" : ""}`} aria-busy={pending || undefined}>
              <div className="bx-top">
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span className="bx-crumbs">
                    <span>Stats</span>
                    <span aria-hidden="true">→</span>
                    <span>{envName}</span>
                    <span aria-hidden="true">→</span>
                    <span>{bentoRangeLabel(filters.range)}</span>
                    {namesOn && <span className="bx-chip amber" data-testid="stats-names-on">{`Names shown until ${formatClinicTime(namesUntil)}`}</span>}
                  </span>
                  <h1 className="bx-title">{title}</h1>
                </div>
                <div className="bx-controls">
                  <div className="bx-seg" role="group" aria-label="Time range for every widget">
                    {BENTO_RANGES.map((r) => (
                      <button key={r.key} type="button" aria-pressed={filters.range === r.key} onClick={() => setFilter("range", r.key, "today")}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <div className="bx-seg" role="group" aria-label="Mode for every widget">
                    {BENTO_MODES.map((m) => (
                      <button key={m.key} type="button" aria-pressed={filters.mode === m.key} onClick={() => setFilter("mode", m.key, "all")}>
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="bx-seg" role="group" aria-label="Country for every widget">
                    {BENTO_COUNTRIES.map((c) => (
                      <button key={c.key} type="button" aria-pressed={filters.country === c.key} onClick={() => setFilter("country", c.key, "all")}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                  {canReveal && (
                    <button
                      type="button"
                      className="bx-pillbtn"
                      aria-pressed={namesOn}
                      disabled={namesBusy}
                      onClick={() => (namesOn ? hideNames() : askToShowNames("page"))}
                    >
                      <Icon d={namesOn ? ICONS.eyeOff : ICONS.eye} size={16} />
                      {namesOn ? "Hide names" : "Show names"}
                    </button>
                  )}
                  <button type="button" className="bx-pillbtn" aria-expanded={panel === "add"} onClick={() => setPanel(panel === "add" ? "" : "add")}>
                    <Icon d={ICONS.plus} size={16} />
                    Add widget
                  </button>
                  <button type="button" className="bx-pillbtn dark" aria-expanded={panel === "report"} onClick={() => { setPanel(panel === "report" ? "" : "report"); setRepDone(""); }}>
                    Create report
                  </button>
                </div>
              </div>

              {panel === "names" && canReveal && !namesOn && (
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

              {panel === "add" && (
                <section className="bx-panel bx-noprint" aria-labelledby="bx-add-title">
                  <h2 id="bx-add-title">Add a widget to Home</h2>
                  <p>{pins.length ? `${pins.length} pinned to Home · saved in this browser` : "Each one already lives in its own section. Pin it to see it on Home too; this browser remembers."}</p>
                  <div className="bx-pillrow">
                    {BENTO_NOT_HOME.map((id) => (
                      <button key={id} type="button" className="bx-pick" aria-pressed={pins.includes(id)} onClick={() => togglePin(id)}>
                        {pins.includes(id) ? `${BENTO_WIDGET_TITLES[id]} · on Home` : `${BENTO_WIDGET_TITLES[id]}`}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {panel === "report" && (
                <section className="bx-panel bx-noprint" aria-labelledby="bx-rep-title">
                  <h2 id="bx-rep-title">Create a report</h2>
                  <p>{`The figures on this page, as they stand: ${scope}.`}</p>
                  <div className="bx-pillrow" role="group" aria-label="Sections in the report">
                    {REPORT_SECTIONS.map((s) => (
                      <button key={s} type="button" className="bx-pick" aria-pressed={repSecs.includes(s)} onClick={() => { setRepSecs(repSecs.includes(s) ? repSecs.filter((x) => x !== s) : [...repSecs, s]); setRepDone(""); }}>
                        {sectionWord(s)}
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
                  <div className="bx-row">
                    <button type="button" className="bx-pillbtn dark" onClick={makeReport} disabled={!repSecs.length} aria-describedby="bx-rep-count">
                      {repFmt === "pdf" ? "Make the PDF" : "Download the CSVs"}
                    </button>
                    <span id="bx-rep-count" className="bx-label">
                      {repSecs.length ? (repSecs.length === 1 ? "1 section" : `${repSecs.length} sections`) : "Pick at least one section"}
                    </span>
                  </div>
                  <p role="status">{repDone}</p>
                </section>
              )}

              <div className={`bx-grid${printing ? " bx-print-hide" : ""}`} data-testid={`stats-section-${section}`}>
                {visible.map((id) => card(id))}
              </div>

              {printing && (
                <div className="bx-print-only">
                  <p className="bx-note">{`MoveRestore stats · ${scope} · made ${formatClinicDateTime(nowMs)} IST`}</p>
                  {printing.map((s) => (
                    <section key={s} aria-label={sectionWord(s)} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <h2 className="bx-title" style={{ fontSize: 24 }}>{sectionWord(s)}</h2>
                      <div className="bx-grid">{BENTO_SECTION_WIDGETS[s].map((id) => card(id, true))}</div>
                    </section>
                  ))}
                </div>
              )}
            </main>
          </div>
        </div>
      </div>
    </div>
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
  return <span style={{ fontWeight: 500 }}>{s < 5 ? "· updated just now" : s < 60 ? `· updated ${s} s ago` : `· updated ${Math.floor(s / 60)} min ago`}</span>;
}

function BentoCard({
  data,
  span,
  tint,
  extraClass,
  showArrow,
  onOpenSection,
  override,
  filterOpen,
  onToggleFilter,
  onSetFilter,
  idPrefix,
  eye,
}: {
  data: BentoWidgetData;
  span: number;
  tint: string;
  extraClass: string;
  showArrow: boolean;
  onOpenSection: () => void;
  override: { mode: BentoMode; country: BentoCountry } | null;
  filterOpen: boolean;
  onToggleFilter: () => void;
  onSetFilter: (m: BentoMode, c: BentoCountry) => void;
  idPrefix: string;
  eye: { on: boolean; busy: boolean; onClick: () => void } | null;
}) {
  const [pane, setPane] = useState(0);
  const current = data.panes[Math.min(pane, data.panes.length - 1)];
  const headId = `${idPrefix}bx-w-${data.id}`;
  const subtitle = current.subtitle ?? data.subtitle;
  const mode = override?.mode ?? "all";
  const country = override?.country ?? "all";
  const note = [mode === "online" ? "Online" : mode === "home" ? "Home visit" : null, country === "india" ? "India" : country === "abroad" ? "Outside India" : null].filter(Boolean).join(" · ");
  return (
    <section className={`bx-card bx-s${span} t-${tint} ${extraClass}`} aria-labelledby={headId} data-widget={data.id}>
      <div className="bx-cardhd">
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <h2 id={headId}>{data.title}</h2>
          {subtitle && <span className="bx-sub">{subtitle}</span>}
        </div>
        <span className="bx-cardbtns">
          {eye && (
            <button type="button" className={`bx-iconbtn${eye.on ? " on" : ""}`} aria-pressed={eye.on} disabled={eye.busy} aria-label={eye.on ? "Hide names" : `Show names in ${data.title}`} onClick={eye.onClick}>
              <Icon d={eye.on ? ICONS.eyeOff : ICONS.eye} size={17} />
            </button>
          )}
          {data.filterable && (
            <button type="button" className={`bx-iconbtn${override ? " on" : ""}`} aria-expanded={filterOpen} aria-label={`Filter ${data.title}`} onClick={onToggleFilter}>
              <Icon d={ICONS.filter} size={17} />
            </button>
          )}
          {showArrow && (
            <button type="button" className="bx-iconbtn" aria-label={`Open ${data.title} in its section`} onClick={onOpenSection}>
              <Icon d={ICONS.arrow} size={17} />
            </button>
          )}
        </span>
      </div>
      {override && !filterOpen && <span className="bx-chip indigo" style={{ alignSelf: "flex-start" }}>{`Only this widget: ${note}`}</span>}
      {filterOpen && (
        <div className="bx-filter" role="group" aria-label={`Filters for ${data.title}`}>
          <span className="bx-sub">Only for this widget · overrides the page filter</span>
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
      {data.panes.length > 1 && (
        <div className="bx-tabs" role="group" aria-label={`${data.title} view`}>
          {data.panes.map((p, i) => (
            <button key={p.label} type="button" aria-pressed={i === pane} onClick={() => setPane(i)}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <BentoBlocks blocks={current.blocks} />
    </section>
  );
}

