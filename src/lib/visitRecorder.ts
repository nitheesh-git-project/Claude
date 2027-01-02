// The browser's half of the visit record (visitRecord.ts has the rules).
//
// Nothing is followed until the visitor has said yes to analytics under the
// Cookie policy as it stands now: an older yes did not cover this. Steps wait
// a moment and go together, so a page costs one small request at most, and
// every failure is swallowed -- a visit record is never the reason a page or
// a payment fails.

import { COOKIE_POLICY_VERSION, consentVisitorId, isCurrentConsent, readCookieConsent } from "@/lib/cookieConsent";
import { MAX_STEPS_PER_REPORT, stepOfEvent, visitSource, type VisitStep } from "@/lib/visitRecord";

const WAIT_MS = 1500;

let waiting: VisitStep[] = [];
let timer: number | null = null;
let source: string | null = null;
let followed = false;
let counted = false;

/** Whether this browser may be followed: a yes to analytics, under today's policy. */
export function mayFollowVisit(): boolean {
  const consent = readCookieConsent();
  return !!consent?.analytics && isCurrentConsent(consent);
}

function post(body: unknown): void {
  void fetch("/api/visit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify(body),
  }).catch(() => undefined);
}

/** Sends what is waiting, unless the yes was taken back meanwhile. */
export function flushVisitSteps(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const steps = waiting;
  waiting = [];
  try {
    if (!steps.length || !mayFollowVisit()) return;
    const now = Date.now();
    post({
      visitorId: consentVisitorId(),
      policyVersion: COOKIE_POLICY_VERSION,
      source: source ?? "direct",
      steps: steps.slice(-MAX_STEPS_PER_REPORT).map(({ t, ...rest }) => ({ ...rest, ago: Math.max(0, now - t) })),
    });
  } catch {
    // See the top of the file.
  }
}

/** One thing the visitor did. Does nothing without their yes. */
export function noteVisitStep(step: Omit<VisitStep, "t">): void {
  try {
    if (!mayFollowVisit()) return;
    // Read once: the address bar and the referrer are the first page's only until the next one.
    source ??= visitSource(document.referrer, window.location.search, window.location.hostname);
    followed = true;
    waiting.push({ ...step, t: Date.now() });
    if (timer === null) timer = window.setTimeout(flushVisitSteps, WAIT_MS);
  } catch {
    // See the top of the file.
  }
}

/** The step an analytics event stands for, if it stands for one. */
export function noteVisitEvent(name: string, params?: Record<string, unknown>): void {
  const step = stepOfEvent(name, params);
  if (step) noteVisitStep(step);
}

/** One visit by somebody who is not followed: a time, and nothing else. Once per page load. */
export function countVisit(): void {
  try {
    if (counted || followed || mayFollowVisit()) return;
    counted = true;
    post({ counted: true });
  } catch {
    // See the top of the file.
  }
}
