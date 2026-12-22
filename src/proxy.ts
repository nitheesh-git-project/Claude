import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { IMPERSONATION_COOKIE } from "@/lib/impersonation";
import { isImpersonatedWrite, recordImpersonatedWrite } from "@/lib/impersonationAudit";
import { GEO_COOKIE, geoCountryFromHeaders } from "@/lib/countryGeo";
import { HOME_PREVIEW_COOKIE, HOME_PREVIEW_PATH, wantsHomePreview } from "@/lib/homeVariant";

const DASHBOARD_PREFIXES = ["/patient/dashboard", "/therapist/dashboard", "/admin/dashboard", "/hospital/dashboard"];

/**
 * Hands the browser the country the hosting platform says this request came
 * from, in a cookie its script can read. Public pages are statically cached,
 * so the server cannot price them per visitor; the page's own script reads
 * this and formats prices in the visitor's currency (PricingProvider).
 * Written only when it is missing or has changed, and never decides a
 * charge -- checkout routes read the header again themselves. On public
 * pages the matcher only runs the proxy while the cookie is missing, so a
 * visitor who moves country keeps the old one until it expires (30 days);
 * display only, and the footer's country picker overrides it.
 */
function withGeoCookie(request: NextRequest, response: NextResponse): NextResponse {
  const detected = geoCountryFromHeaders(request.headers);
  if (detected && request.cookies.get(GEO_COOKIE)?.value !== detected) {
    response.cookies.set(GEO_COOKIE, detected, {
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return response;
}

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // API routes pass straight through -- they do their own auth -- and the
  // proxy only looks at them for one thing: a change made while an admin is
  // signed in as somebody else, which is recorded under the admin off the
  // response path. With no marker cookie this is a cookie read and nothing
  // else. See src/lib/impersonationAudit.ts.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    if (
      isImpersonatedWrite(
        request.method,
        request.nextUrl.pathname,
        request.cookies.has(IMPERSONATION_COOKIE)
      )
    ) {
      event.waitUntil(recordImpersonatedWrite(request));
    }
    return NextResponse.next();
  }
  const path = request.nextUrl.pathname;
  if (DASHBOARD_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return withGeoCookie(request, await updateSession(request));
  }
  // An admin previewing the new home page asked for it with a cookie on their
  // own browser. `/` is statically cached for everybody, so the preview is a
  // separate, per-request page; it checks the admin session itself and shows
  // anyone else the live home page (src/lib/homeVariant.ts).
  if (path === "/" && wantsHomePreview(request.cookies.get(HOME_PREVIEW_COOKIE)?.value)) {
    return withGeoCookie(
      request,
      NextResponse.rewrite(new URL(`${HOME_PREVIEW_PATH}${request.nextUrl.search}`, request.url))
    );
  }
  // Every other page: nothing but the country cookie. The matcher only sends
  // a public page here while that cookie is missing, so this runs once per
  // visitor (per cookie lifetime), not on every page view.
  return withGeoCookie(request, NextResponse.next());
}

// Matcher values must be literals (Next reads them at build time), so the
// cookie names below are spelled out: "mr_geo" is GEO_COOKIE
// (src/lib/countryGeo.ts) and "mr_home_preview" is HOME_PREVIEW_COOKIE
// (src/lib/homeVariant.ts). Rename one there and it must change here too.
export const config = {
  matcher: [
    "/patient/dashboard/:path*",
    "/therapist/dashboard/:path*",
    "/admin/dashboard/:path*",
    "/hospital/dashboard/:path*",
    "/api/:path*",
    // The admin's home-page preview: only `/`, only with the preview cookie.
    { source: "/", has: [{ type: "cookie", key: "mr_home_preview", value: "1" }] },
    // Every other page, only until the visitor has a country cookie. Public
    // pages are statically cached; running the proxy on every view of them
    // spent compute on a cookie the browser already held. Not Next's own
    // assets, not a file with an extension, not the API (listed above).
    { source: "/((?!_next/|api/|.*\\..*).*)", missing: [{ type: "cookie", key: "mr_geo" }] },
  ],
};
