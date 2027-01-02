// The clinic's own visit record: what one visit to the public pages may hold,
// and how a browser's report of it is checked. Dependency-free, so every rule
// is tested without a browser or a database.
//
// Two kinds of visit (docs/rules/public-site.md, "The visit record"):
//  - followed: the visitor said yes to analytics under the current Cookie
//    policy. The pages they opened and the steps of a booking are kept, with
//    the city, the kind of device and where they came from.
//  - counted: everyone else. One row with a time and nothing more.
//
// A page is its address without the query string. Nothing typed, chosen or
// written by the visitor has a place here: a step is a word from the list
// below, and anything else is dropped.

export const VISIT_STEPS = [
  "page",
  "contact",
  "booking",
  "service",
  "slot",
  "checkout",
  "pay-failed",
  "pay-closed",
  "booked",
  "signed-in",
] as const;
export type VisitStepKind = (typeof VISIT_STEPS)[number];

/** `t` is epoch ms, `k` the step; `p` the page of a "page", `w` which one: a way to reach the clinic, or the kind of booking. */
export type VisitStep = { t: number; k: VisitStepKind; p?: string; w?: string };

/** A visit ends after this long with nothing new, as Google Analytics counts one. */
export const VISIT_GAP_MINUTES = 30;
/** How long a visit is kept; the daily housekeeping removes older ones. */
export const VISIT_KEPT_DAYS = 90;
/** Steps in one report, and the most one visit keeps (record_site_visit). */
export const MAX_STEPS_PER_REPORT = 20;
/** A step reported later than this is dated to the limit, so a clock cannot backdate one. */
const MAX_AGO_MS = 10 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHICH: Partial<Record<VisitStepKind, readonly string[]>> = {
  contact: ["phone", "email", "whatsapp"],
  booking: ["video", "home"],
  service: ["video", "home"],
  slot: ["video", "home"],
  checkout: ["video", "home"],
  "pay-failed": ["video", "home"],
  "pay-closed": ["video", "home"],
  booked: ["video", "home"],
};

/** A page's address as kept: the path, no query string, or null when it is not one. */
export function visitPage(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  const clean = path.split(/[?#]/)[0].toLowerCase();
  return /^\/[a-z0-9/_-]{0,119}$/.test(clean) ? clean : null;
}

// ---------------------------------------------------------------- what an event means

const EVENT_STEPS: Record<string, VisitStepKind> = {
  booking_start: "booking",
  service_selected: "service",
  slot_picked: "slot",
  begin_checkout: "checkout",
  payment_failed: "pay-failed",
  payment_dismissed: "pay-closed",
  booking_confirmed: "booked",
};

/** The step an analytics event (analytics.ts) stands for, or null for one the record has no use for. */
export function stepOfEvent(name: string, params: Record<string, unknown> = {}): Omit<VisitStep, "t"> | null {
  const k = EVENT_STEPS[name];
  if (!k) return null;
  const w = params.visit_mode;
  return typeof w === "string" && WHICH[k]?.includes(w) ? { k, w } : { k };
}

// ---------------------------------------------------------------- where they came from

const SOURCES: [RegExp, string][] = [
  [/(^|\.)google\./, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(duckduckgo|ecosia|yahoo|yandex)\./, "search"],
  [/(^|\.)(instagram\.com|l\.instagram\.com)$|^instagram$|^ig$/, "instagram"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$|^facebook$|^fb$/, "facebook"],
  [/(^|\.)(whatsapp\.com|wa\.me)$|^whatsapp$/, "whatsapp"],
  [/(^|\.)(youtube\.com|youtu\.be)$|^youtube$/, "youtube"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$|^linkedin$/, "linkedin"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$|^twitter$|^x$/, "x"],
  [/(^|\.)(mail\.google\.com|outlook\.[a-z.]+|mail\.yahoo\.com)$|^e?mail$|^newsletter$/, "email"],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/, "ai"],
];
const SOURCE_WORDS: Record<string, string> = {
  direct: "Direct",
  google: "Google search",
  "google-ads": "Google Ads",
  bing: "Bing search",
  search: "Another search engine",
  instagram: "Instagram",
  facebook: "Facebook",
  whatsapp: "WhatsApp link",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  email: "Email",
  ai: "An AI assistant",
};

function sourceWordOf(host: string): string | null {
  // Mail and assistants live on a search engine's own domain: the narrower name wins.
  for (const key of ["email", "ai"]) if (SOURCES.some(([re, s]) => s === key && re.test(host))) return key;
  return SOURCES.find(([re]) => re.test(host))?.[1] ?? null;
}

/**
 * Where a visit came from: a campaign's own tag first, then the site that
 * linked here. Another site is kept by its name alone ("example.com"), never
 * the page it was on. Worked out in the browser, which is the only place it
 * is known.
 */
export function visitSource(referrer: string, search: string, ownHost: string): string {
  const q = new URLSearchParams(search);
  if (q.has("gclid") || /^(cpc|ppc|paid)/i.test(q.get("utm_medium") ?? "")) return "google-ads";
  const tag = (q.get("utm_source") ?? "").trim().toLowerCase();
  if (tag) return sourceWordOf(tag) ?? (/^[a-z0-9.-]{2,60}$/.test(tag) ? tag : "direct");
  let host = "";
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : "";
  } catch {
    host = "";
  }
  host = host.replace(/^www\./, "");
  if (!host || host === ownHost.toLowerCase().replace(/^www\./, "")) return "direct";
  return sourceWordOf(host) ?? (/^[a-z0-9.-]{2,60}$/.test(host) ? host : "direct");
}

