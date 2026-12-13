import * as Sentry from "@sentry/nextjs";
import { SENTRY_TUNNEL_PATH, sharedSentryOptions } from "@/lib/sentryOptions";

// Error reporting in the browser -- see src/lib/sentryOptions.ts for what is
// sent and src/lib/sentryScrub.ts for what never is. Inert without a DSN.
Sentry.init({
  ...sharedSentryOptions(),
  tunnel: SENTRY_TUNNEL_PATH,
});

// Sentry names client-side navigations through this hook. Tracing is off,
// so it records nothing today; exporting it keeps the SDK from warning.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
