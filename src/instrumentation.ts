import * as Sentry from "@sentry/nextjs";
import { sharedSentryOptions } from "@/lib/sentryOptions";

// Error reporting on the server and the edge -- see src/lib/sentryOptions.ts.
// Inert without a DSN.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    Sentry.init({
      ...sharedSentryOptions(),
      // Answers the browser's reports at /api/monitoring and forwards them,
      // without the visitor's cookies or headers, to this DSN only.
      integrations: [Sentry.serveTunnelIntegration()],
    });
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    Sentry.init(sharedSentryOptions());
  }
}

// A throw in a Server Component, route handler or the proxy.
export const onRequestError = Sentry.captureRequestError;
