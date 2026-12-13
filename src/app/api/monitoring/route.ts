import { POST as forwardToSentry } from "@sentry/nextjs/tunnel";
import { sentryDsn } from "@/lib/sentryOptions";

// The browser's Sentry reports arrive here (the `tunnel` in
// src/instrumentation-client.ts) and are forwarded to Sentry without the
// visitor's cookies or headers, for this app's own DSN only -- any other DSN
// is refused with a 403. With no DSN configured monitoring is off and there
// is nothing here: a 404, not the SDK's "Tunnel not configured" 500.
export async function POST(request: Request): Promise<Response> {
  if (!sentryDsn()) return new Response(null, { status: 404 });
  return forwardToSentry(request);
}
