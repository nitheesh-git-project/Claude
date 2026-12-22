"use client";

import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";
import { LAND } from "@/lib/globeData";
import {
  between,
  clampView,
  dragged,
  globeProjector,
  globeRadius,
  landPoints,
  mapScale,
  nearest,
  project,
  START_VIEW,
  unitPoint,
  type GlobeMode,
  type GlobeView,
  type Size,
  type Spot,
} from "@/lib/globeMath";
import type { LiveDot } from "@/lib/statsLive";

// Live View's globe (and the flat map in its place), drawn on a canvas: land
// as dots, visitors as blue dots, orders as purple diamonds. The shapes
// differ as well as the colours, so the two are told apart without colour.
// It redraws only when something moved, and rests while it is off screen.

export type GlobeHandle = { flyTo: (to: GlobeView) => void; zoomBy: (factor: number) => void };

/** Marks checked against their own ground, for contrast and for colour-blind readers (dataviz). */
const COLOURS = {
  light: { sea: "#eaf2f8", seaEdge: "#cfdfeb", land: "#7fa69d", ring: "#ffffff", visitor: "#2b8ae0", order: "#6d28d9", halo: "rgba(43,138,224,0.16)" },
  dark: { sea: "#17263f", seaEdge: "#0e192c", land: "#4f7f7a", ring: "#0b1220", visitor: "#45a5ea", order: "#a03cf0", halo: "rgba(69,165,234,0.2)" },
};

/** Degrees a second: once round in two minutes. */
const SPIN = 3;
const FLY_MS = 1100;
/** Closer than this the finer dots are drawn. */
const FINE_FROM = 1.7;

