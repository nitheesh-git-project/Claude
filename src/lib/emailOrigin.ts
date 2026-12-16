import { PRODUCTION_ORIGIN, STAGING_ORIGIN } from "./seo";

type Env = Record<string, string | undefined>;

/**
 * The origin that links in outgoing email are built from.
 *
 * The request's Host / X-Forwarded-Host header is chosen by whoever sends the
 * request, and an email goes out from the clinic's real sender to someone
 * else (a therapist, the clinic inbox). So a header is accepted only when it
 * names one of the clinic's own domains or a local dev server; anything else
 * falls back to the fixed domain of this deployment. Dependency-free so it can
 * be unit tested; the server modules pass the headers in.
 */
export function emailOrigin(host: string | null, proto: string | null, env: Env): string {
  const fallback =
    env.VERCEL_ENV === "preview" ? STAGING_ORIGIN : PRODUCTION_ORIGIN;
  if (!host) return fallback;
  const name = host.trim().toLowerCase();
  const local = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(name);
  if (local) return `${proto === "https" ? "https" : "http"}://${name}`;
  const allowed = [PRODUCTION_ORIGIN, STAGING_ORIGIN].map((o) => new URL(o).host);
  if (allowed.includes(name)) return `https://${name}`;
  return fallback;
}
