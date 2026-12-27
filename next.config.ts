import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Sent on every response. None of these existed, which for an app holding
// clinical records and running a payment flow meant the admin dashboard and
// the patient's health profile were both framable by any site.
//
// CSP is deliberately absent from this list and shipped report-only below:
// Razorpay's checkout injects its own script and iframe, the splash boot
// script in the document head is inline by necessity (see
// src/lib/splashScreen.ts -- it has to run before first paint), and Next
// itself inlines hydration data. Enforcing a policy written blind would
// take down checkout. Collect reports first, then promote the header.
const SECURITY_HEADERS = [
  // Nothing in this app is meant to be embedded anywhere.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // A referral token and an appointment id both travel in URLs here, so a
  // full referrer to a third party would leak them.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The camera is this site's own, for one thing: measuring a movement on the
  // patient's device during a guided check (the picture never leaves it --
  // docs/rules/clinical.md "Measuring with the patient's camera"). No
  // embedded frame from anywhere else gets it. display-capture is the same
  // rule for the physiotherapist reading their own call's tab ("Measuring on
  // the call").
  { key: "Permissions-Policy", value: "camera=(self), display-capture=(self), microphone=(), geolocation=(), payment=(), interest-cohort=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  // Report-only: this is the policy we intend to enforce, and until the
  // reports come back clean it must not be the one that breaks a payment.
  {
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      // 'wasm-unsafe-eval': the camera panel's body tracker is WebAssembly,
      // served from this site (public/vendor/mediapipe, copy-pose-wasm.mjs).
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://checkout.razorpay.com https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline'",
      // Any https host: catalog covers and testimonial photos are URLs an
      // admin pastes from wherever the picture lives, rendered as a plain
      // <img> (CatalogImage.tsx), so no fixed list of hosts can be right.
      // An image cannot run code; script-src is where the policy holds.
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.razorpay.com https://lumberjack.razorpay.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://storage.googleapis.com",
      "frame-src https://*.razorpay.com https://api.razorpay.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      // Where violations go: /api/csp-report logs each new one, and those
      // logs are what decide when this policy can be enforced.
      "report-uri /api/csp-report",
      "report-to csp",
    ].join("; "),
  },
  // The Reporting API's name for that endpoint (the `report-to csp` above).
  { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
];

/**
 * The Supabase projects whose public Storage buckets the image optimizer
 * may fetch from: this deployment's own (NEXT_PUBLIC_SUPABASE_URL, read at
 * build time) and the two real ones, staging and production. It used to be
 * `*.supabase.co`, which let anyone use this site to resize images held in
 * any Supabase project in the world.
 */
const SUPABASE_IMAGE_HOSTS = (() => {
  const hosts = new Set(["hqhhnkjkrpyhudmgmawm.supabase.co", "cfyduzcvrnpmwfnoawuv.supabase.co"]);
  try {
    const own = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (own.protocol === "https:" && own.hostname.endsWith(".supabase.co")) hosts.add(own.hostname);
  } catch {
    // Unset or not a URL: the two real projects only.
  }
  return [...hosts];
})();

const nextConfig: NextConfig = {
  // Which deployment a Sentry report came from, readable in the browser:
  // Vercel's VERCEL_ENV is server-only, so it is inlined here at build time.
  env: {
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env.VERCEL_ENV ?? "development",
  },
  // `motion` is a barrel: importing one component from it pulls the whole
  // module graph into the client bundle before tree-shaking gets a chance.
  // This rewrites those imports to the specific files, which is the
  // difference between shipping the animation library and shipping the two
  // pieces of it this app actually animates with.
  experimental: {
    optimizePackageImports: ["motion"],
  },
  images: {
    // AVIF first, WebP second, original last. The public pages carry 3.8 MB
    // of photography in public/photos (the conditions hero alone is 302 KB
    // as JPEG), and AVIF is routinely a third of that at the same visual
    // quality. Next only serves a format the requesting browser lists in
    // its Accept header, so the JPEG remains the answer for anything that
    // cannot take the other two -- this adds a better option rather than
    // removing the working one.
    formats: ["image/avif", "image/webp"],
    // Avatars live in Supabase Storage's public buckets -- see
    // SUPABASE_IMAGE_HOSTS for which projects.
    remotePatterns: SUPABASE_IMAGE_HOSTS.map((hostname) => ({
      protocol: "https" as const,
      hostname,
      pathname: "/storage/v1/object/public/**",
    })),
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The site's clips (public/videos) were served "max-age=0,
      // must-revalidate", so every visit checked again before a 1-3 MB file
      // could start and a returning visitor saw the still frame for a beat.
      // A day in the browser, a year at Vercel's edge (cleared on every
      // deploy, so a re-cut clip still reaches everyone by the next day), and
      // a week of serving the old copy while a new one is fetched.
      {
        source: "/videos/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800" }],
      },
    ];
  },
};

// Error reporting (src/lib/sentryOptions.ts). Source maps are uploaded only
// when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are all set, which
// gives readable stack traces; without them the build is unchanged and
// reports carry minified ones. Never fails a build over Sentry.
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  telemetry: false,
  sourcemaps: { disable: !uploadSourceMaps },
  // Our own tunnel is /api/monitoring. Left unset, a Vercel build writes a
  // second one at /sentry-tunnel plus a rewrite of every path that carries a
  // Sentry content type -- a route nobody reviewed. False turns that off.
  tunnelRoute: false,
});
