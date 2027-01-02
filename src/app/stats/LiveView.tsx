"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { BentoSection } from "@/lib/statsBento";
import type { BentoBlock } from "@/lib/statsBentoBlocks";
import type { LiveShare, LiveView as LiveFigures } from "@/lib/statsLive";
import { formatClinicTime } from "@/lib/formatDateTime";
import { placeTitle, searchPlaces, type Place } from "@/lib/globePlaces";
import { type GlobeMode } from "@/lib/globeMath";
import { BentoBlocks } from "./BentoBlocks";
import LiveGlobe, { type GlobeHandle } from "./LiveGlobe";
import "./live-view.css";

// The stats page's Live View: a globe of who is on the site and where today's
// orders came from, with today's figures beside it (under it on a phone). It
// asks /api/stats-live again every ten seconds while the tab is in sight.
// Loaded only when the section is opened: the globe's data is large.

const POLL_MS = 10_000;
/** After this long without an answer the page says the figures are late. */
const LATE_MS = 35_000;
const MODE_KEY = "mr-stats-live-mode";
const HIDDEN = "•••";

const ICONS = {
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3",
  map: "M9 4L3 6.500v13.500L9 17.500l6 2.5 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14M16 16l4.5 4.5",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  pause: "M9 5v14M15 5v14",
  play: "M8 5l11 7-11 7z",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12M12 15a3 3 0 100-6 3 3 0 000 6",
  eyeOff: "M3 3l18 18M10.6 5.100A10.7 10.7 0 0112 5c6.4 0 10 7 10 7a17.4 17.4 0 01-3.2 4.100M6.6 6.600C3.8 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.8-1.3",
  report: "M4 4v16h16M7.5 15l3.5-4.5 3 2.500L19 7",
};
function Icon({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

type Feed = { figures: LiveFigures | null; state: "loading" | "ok" | "late" | "failed" };

/** The figures, asked for again and again while the tab is in sight. */
function useLiveFeed(onDoorEnded: () => void, askAgain: number): { feed: Feed; retry: () => void } {
  const [feed, setFeed] = useState<Feed>({ figures: null, state: "loading" });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    let timer = 0;
    let lastOk = 0;
    let busy = false;
    const ask = async () => {
      window.clearTimeout(timer);
      if (busy) return;
      busy = true;
      // One controller per question: a hung read is given up, and leaving gives up whichever is open.
      const one = new AbortController();
      const giveUp = () => one.abort();
      const limit = window.setTimeout(giveUp, 20_000);
      stop.signal.addEventListener("abort", giveUp);
      try {
        const res = await fetch("/api/stats-live", { cache: "no-store", signal: one.signal });
        if (res.status === 401 || res.status === 404) return onDoorEnded();
        if (!res.ok) throw new Error(String(res.status));
        const figures = (await res.json()) as LiveFigures;
        if (stop.signal.aborted) return;
        lastOk = Date.now();
        setFeed({ figures, state: "ok" });
      } catch {
        if (stop.signal.aborted) return;
        setFeed((had) => (!had.figures ? { figures: null, state: "failed" } : { ...had, state: Date.now() - lastOk > LATE_MS ? "late" : had.state }));
      } finally {
        busy = false;
        window.clearTimeout(limit);
        stop.signal.removeEventListener("abort", giveUp);
      }
      if (!stop.signal.aborted && document.visibilityState === "visible") timer = window.setTimeout(ask, POLL_MS);
    };
    // Back on the tab: at once, not at the next turn of a clock that was stopped.
    const onShow = () => {
      if (document.visibilityState === "visible") void ask();
      else window.clearTimeout(timer);
    };
    void ask();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stop.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [onDoorEnded, askAgain, tries]);
  return { feed, retry: () => setTries((n) => n + 1) };
}

export default function LiveView({
  dark,
  askAgain,
  onSection,
  onFigures,
  onDoorEnded,
}: {
  dark: boolean;
  /** Changes when the page's own Refresh is pressed. */
  askAgain: number;
  onSection: (s: BentoSection) => void;
  /** Tells the page's header the same number this screen shows. */
  onFigures: (now: number | null, asOfMs: number) => void;
  /** The door pass ended: the page has to ask at the door again. */
  onDoorEnded: () => void;
}) {
  const { feed, retry } = useLiveFeed(onDoorEnded, askAgain);
  const f = feed.figures;
  const [mode, setMode] = useState<GlobeMode>(() => {
    try {
      return window.localStorage.getItem(MODE_KEY) === "map" ? "map" : "globe";
    } catch {
      return "globe";
    }
  });
  const [spinning, setSpinning] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hide, setHide] = useState(false);
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeHandle>(null);
  const stopSpin = useCallback(() => setSpinning(false), []);

  useEffect(() => {
    if (f) onFigures(f.visitorsNow, f.asOfMs);
  }, [f, onFigures]);
  useEffect(() => {
    const onChange = () => setFull(!!root.current && document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const pickMode = (m: GlobeMode) => {
    setMode(m);
    try {
      window.localStorage.setItem(MODE_KEY, m);
    } catch {
      // Storage blocked: remembered until the page is closed.
    }
  };
  const goTo = (p: Place) => {
    setSpinning(false);
    globe.current?.flyTo({ lat: p.lat, lon: p.lon, zoom: p.kind === "city" ? 5 : p.kind === "state" ? 3.5 : 2 });
  };

  const card = { waiting: feed.state === "loading", hide };
  const names = (dots: { label: string }[]) => (dots.length ? dots.slice(0, 8).map((d) => d.label).join("; ") : "none");
  return (
    <div className={`lv${full ? " full" : ""}`} ref={root} data-testid="live-view" data-state={feed.state}>
      <section className="lv-stage" aria-label="Where visitors and payments are">
        <LiveGlobe
          ref={globe}
          mode={mode}
          dark={dark}
          spinning={spinning}
          visitors={f?.visitorDots ?? NO_DOTS}
          orders={f?.orderDots ?? NO_DOTS}
          label={mode === "globe" ? "Globe. Arrow keys turn it, plus and minus zoom." : "World map. Arrow keys move it, plus and minus zoom."}
          onTaken={stopSpin}
        />
        <p className="bx-srnote">{f ? `Recent visitors are in: ${names(f.visitorDots)}. Today's payments are from: ${names(f.orderDots)}.` : ""}</p>
        <PlaceSearch onPick={goTo} />
        <div className="lv-tools">
          <span className="lv-group" role="group" aria-label="Show as">
            <button type="button" aria-pressed={mode === "globe"} aria-label="Globe" title="Globe" onClick={() => pickMode("globe")}>
              <Icon d={ICONS.globe} />
            </button>
            <button type="button" aria-pressed={mode === "map"} aria-label="Map" title="Map" onClick={() => pickMode("map")}>
              <Icon d={ICONS.map} />
            </button>
          </span>
          <span className="lv-group lv-desk">
            <button type="button" aria-pressed={hide} aria-label="Hide the figures" title={hide ? "Show the figures" : "Hide the figures"} onClick={() => setHide(!hide)}>
              <Icon d={hide ? ICONS.eyeOff : ICONS.eye} />
            </button>
            {document.fullscreenEnabled && <button
              type="button"
              aria-label={full ? "Leave full screen" : "Full screen"}
              title={full ? "Leave full screen" : "Full screen"}
              onClick={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => {})}
            >
              <Icon d={full ? ICONS.shrink : ICONS.expand} />
            </button>}
          </span>
        </div>
        <div className="lv-zoom">
          {mode === "globe" && (
            <button type="button" className="lv-round" aria-label={spinning ? "Stop the globe turning" : "Turn the globe"} title={spinning ? "Stop the globe turning" : "Turn the globe"} onClick={() => setSpinning(!spinning)}>
              <Icon d={spinning ? ICONS.pause : ICONS.play} />
            </button>
          )}
          <span className="lv-group up lv-desk">
            <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => globe.current?.zoomBy(1.5)}>
              <Icon d={ICONS.plus} />
            </button>
            <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => globe.current?.zoomBy(1 / 1.5)}>
              <Icon d={ICONS.minus} />
            </button>
          </span>
        </div>
        <div className="lv-foot">
          <span className="lv-key">
            <i className="lv-visitor" aria-hidden="true" /> Recent visitors
          </span>
          <span className="lv-key">
            <i className="lv-order" aria-hidden="true" /> Payments today
          </span>
          <a className="lv-credit" href="https://www.geonames.org" target="_blank" rel="noopener noreferrer">
            Places: GeoNames<span className="bx-srnote"> (opens in a new tab)</span>
          </a>
        </div>
      </section>

      <div className="lv-side">
        <div className="lv-status" role="status">
          {feed.state === "late" && f && <p className="lv-late" data-testid="live-late">{`Live figures are delayed. Last read at ${formatClinicTime(f.asOfMs)}.`}</p>}
          {feed.state === "failed" && (
            <p className="lv-late" data-testid="live-failed">
              {"We couldn't read the live figures just now. "}
              <button type="button" onClick={retry}>Try again</button>
            </p>
          )}
        </div>
        <Kpi {...card} title="Visitors right now" value={number(f?.visitorsNow)} id="visitors" live />
        <Kpi {...card} title="Money in today" value={f?.totalSales ?? null} id="sales" onReport={() => onSection("analytics")} />
        <Kpi {...card} title="Visits today" value={number(f?.sessions)} id="sessions" onReport={() => onSection("analytics")} />
        <Kpi {...card} title="Payments today" value={number(f?.orders)} id="orders" onReport={() => onSection("analytics")} />
        <Card title="What people are doing" sub="Last 10 minutes" id="behaviour" {...card} known={!!f?.behaviour}>
          <ol className="lv-steps">
            {(
              [
                ["Booking", "started a booking", f?.behaviour?.carts],
                ["Paying", "opened payment", f?.behaviour?.checkingOut],
                ["Paid", "payment done", f?.behaviour?.purchased],
              ] as const
            ).map(([step, what, n]) => (
              <li key={step}>
                <span>{step}</span>
                <strong>{hide ? HIDDEN : number(n)}</strong>
                <small>{what}</small>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Where visitors are" sub="Today" id="locations" {...card} known={!!f?.locations} onReport={() => onSection("visitors")}>
          <Shares rows={f?.locations ?? []} none="No visitors yet today." hide={hide} />
        </Card>
        <Card title="Patients who paid" sub="Today" id="customers" {...card} known={!!f?.customers} onReport={() => onSection("analytics")}>
          {f?.customers && f.customers.fresh + f.customers.returning > 0 ? (
            <BentoBlocks blocks={[customersBlock(f.customers, hide)]} />
          ) : (
            <p className="bx-label">Nobody has paid yet today.</p>
          )}
        </Card>
        <Card title="What sold most" sub="Today" id="products" {...card} known={!!f?.products} onReport={() => onSection("analytics")}>
          <Shares rows={f?.products ?? []} none="No sales yet today." hide={hide} />
        </Card>
      </div>
    </div>
  );
}

const NO_DOTS: LiveFigures["visitorDots"] = [];
const number = (n: number | null | undefined) => (n === null || n === undefined ? null : n.toLocaleString("en-IN"));

function customersBlock(c: { fresh: number; returning: number }, hide: boolean): BentoBlock {
  return {
    k: "stack",
    label: "Patients who paid today, new and returning",
    parts: [
      { label: "New", value: hide ? HIDDEN : (number(c.fresh) ?? ""), weight: hide ? 1 : c.fresh, tone: "brand" },
      { label: "Returning", value: hide ? HIDDEN : (number(c.returning) ?? ""), weight: hide ? 1 : c.returning, tone: "indigo" },
    ],
  };
}

function Shares({ rows, none, hide }: { rows: LiveShare[]; none: string; hide: boolean }) {
  if (rows.length === 0) return <p className="bx-label">{none}</p>;
  return <BentoBlocks blocks={[{ k: "meters", items: rows.map((r) => (hide ? { ...r, value: HIDDEN, pct: 100 } : r)) }]} />;
}

function ReportButton({ title, onReport }: { title: string; onReport: () => void }) {
  return (
    <button type="button" className="lv-report" aria-label={`View report: ${title}`} title="View report" onClick={onReport}>
      <Icon d={ICONS.report} size={15} />
    </button>
  );
}

const UNREAD = "Couldn't read this just now.";

function Kpi({ title, value, id, live, waiting, hide, onReport }: { title: string; value: string | null; id: string; live?: boolean; waiting: boolean; hide: boolean; onReport?: () => void }) {
  return (
    <section className="lv-card lv-kpi" aria-labelledby={`lv-${id}`} aria-busy={waiting || undefined} data-testid={`live-${id}`}>
      <header>
        <h2 id={`lv-${id}`}>
          {live && <span className="bx-livedot" aria-hidden="true" />}
          {title}
        </h2>
        {onReport && <ReportButton title={title} onReport={onReport} />}
      </header>
      {waiting ? (
        <span className="bx-skel-bar" style={{ width: "55%", height: 28 }} aria-hidden="true" />
      ) : value === null ? (
        <p className="bx-label">{UNREAD}</p>
      ) : (
        <strong className="lv-big">{hide ? HIDDEN : value}</strong>
      )}
    </section>
  );
}

function Card({ title, sub, id, waiting, known, onReport, children }: { title: string; sub: string; id: string; waiting: boolean; hide: boolean; known: boolean; onReport?: () => void; children: ReactNode }) {
  return (
    <section className={`lv-card lv-wide lv-${id}`} aria-labelledby={`lv-${id}`} aria-busy={waiting || undefined} data-testid={`live-${id}`}>
      <header>
        <span>
          <h2 id={`lv-${id}`}>{title}</h2>
          <span className="bx-sub">{sub}</span>
        </span>
        {onReport && <ReportButton title={title} onReport={onReport} />}
      </header>
      {waiting ? (
        <span className="bx-skel-bar" style={{ width: "90%", height: 40 }} aria-hidden="true" />
      ) : known ? (
        children
      ) : (
        <p className="bx-label">{UNREAD}</p>
      )}
    </section>
  );
}

/** "Search location": a country, a state or a town, and the globe goes there. */
function PlaceSearch({ onPick }: { onPick: (p: Place) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  /** A phone shows the magnifier until it is pressed. */
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const found = open ? searchPlaces(text) : [];
  const listed = open && text.trim() !== "";
  const pick = (p: Place) => {
    setText(placeTitle(p));
    setOpen(false);
    onPick(p);
  };
  const close = () => {
    setText("");
    setOpen(false);
    setShown(false);
    opener.current?.focus();
  };
  return (
    <div className={`lv-search${shown ? " shown" : ""}`}>
      <button
        ref={opener}
        type="button"
        className="lv-round lv-search-open"
        aria-label="Search location"
        aria-expanded={shown}
        onClick={() => {
          setShown(true);
          // It is hidden until this click has been drawn.
          requestAnimationFrame(() => input.current?.focus());
        }}
      >
        <Icon d={ICONS.search} />
      </button>
      <div className="lv-search-box">
        <Icon d={ICONS.search} size={16} />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label="Search location"
          aria-expanded={listed}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={listed && found[at] ? `${id}-${at}` : undefined}
          placeholder="Search location"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setAt(0);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              if (!found.length) return;
              e.preventDefault();
              setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
            } else if (e.key === "Enter" && found[at]) pick(found[at]);
            else if (e.key === "Escape") {
              if (listed) setOpen(false);
              else close();
            }
          }}
        />
        {(text || shown) && (
          <button type="button" className="lv-clear" aria-label="Clear the search" onClick={close}>
            <Icon d={ICONS.close} size={15} />
          </button>
        )}
      </div>
      {/* The keyboard stays in the box and picks with the arrows; the options are buttons for a finger. */}
      <div id={`${id}-list`} role="listbox" aria-label="Places" className="lv-found" hidden={!listed || found.length === 0}>
        {found.map((p, i) => (
          <button key={`${p.kind}:${p.country}:${p.name}`} type="button" tabIndex={-1} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
            {placeTitle(p)}
          </button>
        ))}
      </div>
      <p className="lv-none" role="status">{listed && found.length === 0 ? "No place by that name." : ""}</p>
    </div>
  );
}
