// The Live View globe and map, as arithmetic: where a point on Earth falls on
// the screen for a view, and how a view moves. No canvas and no browser, so
// the edges (the far side, the date line, the poles) are tested on their own.

export type GlobeMode = "globe" | "map";
/** What the picture is centred on, and how close. */
export type GlobeView = { lat: number; lon: number; zoom: number };
export type Size = { w: number; h: number };
/** `front` is 1 facing the viewer, 0 at the edge and negative behind. */
export type Spot = { x: number; y: number; front: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
/** Opens over India, a little of everything round it in sight. */
export const START_VIEW: GlobeView = { lat: 18, lon: 78, zoom: 1 };

const RAD = Math.PI / 180;

export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function clampView(v: GlobeView): GlobeView {
  return { lat: Math.max(-75, Math.min(75, v.lat)), lon: wrapLon(v.lon), zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom)) };
}

export function globeRadius(size: Size, zoom: number): number {
  return Math.max(1, (Math.min(size.w, size.h) / 2) * 0.88 * zoom);
}

/** Pixels per degree on the flat map: the whole world across at zoom 1, or as much as fills the height. */
export function mapScale(size: Size, zoom: number): number {
  return Math.max(size.w / 360, size.h / 170) * zoom;
}

/** Points of the unit sphere, x and y across the screen when centred on 0,0. */
export function unitPoint(lat: number, lon: number): [number, number, number] {
  const c = Math.cos(lat * RAD);
  return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)];
}

/** A function that places unit points for one view of the globe: the trigonometry is done once a frame. */
export function globeProjector(view: GlobeView, size: Size): (x: number, y: number, z: number) => Spot {
  const r = globeRadius(size, view.zoom);
  const [sl, cl] = [Math.sin(view.lon * RAD), Math.cos(view.lon * RAD)];
  const [sp, cp] = [Math.sin(view.lat * RAD), Math.cos(view.lat * RAD)];
  return (x, y, z) => {
    const east = x * cl - z * sl;
    const out = x * sl + z * cl;
    return { x: size.w / 2 + r * east, y: size.h / 2 - r * (y * cp - out * sp), front: y * sp + out * cp };
  };
}

export function project(mode: GlobeMode, view: GlobeView, size: Size, lat: number, lon: number): Spot {
  if (mode === "globe") return globeProjector(view, size)(...unitPoint(lat, lon));
  const k = mapScale(size, view.zoom);
  return { x: size.w / 2 + wrapLon(lon - view.lon) * k, y: size.h / 2 - (lat - mapLat(view, size)) * k, front: 1 };
}

/** The flat map's middle latitude, held so the map never leaves its frame showing nothing. */
export function mapLat(view: GlobeView, size: Size): number {
  const half = size.h / 2 / mapScale(size, view.zoom);
  const room = Math.max(0, 85 - half);
  return Math.max(-room, Math.min(room, view.lat));
}

/** The view after a drag of dx, dy pixels: the ground follows the finger. */
export function dragged(mode: GlobeMode, view: GlobeView, size: Size, dx: number, dy: number): GlobeView {
  const perPixel = mode === "globe" ? 1 / (globeRadius(size, view.zoom) * RAD) : 1 / mapScale(size, view.zoom);
  // From the latitude on screen, so a drag never has to undo what the frame held back.
  const lat = mode === "globe" ? view.lat : mapLat(view, size);
  return clampView({ ...view, lat: lat + dy * perPixel, lon: view.lon - dx * perPixel });
}

/** Part of the way from one view to another, the short way round the world. `t` is 0-1. */
export function between(a: GlobeView, b: GlobeView, t: number): GlobeView {
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return clampView({ lat: a.lat + (b.lat - a.lat) * e, lon: a.lon + wrapLon(b.lon - a.lon) * e, zoom: a.zoom * (b.zoom / a.zoom) ** e });
}

export type LandGrid = { step: number; bits: string };

/** The land dots as [lat, lon, lat, lon, ...] (the generator's rows, read back). */
export function landPoints(land: { from: number; to: number }, grid: LandGrid): Float32Array {
  const raw = atob(grid.bits);
  const out: number[] = [];
  let i = 0;
  for (let lat = land.from; lat <= land.to + 1e-9; lat += grid.step) {
    const n = Math.round((360 / grid.step) * Math.cos(lat * RAD));
    for (let c = 0; c < n; c++, i++) if ((raw.charCodeAt(i >> 3) >> (i & 7)) & 1) out.push(lat, -180 + ((c + 0.5) * 360) / n);
  }
  return Float32Array.from(out);
}

/** The dot nearest a point on the screen, within reach of a finger; -1 for none. */
export function nearest(spots: readonly Spot[], x: number, y: number, reach: number): number {
  let best = -1;
  let far = reach * reach;
  spots.forEach((s, i) => {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (s.front > 0.05 && d <= far) {
      far = d;
      best = i;
    }
  });
  return best;
}
