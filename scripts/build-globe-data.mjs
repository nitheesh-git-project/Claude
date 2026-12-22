// Builds src/lib/globeData.ts: what the stats page's Live View draws and
// searches (land as dots, places by name). Run by hand when the data should
// be refreshed; nothing in the app or CI runs it, and none of these packages
// is a dependency of the site:
//
//   mkdir /tmp/globe && cd /tmp/globe && npm init -y
//   npm i world-atlas@2 topojson-client@3 d3-geo@3 all-the-cities@3 cities.json@1
//   node <repo>/scripts/build-globe-data.mjs /tmp/globe/node_modules
//
// Land: Natural Earth (public domain), through world-atlas (ISC).
// Places: GeoNames (CC BY 4.0, geonames.org), through all-the-cities (MIT).
//
// Land is dots and never outlines, on purpose: these sources draw India's
// boundary differently from the Survey of India, and a map published in
// India must not. Do not add country borders from them.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = process.argv[2] && path.resolve(process.argv[2]);
if (!root) {
  console.error("Usage: node scripts/build-globe-data.mjs <node_modules holding the packages named in this file>");
  process.exit(1);
}
const require = createRequire(path.join(root, "x.js"));
const json = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const { feature } = require("topojson-client");
const { geoContains, geoCentroid, geoArea, geoBounds } = require("d3-geo");

// ---- land, as one bit per grid point; each row has fewer points nearer the poles

const LAT_FROM = -56;
const LAT_TO = 80;
const land = feature(json("world-atlas/land-50m.json"), "land");
// One polygon at a time, behind its bounding box: a whole-world test per point is far slower.
const polygons = land.features
  .flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates))
  .map((coordinates) => ({ type: "Polygon", coordinates }))
  .map((g) => ({ g, b: geoBounds(g) }));
function onLand(lon, lat) {
  return polygons.some(({ g, b: [[w, s], [e, n]] }) => {
    if (lat < s || lat > n) return false;
    if (w <= e ? lon < w || lon > e : lon < w && lon > e) return false;
    return geoContains(g, [lon, lat]);
  });
}
function grid(step) {
  const bits = [];
  for (let lat = LAT_FROM; lat <= LAT_TO + 1e-9; lat += step) {
    const n = Math.round((360 / step) * Math.cos((lat * Math.PI) / 180));
    for (let i = 0; i < n; i++) bits.push(onLand(-180 + ((i + 0.5) * 360) / n, lat) ? 1 : 0);
  }
  const bytes = Buffer.alloc(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => b && (bytes[i >> 3] |= 1 << (i & 7)));
  return { base64: bytes.toString("base64"), land: bits.filter(Boolean).length };
}

// ---- places

const cities = require("all-the-cities").filter((c) => c.country && c.population > 0);
/** Towns worth naming: smaller ones where the clinic's patients are. */
const FLOOR = { IN: 40_000, AE: 40_000, GB: 100_000, US: 150_000, CA: 100_000, AU: 100_000, SG: 100_000, QA: 40_000, KW: 40_000, OM: 40_000, BH: 40_000, SA: 100_000, NZ: 60_000, IE: 60_000, DE: 150_000, LK: 100_000, NP: 100_000 };
const floorOf = (c) => FLOOR[c] ?? 400_000;
/** The names Google Analytics and people use, where GeoNames keeps an older one. */
const RENAME = { "IN:Gurgaon": "Gurugram", "IN:Bangalore": "Bengaluru", "IN:Bengaluru": "Bengaluru", "IN:Mysore": "Mysuru", "IN:Mangalore": "Mangaluru", "IN:Allahabad": "Prayagraj", "IN:Belgaum": "Belagavi", "IN:Hubli": "Hubballi", "US:New York City": "New York", "IN:Trivandrum": "Thiruvananthapuram", "IN:Cochin": "Kochi" };
const round = (v) => Math.round(v * 100) / 100;
const seen = new Set();
const places = cities
  .filter((c) => c.population >= floorOf(c.country) && c.featureCode !== "PPLX")
  // A disputed area: left out rather than named under either country.
  .filter((c) => !(c.country === "PK" && c.loc.coordinates[1] > 33 && c.loc.coordinates[0] > 73.4))
  .sort((a, b) => b.population - a.population)
  .map((c) => ({ name: RENAME[`${c.country}:${c.name}`] ?? c.name, country: c.country, lat: round(c.loc.coordinates[1]), lon: round(c.loc.coordinates[0]) }))
  .filter((c) => {
    const key = `${c.country}:${c.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

// A country's middle: the centre of its largest piece of land, found by which
// shape its largest city stands in; a country too small to have one is its city.
const shapes = feature(json("world-atlas/countries-50m.json"), "countries").features;
const largest = new Map();
for (const c of cities) if ((largest.get(c.country)?.population ?? 0) < c.population) largest.set(c.country, c);
const countries = [...largest.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([code, city]) => {
    const at = city.loc.coordinates;
    const shape = shapes.find((s) => geoContains(s, at));
    let mid = at;
    if (shape) {
      const parts = shape.geometry.type === "Polygon" ? [shape.geometry.coordinates] : shape.geometry.coordinates;
      const big = parts.map((coordinates) => ({ type: "Polygon", coordinates })).sort((a, b) => geoArea(b) - geoArea(a))[0];
      mid = geoCentroid(big);
    }
    return `${code}|${round(mid[1])}|${round(mid[0])}`;
  });

// Indian states: the middle of their towns, which is where people look.
const admin1 = json("cities.json/admin1.json").filter((a) => a.code.startsWith("IN."));
const states = admin1
  .map((a) => {
    const towns = cities.filter((c) => c.country === "IN" && `IN.${c.adminCode}` === a.code);
    if (!towns.length) return null;
    const mean = (i) => round(towns.reduce((s, c) => s + c.loc.coordinates[i], 0) / towns.length);
    return `${a.name.replace(/^State of |^Union Territory of /, "")}|${mean(1)}|${mean(0)}`;
  })
  .filter(Boolean)
  .sort();

const coarse = grid(1.3);
const fine = grid(0.65);
const out = `// Generated by scripts/build-globe-data.mjs; do not edit by hand.
//
// Land: Natural Earth (public domain). Places: GeoNames, CC BY 4.0
// (https://www.geonames.org). Land is dots and never outlines: see the
// script for why no country border may be drawn from this data.
//
// Large, so the browser loads it only when Live View opens.

/** Rows of latitude from \`from\` to \`to\`; each row's points, west to east, one bit each. */
export const LAND = {
  from: ${LAT_FROM},
  to: ${LAT_TO},
  coarse: { step: 1.3, bits: "${coarse.base64}" },
  fine: { step: 0.65, bits: "${fine.base64}" },
};

/** "Name|country|lat|lon", largest first. */
export const PLACES =
  "${places.map((p) => `${p.name.replace(/["|;\\]/g, "")}|${p.country}|${p.lat}|${p.lon}`).join(";")}";

/** "country|lat|lon": the middle of each country. */
export const COUNTRIES =
  "${countries.join(";")}";

/** "State|lat|lon", India. */
export const INDIAN_STATES =
  "${states.join(";")}";
`;
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/lib/globeData.ts");
fs.writeFileSync(file, out);
console.log(`${places.length} places, ${countries.length} countries, ${states.length} Indian states; ${coarse.land} + ${fine.land} land points; ${Math.round(out.length / 1024)} KB`);
