import { UNREACHABLE_MESSAGE } from "@/lib/networkError";

/** A sign-in that has not been answered by now is not going to be. */
export const AUTH_DEADLINE_MS = 15_000;

/**
 * The browser client's `fetch`: the page's own, with a time limit on Supabase
 * Auth requests. A network that swallows requests without refusing them left
 * the button on "Signing in..." until the browser gave up, minutes later.
 *
 * Auth only: a file upload may honestly take longer than this. `fetch` is read
 * at call time so the network guard (networkStatus.ts) is always in the path.
 */
export async function fetchWithAuthDeadline(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/auth/v1/")) return fetch(input, init);
  const deadline = AbortSignal.timeout(AUTH_DEADLINE_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
  try {
    return await fetch(input, { ...init, signal });
  } catch (error) {
    if (deadline.aborted && !init?.signal?.aborted) throw new TypeError(UNREACHABLE_MESSAGE);
    throw error;
  }
}