type Land = { degrees: Float32Array; units: Float32Array; step: number };
const landCache: { coarse?: Land; fine?: Land } = {};
function landAt(which: "coarse" | "fine"): Land {
  const had = landCache[which];
  if (had) return had;
  const degrees = landPoints(LAND, LAND[which]);
  const units = new Float32Array((degrees.length / 2) * 3);
  for (let i = 0, u = 0; i < degrees.length; i += 2, u += 3) units.set(unitPoint(degrees[i], degrees[i + 1]), u);
  return (landCache[which] = { degrees, units, step: LAND[which].step });
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function LiveGlobe({
  ref,
  mode,
  dark,
  spinning,
  visitors,
  orders,
  label,
  onTaken,
}: {
  ref: Ref<GlobeHandle>;
  mode: GlobeMode;
  dark: boolean;
  /** The slow turn. The flat map never turns by itself. */
  spinning: boolean;
  visitors: LiveDot[];
  orders: LiveDot[];
  label: string;
  /** The viewer moved it themselves: the slow turn should stop. */
  onTaken: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<GlobeView>(START_VIEW);
  const flight = useRef<{ from: GlobeView; to: GlobeView; at: number } | null>(null);
  const wake = useRef<() => void>(() => {});
  const orderSpots = useRef<Spot[]>([]);
  const size = useRef<Size>({ w: 0, h: 0 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);

  const flyTo = (to: GlobeView) => {
    if (reducedMotion()) view.current = clampView(to);
    else flight.current = { from: view.current, to: clampView(to), at: performance.now() };
    setTip(null);
    wake.current();
  };
  const zoomBy = (factor: number) => {
    const from = flight.current?.to ?? view.current;
    flyTo({ ...from, zoom: from.zoom * factor });
  };
  useImperativeHandle(ref, () => ({ flyTo, zoomBy }));

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const c = COLOURS[dark ? "dark" : "light"];
    let frame = 0;
    let last = 0;
    let onScreen = true;

    const draw = () => {
      const { w, h } = size.current;
      if (!w || !h) return;
      const v = view.current;
      const ratio = el.width / w;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const r = globeRadius(size.current, v.zoom);
      if (mode === "globe") {
        const sea = ctx.createRadialGradient(w / 2 - r * 0.3, h / 2 - r * 0.35, r * 0.1, w / 2, h / 2, r);
        sea.addColorStop(0, c.sea);
        sea.addColorStop(1, c.seaEdge);
        ctx.fillStyle = sea;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = c.sea;
        ctx.fillRect(0, 0, w, h);
      }

      const land = landAt(v.zoom >= FINE_FROM ? "fine" : "coarse");
      const spacing = land.step * (mode === "globe" ? (r * Math.PI) / 180 : mapScale(size.current, v.zoom));
      const dot = Math.max(0.7, spacing * 0.36);
      ctx.fillStyle = c.land;
      ctx.beginPath();
      const put = (s: Spot, radius: number) => {
        if (s.x < -4 || s.y < -4 || s.x > w + 4 || s.y > h + 4) return;
        ctx.moveTo(s.x + radius, s.y);
        ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
      };
      if (mode === "globe") {
        const place = globeProjector(v, size.current);
        const u = land.units;
        // Smaller towards the edge, as dots on a ball are.
        for (let i = 0; i < u.length; i += 3) {
          const s = place(u[i], u[i + 1], u[i + 2]);
          if (s.front > 0.02) put(s, dot * (0.45 + 0.55 * s.front));
        }
      } else {
        const d = land.degrees;
        for (let i = 0; i < d.length; i += 2) put(project("map", v, size.current, d[i], d[i + 1]), dot);
      }
      ctx.fill();

      const mark = (s: Spot, fill: string, shape: (x: number, y: number, grow: number) => void) => {
        ctx.fillStyle = c.ring;
        ctx.beginPath();
        shape(s.x, s.y, 2);
        ctx.fill();
        ctx.fillStyle = fill;
        ctx.beginPath();
        shape(s.x, s.y, 0);
        ctx.fill();
      };
      const visitorPlaces = new Set<string>();
      for (const d of visitors) {
        visitorPlaces.add(d.label);
        const s = project(mode, v, size.current, d.lat, d.lon);
        if (s.front <= 0.05) continue;
        const radius = 4.5 + Math.min(6, Math.sqrt(d.n - 1) * 1.6);
        ctx.fillStyle = c.halo;
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius + 7, 0, Math.PI * 2);
        ctx.fill();
        mark(s, c.visitor, (x, y, g) => ctx.arc(x, y, radius + g, 0, Math.PI * 2));
      }
      orderSpots.current = orders.map((d) => {
        const s = project(mode, v, size.current, d.lat, d.lon);
        // Beside the visitors of the same place, not on top of them.
        const at = visitorPlaces.has(d.label) ? { ...s, x: s.x + 11, y: s.y - 11 } : s;
        if (at.front > 0.05) {
          const half = 6 + Math.min(4, Math.sqrt(d.n - 1) * 1.2);
          mark(at, c.order, (x, y, g) => {
            const k = half + g * 1.4;
            ctx.moveTo(x, y - k);
            ctx.lineTo(x + k, y);
            ctx.lineTo(x, y + k);
            ctx.lineTo(x - k, y);
            ctx.closePath();
          });
        }
        return at;
      });
    };

    const tick = (now: number) => {
      frame = 0;
      // Thirty frames a second are plenty for a slow turn, and kinder to a phone.
      const turning = spinning && mode === "globe" && !flight.current && fingers.current.size === 0;
      if (turning && now - last < 30) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const passed = last ? Math.min(100, now - last) : 0;
      last = now;
      const f = flight.current;
      if (f) {
        const t = Math.min(1, (now - f.at) / FLY_MS);
        view.current = between(f.from, f.to, Math.max(0, t));
        if (t >= 1) flight.current = null;
      } else if (turning) {
        view.current = { ...view.current, lon: view.current.lon + (SPIN * passed) / 1000 };
      }
      draw();
      if (onScreen && (turning || flight.current)) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    const start = () => {
      if (!frame && onScreen) frame = requestAnimationFrame(tick);
    };
    wake.current = start;

    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      size.current = { w: width, h: height };
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
      draw();
      start();
    });
    resize.observe(el);
    const seen = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      start();
    });
    seen.observe(el);
    // A trackpad pinch arrives as ctrl+wheel; a plain wheel keeps scrolling the page.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      flight.current = null;
      view.current = clampView({ ...view.current, zoom: view.current.zoom * Math.exp(-e.deltaY / 120) });
      onTaken();
      start();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    if (size.current.w) start();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [mode, dark, spinning, visitors, orders, onTaken]);

  const point = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const showTip = (at: { x: number; y: number }, reach: number) => {
    const i = nearest(orderSpots.current, at.x, at.y, reach);
    const s = orderSpots.current[i];
    const next = s ? { x: s.x, y: s.y, text: orders[i].label } : null;
    setTip((had) => (had?.text === next?.text && had?.x === next?.x ? had : next));
  };
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    fingers.current.set(e.pointerId, point(e));
    moved.current = false;
    flight.current = null;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const at = point(e);
    const had = fingers.current.get(e.pointerId);
    if (!had) {
      if (e.pointerType === "mouse") showTip(at, 14);
      return;
    }
    const others = [...fingers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    if (!moved.current && Math.hypot(at.x - had.x, at.y - had.y) < 4) return;
    if (!moved.current) onTaken();
    moved.current = true;
    if (others.length === 0) {
      view.current = dragged(mode, view.current, size.current, at.x - had.x, at.y - had.y);
    } else {
      const apart = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - others[0].x, p.y - others[0].y));
      view.current = clampView({ ...view.current, zoom: view.current.zoom * (apart(at) / apart(had)) });
    }
    fingers.current.set(e.pointerId, at);
    setTip(null);
    wake.current();
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (fingers.current.delete(e.pointerId) && !moved.current && e.type === "pointerup") showTip(point(e), 24);
    wake.current();
  };
  const onKey = (e: KeyboardEvent) => {
    const step = 60;
    const by = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (by) {
      flight.current = null;
      view.current = dragged(mode, view.current, size.current, by[0], by[1]);
      wake.current();
    } else if (e.key === "+" || e.key === "=") zoomBy(1.5);
    else if (e.key === "-") zoomBy(1 / 1.5);
    else return;
    e.preventDefault();
    setTip(null);
    onTaken();
  };

  return (
    <div className="lv-globe" role="application" aria-label={label} tabIndex={0} onKeyDown={onKey} data-testid="live-globe" data-mode={mode} data-spinning={spinning && mode === "globe"}>
      <canvas ref={canvas} aria-hidden="true" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setTip(null)} />
      {tip && (
        <span className="lv-tip" role="status" style={{ left: tip.x, top: tip.y }} data-testid="live-tip">
          {tip.text}
        </span>
      )}
    </div>
  );
}
