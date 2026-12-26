// Places on the Live View globe: where a town or a country is, and what the
// search box finds. The data (globeData.ts) is generated and large, so only
// the server and an open Live View load this file.

import { COUNTRIES, INDIAN_STATES, PLACES } from "./globeData";

export type Place = { name: string; country: string; lat: number; lon: number; kind: "city" | "country" | "state" };

/** A name as it is compared: no accents, no case, no punctuation. */
export function placeKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

let regionNames: Intl.DisplayNames | null = null;
export function countryLabel(code: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

const parse = (rows: string) => rows.split(";").map((r) => r.split("|"));

type Atlas = { cities: Place[]; states: Place[]; countries: Map<string, Place>; codeByName: Map<string, string>; cityByKey: Map<string, Place> };
let atlas: Atlas | null = null;

function load(): Atlas {
  if (atlas) return atlas;
  const cities = parse(PLACES).map(([name, country, lat, lon]): Place => ({ name, country, lat: Number(lat), lon: Number(lon), kind: "city" }));
  const states = parse(INDIAN_STATES).map(([name, lat, lon]): Place => ({ name, country: "IN", lat: Number(lat), lon: Number(lon), kind: "state" }));
  const countries = new Map(parse(COUNTRIES).map(([code, lat, lon]) => [code, { name: countryLabel(code), country: code, lat: Number(lat), lon: Number(lon), kind: "country" } as Place]));
  const codeByName = new Map([...countries.values()].map((c) => [placeKey(c.name), c.country]));
  // Names Google Analytics uses that differ from the browser's own list.
  for (const [name, code] of [["Turkey", "TR"], ["Türkiye", "TR"], ["Czechia", "CZ"], ["Hong Kong", "HK"], ["Macao", "MO"], ["Myanmar (Burma)", "MM"], ["Congo - Kinshasa", "CD"], ["Congo - Brazzaville", "CG"], ["Côte d’Ivoire", "CI"], ["Palestine", "PS"]] as const) codeByName.set(placeKey(name), code);
  const cityByKey = new Map<string, Place>();
  // Largest first, so the first of two towns sharing a name in a country wins.
  for (const c of cities) {
    const key = `${c.country}:${placeKey(c.name)}`;
    if (!cityByKey.has(key)) cityByKey.set(key, c);
  }
  return (atlas = { cities, states, countries, codeByName, cityByKey });
}

/** "India" or "IN" as "IN"; null when it is neither. */
export function countryCodeOf(country: string | null | undefined): string | null {
  if (!country) return null;
  const a = load();
  const code = country.toUpperCase();
  return a.countries.has(code) ? code : (a.codeByName.get(placeKey(country)) ?? null);
}

/**
 * Where to put a dot: the town when it is known, else the middle of the
 * country (as a map with no better answer does), else nowhere.
 */
export function locate(city: string | null | undefined, country: string | null | undefined): { lat: number; lon: number; label: string } | null {
  const a = load();
  const code = countryCodeOf(country);
  if (!code) return null;
  const middle = a.countries.get(code) as Place;
  const town = city ? a.cityByKey.get(`${code}:${placeKey(city)}`) : undefined;
  if (town) return { lat: town.lat, lon: town.lon, label: `${town.name}, ${middle.name}` };
  // A town too small for the list keeps its name; its dot is the country's.
  return { lat: middle.lat, lon: middle.lon, label: city ? `${city}, ${middle.name}` : middle.name };
}

/** What the search box offers: names that begin with the words first, then ones holding them. */
export function searchPlaces(query: string, limit = 6): Place[] {
  const q = placeKey(query);
  if (!q) return [];
  const a = load();
  const starts: Place[] = [];
  const holds: Place[] = [];
  for (const p of [...a.countries.values(), ...a.states, ...a.cities]) {
    const key = placeKey(p.name);
    if (key.startsWith(q)) starts.push(p);
    else if (key.includes(` ${q}`)) holds.push(p);
  }
  // An exact name first; otherwise the lists' own order (countries, states, towns by size).
  starts.sort((x, y) => Number(placeKey(y.name) === q) - Number(placeKey(x.name) === q));
  return [...starts, ...holds].slice(0, limit);
}

/** "Pune, India", "Kerala, India", "India". */
export function placeTitle(p: Place): string {
  return p.kind === "country" ? p.name : `${p.name}, ${countryLabel(p.country)}`;
}
