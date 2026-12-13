// The Sentry settings every runtime shares: the browser
// (src/instrumentation-client.ts), the Node server and the edge
// (src/instrumentation.ts). Errors only -- no performance tracing, no
// session replay (a replay would record a patient's screen, health record
// included) -- and every event passes through sentryScrub.ts first.
//
// With no NEXT_PUBLIC_SENTRY_DSN set, `enabled` is false and nothing is
// sent: local runs, CI and any deployment without the variable stay silent.

import { scrubBreadcrumb, scrubEvent } from "./sentryScrub";

/** The tunnel route: reports go to this site first, so ad-blockers that
 *  block Sentry's own address do not silently drop them. */
export const SENTRY_TUNNEL_PATH = "/api/monitoring";

export function sentryDsn(): string | undefined {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  return dsn ? dsn : undefined;
}

export function sharedSentryOptions() {
  const dsn = sentryDsn();
  return {
    dsn,
    enabled: Boolean(dsn),
    // "production" or "preview" (staging), inlined at build time by
    // next.config.ts; "development" anywhere else.
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "development",
    sendDefaultPii: false,
    tracesSampleRate: 0,
    // Noise a browser extension or an old phone produces, not a bug here.
    ignoreErrors: ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications"],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Sentry's own event and breadcrumb types differ per runtime
    beforeSend: (event: any) => scrubEvent(event),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
    beforeBreadcrumb: (crumb: any) => scrubBreadcrumb(crumb),
  };
}
