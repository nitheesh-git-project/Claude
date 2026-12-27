/**
 * One shared answer to "can this browser reach the internet right now?".
 *
 * `navigator.onLine` alone is not enough: it reads true on a Wi-Fi network
 * with no uplink, which is the common failure. So a request that dies with
 * a browser network error asks our own site one question, and only no answer
 * there marks the connection down: one dead request is not a dead connection
 * (an ad blocker stopping a tracker, or a network that blocks the database's
 * address, both said "You're offline" to people who were not). Any request
 * that comes back (or the browser's `online` event) marks it up again.
 * Client-only: every function is a no-op on the server.
 */
import { isNetworkFailureMessage, OFFLINE_MESSAGE, UNREACHABLE_MESSAGE } from "./networkError";

/** How long our own site has to answer before the connection counts as down. */
const OWN_SITE_TIMEOUT_MS = 4000;

const listeners = new Set<() => void>();
let failed = false;
let installed = false;

function emit() {
  listeners.forEach((l) => l());
}

export function subscribeNetwork(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while the browser says offline or a request has just failed to get out. */
export function isOfflineNow(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.onLine === false || failed;
}

function setFailed(next: boolean) {
  if (failed === next) return;
  failed = next;
  emit();
}

/**
 * Wraps window.fetch once. A rejected request whose error is the browser's
 * generic network text gets our wording in place (same TypeError, so any
 * `instanceof` check still holds): "no internet" when our own site does not
 * answer either, which also flips the status, and "couldn't connect to our
 * server" when it does. A resolved request clears the status. Never changes a response, never swallows an error.
 */
export function installNetworkGuard(): () => void {
  if (typeof window === "undefined" || installed) return () => {};
  installed = true;
  const original = window.fetch.bind(window);
  // Several requests often die together; they share one question.
  let asking: Promise<boolean> | null = null;
  const ownSiteAnswers = () => {
    if (navigator.onLine === false) return Promise.resolve(false);
    asking ??= original("/icon.png", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(OWN_SITE_TIMEOUT_MS),
    })
      .then(
        () => true,
        () => false
      )
      .finally(() => {
        asking = null;
      });
    return asking;
  };
  const guarded: typeof window.fetch = async (...args) => {
    try {
      const res = await original(...args);
      setFailed(false);
      return res;
    } catch (err) {
      if (err instanceof TypeError && isNetworkFailureMessage(err.message)) {
        const online = await ownSiteAnswers();
        setFailed(!online);
        err.message = online ? UNREACHABLE_MESSAGE : OFFLINE_MESSAGE;
      }
      throw err;
    }
  };
  window.fetch = guarded;
  const onOnline = () => {
    failed = false;
    emit();
  };
  const onOffline = () => emit();
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  return () => {
    if (window.fetch === guarded) window.fetch = original;
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    installed = false;
  };
}