/** "Google search", "WhatsApp link", or the other site's own name. */
export function visitSourceText(source: string | null): string {
  if (!source) return "Not known";
  return SOURCE_WORDS[source] ?? source;
}

// ---------------------------------------------------------------- what the server works out

/** "Android phone · Chrome", from the browser's own description of itself; null for a robot, which is not a visitor. */
export function visitDevice(userAgent: string | null): string | null {
  const ua = userAgent ?? "";
  if (!ua || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python|node-fetch|monitor/i.test(ua)) return null;
  const kind = /iPad/.test(ua)
    ? "iPad"
    : /iPhone|iPod/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? /Mobile/.test(ua) ? "Android phone" : "Android tablet"
        : /Windows/.test(ua)
          ? "Windows computer"
          : /Macintosh|Mac OS X/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux computer"
                : "Another device";
  const browser = /Instagram/.test(ua)
    ? "Instagram app"
    : /FBAN|FBAV/.test(ua)
      ? "Facebook app"
      : /Edg/.test(ua)
        ? "Edge"
        : /OPR|Opera/.test(ua)
          ? "Opera"
          : /SamsungBrowser/.test(ua)
            ? "Samsung browser"
            : /Firefox|FxiOS/.test(ua)
              ? "Firefox"
              : /Chrome|CriOS/.test(ua)
                ? "Chrome"
                : /Safari/.test(ua)
                  ? "Safari"
                  : null;
  return browser ? `${kind} · ${browser}` : kind;
}

/** Phone, Tablet or Computer, from the words above. */
export function visitDeviceKind(device: string | null): "Phone" | "Tablet" | "Computer" | "Other" {
  if (!device) return "Other";
  if (/phone/i.test(device)) return "Phone";
  if (/ipad|tablet/i.test(device)) return "Tablet";
  return /computer|^mac|chromebook/i.test(device) ? "Computer" : "Other";
}

/** The city the hosting platform reports for the connection (percent-encoded), or null. */
export function visitCity(header: string | null): string | null {
  if (!header) return null;
  try {
    const city = decodeURIComponent(header).trim();
    return /^[\p{L}\p{M}][\p{L}\p{M} .'’()-]{0,79}$/u.test(city) ? city : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the report a browser sends

export type VisitReport = { kind: "counted" } | { kind: "followed"; visitorId: string; policyVersion: string; source: string; steps: VisitStep[] };

/** Checks a POST body. Who is signed in, the place, the device and the time are worked out on the server. */
export function validateVisitReport(body: unknown, nowMs: number): { ok: true; value: VisitReport } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request." };
  const b = body as Record<string, unknown>;
  if (b.counted === true) return { ok: true, value: { kind: "counted" } };
  if (typeof b.visitorId !== "string" || !UUID.test(b.visitorId)) return { ok: false, error: "Invalid visitor." };
  if (typeof b.policyVersion !== "string" || !/^[0-9a-z.-]{1,32}$/i.test(b.policyVersion)) return { ok: false, error: "Invalid policy version." };
  if (!Array.isArray(b.steps) || b.steps.length === 0 || b.steps.length > MAX_STEPS_PER_REPORT) return { ok: false, error: "Invalid steps." };
  const steps: VisitStep[] = [];
  for (const raw of b.steps) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid step." };
    const s = raw as Record<string, unknown>;
    if (typeof s.k !== "string" || !(VISIT_STEPS as readonly string[]).includes(s.k)) return { ok: false, error: "Invalid step." };
    const k = s.k as VisitStepKind;
    const ago = typeof s.ago === "number" && Number.isFinite(s.ago) ? Math.min(MAX_AGO_MS, Math.max(0, Math.round(s.ago))) : 0;
    const step: VisitStep = { t: nowMs - ago, k };
    if (k === "page") {
      const p = visitPage(s.p);
      if (!p) continue;
      step.p = p;
    } else if (typeof s.w === "string" && WHICH[k]?.includes(s.w)) {
      step.w = s.w;
    }
    steps.push(step);
  }
  if (!steps.length) return { ok: false, error: "Invalid steps." };
  const source = typeof b.source === "string" && /^[a-z0-9.-]{1,60}$/.test(b.source) ? b.source : "direct";
  return { ok: true, value: { kind: "followed", visitorId: b.visitorId.toLowerCase(), policyVersion: b.policyVersion, source, steps } };
}
