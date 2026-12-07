// Shared helpers for the e2e suite. Everything here talks to Supabase and
// the app's own HTTP API directly (via Node/Playwright's request context,
// never a browser page) -- this suite is scoped to money-moving server
// logic, not UI rendering, per the QA plan's "lightweight" scope decision.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { currentTermsVersion, signupTermsMetadata } from "../src/lib/policyAcceptance";
import { COOKIE_POLICY_VERSION } from "../src/lib/cookieConsent";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/**
 * Signup metadata saying the Terms in force were agreed to, so an account a
 * spec creates is recorded as agreed by the database trigger and is not
 * stopped at the dashboards' "Agree to continue" (TermsGate). Only
 * `terms-acceptance.spec.ts` creates an account without it.
 */
export const TERMS_METADATA = signupTermsMetadata();

/** Records the Terms in force as agreed for an account that predates the
 *  tick box (the fixed QA accounts), unless it already has them. */
export async function ensureTermsAccepted(admin: SupabaseClient, userId: string): Promise<void> {
  const version = currentTermsVersion();
  const { data } = await admin
    .from("policy_acceptances")
    .select("id")
    .eq("user_id", userId)
    .eq("document", "terms_privacy")
    .eq("version", version)
    .limit(1);
  if (data && data.length > 0) return;
  const { error } = await admin
    .from("policy_acceptances")
    .insert({ user_id: userId, document: "terms_privacy", version, context: "reaccept" });
  if (error) throw new Error(`could not record terms acceptance for ${userId}: ${error.message}`);
}
// The QA accounts' shared password. It lives in .env.local (E2E_QA_PASSWORD)
// and, on CI's disposable stack, is generated per run -- never in this
// public repository, where anyone could read it and sign in to staging.
export const TEST_PASSWORD = process.env.E2E_QA_PASSWORD ?? "";

export const SUPABASE_URL = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
export const SUPABASE_ANON_KEY = requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
export const SUPABASE_SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set -- the e2e suite needs a real (test/staging) Supabase project's credentials in the environment or .env.local. See README.md.`
    );
  }
  return value;
}

export function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Signs in as a seeded test account and returns a `Cookie` header value
 * carrying a real session -- produced via @supabase/ssr's own
 * createServerClient/setSession (not hand-encoded), so it's byte-for-byte
 * what the app's own server client expects to read back.
 */
export async function cookieHeaderFor(email: string): Promise<string> {
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  // Retried, because the suite mints a session per spec and GoTrue rate-limits
  // its token endpoint under that burst. A throttled sign-in comes back with
  // an empty body, so the thrown message read `sign-in failed for ...: {}` --
  // which looks exactly like a missing or mis-seeded fixture and sent the
  // reader to `npm run seed:qa` for a problem seeding cannot fix.
  //
  // The status and error name go in the message for the same reason: the one
  // thing that tells a 429 apart from a genuinely wrong password is the thing
  // the old message dropped.
  let data: Awaited<ReturnType<typeof anon.auth.signInWithPassword>>["data"] | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await anon.auth.signInWithPassword({ email, password: TEST_PASSWORD });
    if (!result.error && result.data.session) {
      data = result.data;
      break;
    }
    lastError = result.error;
    const status = (result.error as { status?: number } | null)?.status;
    // 400 with a real message is a wrong password or a missing account, and no
    // amount of waiting fixes it. Anything else -- 429, 5xx, an empty body --
    // is worth one more try.
    const permanent = status === 400 && !!result.error?.message && result.error.message !== "{}";
    if (permanent) break;
    await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
  }
  if (!data?.session) {
    const e = lastError as { message?: string; name?: string; status?: number } | null;
    throw new Error(
      `sign-in failed for ${email} after 4 attempts: ` +
        `status=${e?.status ?? "?"} name=${e?.name ?? "?"} message=${e?.message || "(empty body)"}`
    );
  }

  const collected: { name: string; value: string }[] = [];
  const ssrClient = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => [],
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) collected.push({ name, value });
      },
    },
  });
  const { error: setError } = await ssrClient.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (setError) throw new Error(`setSession failed for ${email}: ${setError.message}`);
  return collected.map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join("; ");
}

/**
 * The same session as cookieHeaderFor(), shaped for a browser context.
 *
 * Signing in through the login page needs the *browser* to reach Supabase,
 * which a sandboxed environment with an egress proxy may not allow (Node
 * does, the browser does not -- the symptom is a bare "Failed to fetch" on
 * the auth call). Minting the session in Node and handing the browser the
 * resulting cookies keeps the UI specs testing the dashboard rather than
 * testing the environment's network policy.
 */
export async function browserCookiesFor(email: string) {
  const header = await cookieHeaderFor(email);
  const { hostname } = new URL(BASE);
  return header.split("; ").map((pair) => {
    const index = pair.indexOf("=");
    return {
      name: pair.slice(0, index),
      value: pair.slice(index + 1),
      domain: hostname,
      path: "/",
    };
  });
}

/**
 * The database URL when this run is on the quality gate's own disposable
 * stack, otherwise null.
 *
 * scripts/ci/provision-local-stack.sh declares such a run with
 * CI_LOCAL_STACK=1 and exports DATABASE_URL for the stack's Postgres. Both
 * URLs must be loopback as well, so a stray DATABASE_URL in a developer's
 * shell can never make a hosted project look local. (Mirrors
 * `usesLocalDatabase` in scripts/lib/sqlTarget.mjs, which Playwright's CJS
 * loader cannot import.)
 */
export function localDatabaseUrl(): string | null {
  const database = process.env.DATABASE_URL;
  if (process.env.CI_LOCAL_STACK !== "1" || !database) return null;
  const loopback = (value: string) => {
    try {
      return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(value).hostname.toLowerCase());
    } catch {
      return false;
    }
  };
  return loopback(database) && loopback(SUPABASE_URL) ? database : null;
}

/**
 * The connection to re-apply schema.sql with on the gate's local stack.
 *
 * The local image's supautils stops the postgres role dropping
 * storage.objects policies for the rest of a session once a caught
 * `duplicate_object` from `alter publication` has fired -- which every
 * re-application of schema.sql does -- so a restore run as postgres fails
 * part-way and leaves the schema degraded. provision-local-stack.sh exports
 * SCHEMA_APPLY_DATABASE_URL (the stack's superuser, loopback only) for
 * exactly this; everything else keeps using DATABASE_URL.
 */
export function localSchemaApplyUrl(): string | null {
  const local = localDatabaseUrl();
  if (!local) return null;
  const apply = process.env.SCHEMA_APPLY_DATABASE_URL;
  try {
    if (apply && ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(apply).hostname.toLowerCase())) return apply;
  } catch {
    // fall through to the ordinary connection
  }
  return local;
}

/**
 * Refuses to run a spec that writes things a real project must never hold
 * (an append-only settlement row, a completed session) anywhere but the
 * gate's disposable stack. Call it in `beforeAll`; a developer who
 * deliberately runs such a spec against their own scratch project sets
 * E2E_ALLOW_APPEND_ONLY_WRITES=1 and takes responsibility for that project.
 */
export function assertDisposableStack(why: string): void {
  if (localDatabaseUrl() || process.env.E2E_ALLOW_APPEND_ONLY_WRITES === "1") return;
  throw new Error(
    `${why} -- this spec writes rows that can never be removed, so it only runs on the quality gate's ` +
      "disposable local stack (CI_LOCAL_STACK=1 with a loopback DATABASE_URL). " +
      "Set E2E_ALLOW_APPEND_ONLY_WRITES=1 only for a scratch project that holds no real people."
  );
}

export const QA_EMAILS = {
  admin: "qa.admin@example.test",
  therapistA: "qa.therapist.a@example.test",
  therapistB: "qa.therapist.b@example.test",
  therapistC: "qa.therapist.c@example.test",
  patientA: "qa.patient.a@example.test",
  patientB: "qa.patient.b@example.test",
  hospital: "qa.hospital@example.test",
} as const;

export async function profileIdFor(admin: SupabaseClient, email: string): Promise<string> {
  const { data, error } = await admin.from("profiles").select("id").eq("email", email).single();
  if (error || !data) throw new Error(`no seeded profile for ${email} -- run the e2e global setup first`);
  return data.id;
}

/**
 * An ISO instant `hoursAhead` from now, landing exactly on the hour.
 *
 * `new Date(Date.now() + n * 3_600_000)` carries whatever minutes the clock
 * happened to hold, so a slot built that way is only ever bookable when the
 * suite is run exactly on the hour. Every door that writes a slot time
 * refuses the rest with `NOT_WHOLE_HOUR_ERROR` -- "Sessions start on the
 * hour" -- which surfaces as a 400 where the spec expected its own rule to
 * be the thing under test, so a bulk-limit test reported the limit was not
 * enforced and a concurrency test saw both racers lose.
 *
 * The minutes are zeroed in local time, and `playwright.config.ts` pins that
 * to the clinic's zone -- which is the zone the routes judge against, since
 * the rule is checked in the booking's own timezone rather than the
 * server's.
 */
export function wholeHourFromNow(hoursAhead: number): string {
  const d = new Date(Date.now() + hoursAhead * 3_600_000);
  d.setMinutes(0, 0, 0);
  return d.toISOString();
}

/**
 * Whether the *browser* can reach Supabase.
 *
 * Node can and the browser may not: a sandbox with an egress proxy commonly
 * allows the server process out and leaves the page with no network at all.
 * `browserCookiesFor` covers authentication for exactly that reason, but it
 * cannot cover *data* -- a page that resolves something with the browser-side
 * client still needs the browser to get out.
 *
 * Several specs test screens built on such a read: `WrongAccountForBooking`
 * only renders once the client has looked up its own profile, and the booking
 * wizard resolves `?therapist=` against `public_therapist_profiles` from the
 * browser because `/book` is ISR-cached and cannot do it server-side. With no
 * egress those screens never render, and the specs fail describing a product
 * that works.
 *
 * Probed once per worker, from inside a real page so it measures what the
 * page can do rather than what Node can.
 */
let browserEgress: boolean | null = null;

export async function browserReachesSupabase(page: Page): Promise<boolean> {
  if (browserEgress !== null) return browserEgress;
  try {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    browserEgress = await page.evaluate(async (url) => {
      try {
        await fetch(url, { mode: "no-cors" });
        return true;
      } catch {
        return false;
      }
    }, `${SUPABASE_URL}/rest/v1/`);
  } catch {
    browserEgress = false;
  }
  return browserEgress;
}

/** Skips the calling test when the browser has no route to Supabase. */
export async function skipWithoutBrowserEgress(page: Page): Promise<void> {
  const ok = await browserReachesSupabase(page);
  test.skip(
    !ok,
    "this browser has no network route to Supabase -- the screen under test " +
      "renders from a client-side read, so it cannot appear here. Runs " +
      "normally wherever the browser can reach the project."
  );
}

// --------------------------------------------------------------------------
// Fixture cleanup
// --------------------------------------------------------------------------
// A spec that inserts a purchase or an appointment straight into the
// database -- rather than going through the booking routes -- must delete it
// again, and the reason is not tidiness.
//
// `bookHomeVisitSession` claims a visit on `visits_used` before it inserts
// the appointment; a direct insert does not. So a leftover fixture
// appointment is a visit the ledger has reserved and the legacy counter has
// never heard of, which is exactly what `verify_entitlement_balances()`
// reports -- and it reports it for ever, because nothing sweeps it. One
// abandoned fixture per run turned Settings -> System Health permanently red
// for the clinic owner: nine "balances that disagree" and eight "sessions
// with no video link" (a direct insert never asks Google for an event
// either), none of which described anything wrong with the product.
//
// The markers below are what a one-off clean-up can still find residue by,
// so keep the spec and the script using the same strings.
export const E2E_MARKERS = {
  /** Appointments inserted directly by the concurrency specs. */
  visitAddressLine1: "E2E Race Test Road",
  /** Saved addresses inserted by the bulk-limit spec. */
  savedAddressLine1: "E2E Bulk Limit Test Address",
  /** Referrals inserted by the assign-referral race spec. */
  referralNamePrefix: "E2E Race Referral",
  /** Razorpay payment ids the refund race spec mints for uncapturable orders. */
  fakePaymentIdPrefix: "pay_e2erace",
  /**
   * The one cancelled session `refund-attempts.spec.ts` hangs its attempts
   * off, in `appointments.notes`.
   *
   * It is deliberately **not** in the clean-up script's reach: nothing can
   * remove a `refund_attempts` row, so nothing can remove the appointment it
   * points at either. The spec reuses one fixture across runs and leaves it
   * resolved rather than red, which is the whole of the tidy-up available
   * here. This entry exists so the next person finds the marker rather than
   * a mystery session.
   */
  refundAttemptNote: "e2e-refund-attempt",
  /**
   * The name `dev-reachout.spec.ts` gives every `dev_reachouts` row it makes,
   * public form and direct insert alike, and the one it deletes by. Nothing
   * else references the table (its one foreign key is `on delete set null`),
   * so a row left by a crashed run is only clutter on a Master Admin's
   * screen -- but it is the developer's own inbox, which is the one place a
   * fixture must not linger.
   */
  devReachoutName: "E2E Dev Reachout",
} as const;

/**
 * Removes home-visit fixture purchases and everything hanging off them, in
 * the order the foreign keys allow.
 *
 * `payments.target_home_visit_purchase_id` is ON DELETE SET NULL, so a
 * fixture payment left behind does not vanish with its purchase -- it
 * becomes a captured payment attached to nothing, which is its own finding
 * on the same System Health screen. Deleting the purchase without it trades
 * one red check for another.
 */
export async function deleteHomeVisitFixturePurchases(
  admin: SupabaseClient,
  purchaseIds: string[]
): Promise<void> {
  const ids = purchaseIds.filter(Boolean);
  if (ids.length === 0) return;
  // No ON DELETE behaviour on appointments.home_visit_purchase_id, so these
  // go first or the purchase delete is refused outright.
  await warnOnFailure("appointments", admin.from("appointments").delete().in("home_visit_purchase_id", ids));
  await warnOnFailure("payments", admin.from("payments").delete().in("target_home_visit_purchase_id", ids));
  await warnOnFailure(
    "home_visit_package_purchases",
    admin.from("home_visit_package_purchases").delete().in("id", ids)
  );
}

/**
 * Says so when a cleanup delete is refused, rather than swallowing it.
 *
 * The one refusal worth expecting: a purchase whose entitlement already
 * exists cascades into `session_credit_ledger`, which is append-only by
 * trigger. That happens only when `schema.sql` was applied while the run was
 * in flight, and `npm run clean:e2e` is what clears the result -- but a
 * silent failure here is how the residue accumulated unnoticed in the first
 * place.
 */
async function warnOnFailure(
  what: string,
  query: PromiseLike<{ error: { message: string } | null }>
): Promise<void> {
  const { error } = await query;
  if (error) {
    console.warn(`[e2e cleanup] could not delete ${what}: ${error.message} -- run \`npm run clean:e2e\``);
  }
}

/** Removes referral fixtures and any appointment pointing back at them. */
export async function deleteReferralFixtures(
  admin: SupabaseClient,
  referralIds: string[]
): Promise<void> {
  const ids = referralIds.filter(Boolean);
  if (ids.length === 0) return;
  await warnOnFailure("appointments", admin.from("appointments").delete().in("referral_id", ids));
  await warnOnFailure("patient_referrals", admin.from("patient_referrals").delete().in("id", ids));
}

// ---------------------------------------------------------------- paging

/**
 * Walks a list's pager (`ListPager`, "Next page of <noun>") until `target`
 * is on screen, and says whether it got there.
 *
 * A spec that seeds one row and then looks for it on the first page is
 * really asserting how many rows every *other* spec has left on that
 * account. The QA patients carry hundreds of sessions between runs, so a
 * fresh row lands on page two and the case fails on working code --
 * session-completed-cutoff asked for 200 per page and broke when patient A
 * crossed 215; unscheduled-purchases never widened its page and broke at
 * 11 rows. Following the pager is the only answer that does not move with
 * the residue.
 *
 * Polls until `timeout` on the last page rather than giving up at once, so
 * a list still loading reads as "not yet" rather than "not there".
 */
export async function pageUntilVisible(
  page: Page,
  nounPlural: string,
  target: Locator,
  { timeout = 30_000 }: { timeout?: number } = {}
): Promise<boolean> {
  const next = page.getByRole("button", { name: `Next page of ${nounPlural}` }).first();
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await target.first().isVisible().catch(() => false)) return true;
    if ((await next.count()) > 0 && (await next.isEnabled().catch(() => false))) {
      await next.click();
      continue;
    }
    if (Date.now() > deadline) return false;
    await page.waitForTimeout(500);
  }
}

/**
 * How many times `target` appears across every page of a list, from the
 * first page to the last. For the absence half of a filter assertion: a row
 * missing from page one may only be on page two.
 */
export async function countAcrossPages(page: Page, nounPlural: string, target: Locator): Promise<number> {
  const previous = page.getByRole("button", { name: `Previous page of ${nounPlural}` }).first();
  const next = page.getByRole("button", { name: `Next page of ${nounPlural}` }).first();
  while ((await previous.count()) > 0 && (await previous.isEnabled().catch(() => false))) {
    await previous.click();
  }
  let total = await target.count();
  while ((await next.count()) > 0 && (await next.isEnabled().catch(() => false))) {
    await next.click();
    total += await target.count();
  }
  return total;
}

/**
 * Makes sure Step 1 of the booking wizard has a service chosen, whichever of
 * its two shapes it renders.
 *
 * `ServicePicker` shows a dashed "What would you like help with?" trigger
 * when there is a choice to make, and **no dialog at all** when exactly one
 * service is on offer -- that one is stated as chosen, with a Change button
 * (see the component's own header). A walk that only knew the trigger timed
 * out on a working funnel the moment it ran against a catalogue with one
 * service, which is what a freshly provisioned stack has, and read as a
 * broken pay button or a missing cancellation notice. Which service is
 * chosen never matters to the callers; that one is, is what Step 1 needs.
 *
 * It also taps a time (and a language, when the clinic offers several):
 * Step 1 opens with the date chosen but **no hour and no multi-language
 * choice preselected**, and its Continue is disabled with "Pick a time to
 * continue" until they are answered. Which time never matters to the callers.
 */
export async function chooseAnyServiceOnStepOne(page: Page): Promise<void> {
  const trigger = page.getByRole("button", { name: /What would you like help with/ }).first();
  const chosen = page.getByRole("button", { name: "Change" }).first();
  await expect(trigger.or(chosen).first()).toBeVisible({ timeout: 60_000 });
  if (await trigger.isVisible()) {
    await trigger.click();
    await page.getByRole("dialog").getByRole("button", { name: "Choose this session" }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await pickTimeOnStepOne(page);
}

/**
 * Taps the first offered time on Step 1 of the booking wizard (and the first
 * language when more than one is on offer and none is chosen). The date is
 * already chosen on arrival; the hour deliberately is not.
 */
export async function pickTimeOnStepOne(page: Page): Promise<void> {
  const times = page.getByRole("radiogroup", { name: /^(Time|Available times)$/ });
  await expect(times).toBeVisible({ timeout: 60_000 });
  if ((await times.getByRole("radio", { checked: true }).count()) === 0) {
    await times.getByRole("radio").first().click();
  }
  const languages = page.getByRole("radiogroup", { name: "Language", exact: true });
  if ((await languages.count()) > 0 && (await languages.getByRole("radio", { checked: true }).count()) === 0) {
    await languages.getByRole("radio").first().click();
  }
}

/**
 * Waits for the brand splash to hand the page over. The splash paints over
 * everything on a cold open (docs/rules/public-site.md) and intercepts every
 * click until its own script removes `data-splash` from <html>; a click sent
 * before that lands on the splash and retries until the test times out,
 * which reads as a dead link rather than as a splash still showing.
 */
/** Answer the cookie pop-up before the page loads (all optional cookies
 *  off), for a spec about something else on the page: the card sits over
 *  the bottom-right corner while it is open. e2e/analytics-consent.spec.ts
 *  tests the pop-up itself. */
export async function answerCookieConsent(page: Page): Promise<void> {
  await page.addInitScript((version) => {
    try {
      localStorage.setItem(
        "mr_cookie_consent",
        JSON.stringify({ version, analytics: false, marketing: false, at: Date.now() })
      );
    } catch {}
  }, COOKIE_POLICY_VERSION);
}

export async function waitForSplashToClear(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-splash"), null, {
    timeout: 30_000,
  });
}

/**
 * Narrows (or restores) an admin's scope and fails loudly if the database
 * refused it.
 *
 * `profiles_keep_one_master_admin` refuses to narrow the last Master Admin
 * who can sign in -- correctly. On staging the owner's account is a second
 * one, so narrowing `qa.admin` always worked; on a fresh stack it was the
 * only one, every narrowing was refused, and because nobody checked the
 * update's error each spec went on as a *full* admin and reported that a
 * limited scope had reached a money route. seed:qa now seeds a second
 * Master Admin fixture (qa.admin.backup) for exactly this, and this helper
 * makes the next refusal say what it is instead of reading as an
 * authorization hole.
 */
export async function setQaAdminScope(admin: SupabaseClient, adminId: string, scope: string): Promise<void> {
  const { data, error } = await admin
    .from("profiles")
    .update({ admin_scope: scope })
    .eq("id", adminId)
    .select("admin_scope")
    .single();
  if (error || data?.admin_scope !== scope) {
    throw new Error(
      `could not set the QA admin's scope to "${scope}": ${error?.message ?? `it reads "${data?.admin_scope}"`}. ` +
        "If this is the keep-one-Master-Admin guard, run npm run seed:qa so qa.admin.backup exists."
    );
  }
}

/**
 * Marks an account's first-visit dashboard tutorial as seen. The tutorial
 * opens over a patient's, therapist's or hospital's dashboard until it is
 * finished or skipped, and takes every click. Global setup marks the QA
 * accounts seen; this is for a case that creates its own account, or that
 * runs after something cleared the flag.
 */
export async function markDashboardTourSeen(email: string): Promise<void> {
  const { error } = await adminClient()
    .from("profiles")
    .update({ onboarding_seen_at: new Date().toISOString() })
    .eq("email", email);
  if (error) throw new Error(`could not mark the dashboard tour seen for ${email}: ${error.message}`);
}

/**
 * A whole hour in the clinic's zone (IST), `daysAhead` from today, at
 * `hour` (6-23, the bookable range). Admin assignment now refuses a
 * therapist who is not working that hour (src/lib/therapistAssignability.ts),
 * so a spec that assigns needs a slot it can also open on the roster.
 */
export function clinicSlot(daysAhead: number, hour: number): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + daysAhead * 86_400_000);
  const dateKey = ist.toISOString().slice(0, 10);
  return new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00:00+05:30`).toISOString();
}

/**
 * Opens one hour on a therapist's roster for a spec (a one-off exception,
 * the same thing an admin adds on the Roster), and returns its cleanup. The
 * hour is read in the clinic's zone, as the roster is.
 */
export async function openTherapistHour(
  admin: SupabaseClient,
  therapistId: string,
  slotIso: string
): Promise<() => Promise<void>> {
  const ist = new Date(new Date(slotIso).getTime() + 5.5 * 3_600_000);
  const date = ist.toISOString().slice(0, 10);
  const hour = ist.getUTCHours();
  // The roster only holds 06:00-23:00 (a CHECK on the table). A slot outside
  // that - "two hours from now" run near midnight IST - cannot be opened,
  // and every route refuses it before looking at the roster anyway.
  if (hour < 6 || hour > 23) return async () => {};
  const { error } = await admin
    .from("therapist_availability_override")
    .upsert({ therapist_id: therapistId, date, hour, available: true, note: "e2e" }, { onConflict: "therapist_id,date,hour" });
  if (error) throw new Error(`openTherapistHour: ${error.message}`);
  return async () => {
    await admin
      .from("therapist_availability_override")
      .delete()
      .eq("therapist_id", therapistId)
      .eq("date", date)
      .eq("hour", hour)
      .eq("note", "e2e");
  };
}

/**
 * Insert a completed fixture appointment in the past, at the first hour the
 * therapist (and patient) has free. Specs that share a runner shard all park
 * fixture sessions for the same QA therapist in the past, so a fixed slot
 * collides with appointments_one_therapist_per_slot as soon as two of them
 * land in one job. Returns the new appointment's id.
 */
export async function insertPastFixtureAppointment(
  db: SupabaseClient,
  row: Record<string, unknown>,
  { daysAgo = 8 }: { daysAgo?: number } = {}
): Promise<string> {
  let last = "";
  for (let attempt = 0; attempt < 60; attempt++) {
    const slot = new Date(Date.now() - (daysAgo + Math.floor(attempt / 12)) * 86_400_000);
    slot.setUTCHours(2 + (attempt % 12), 30, 0, 0);
    const { data, error } = await db
      .from("appointments")
      .insert({ ...row, slot_time: slot.toISOString() })
      .select("id")
      .single();
    if (data) return data.id as string;
    if (error?.code === "23505" || error?.code === "23P01") {
      last = error.message;
      continue;
    }
    throw new Error(error?.message ?? "could not create the fixture appointment");
  }
  throw new Error(`no free past hour for the fixture appointment: ${last}`);
}

/**
 * A Supabase client signed in as one fixture account, so a spec can ask what
 * that person's own RLS lets them read -- the layer a session cookie reaches
 * without passing any route guard.
 */
export async function rlsClientFor(email: string): Promise<SupabaseClient> {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: TEST_PASSWORD });
  if (error) throw new Error(`sign-in for ${email} failed: ${error.message}`);
  return client;
}

/**
 * A throwaway account of its own for one spec, approved and active, with the
 * first-visit tour marked seen. For a case whose assertions would otherwise
 * be about how many rows every other spec has left on the shared QA patients
 * (a list that pages, a session in an overlapping slot). The address is an
 * `@example.test` one, which the quality gate's preflight requires of every
 * auth user. Pair it with `deleteFixtureAccount` in an `afterAll`.
 */
export async function createFixtureAccount(
  label: string,
  patch: Record<string, unknown> = {}
): Promise<{ id: string; email: string; name: string }> {
  const admin = adminClient();
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const email = `e2e.${slug}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
  const name = `E2E ${label}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
    user_metadata: { ...TERMS_METADATA, role: "patient", full_name: name },
  });
  if (error || !data.user) throw new Error(`could not create the ${label} fixture: ${error?.message}`);
  const { error: profileError } = await admin
    .from("profiles")
    .update({
      role: "patient",
      full_name: name,
      approved: true,
      active: true,
      onboarding_seen_at: new Date().toISOString(),
      ...patch,
    })
    .eq("id", data.user.id);
  if (profileError) throw new Error(`could not set up the ${label} fixture's profile: ${profileError.message}`);
  return { id: data.user.id, email, name };
}

/**
 * Removes a `createFixtureAccount` patient and the appointments it holds.
 * Says so, rather than throwing, when something refuses -- an append-only
 * row pointing at it, most likely -- so a cleanup never masks the assertion
 * that actually failed.
 */
export async function deleteFixtureAccount(id: string | undefined): Promise<void> {
  if (!id) return;
  const admin = adminClient();
  await warnOnFailure("appointments", admin.from("appointments").delete().eq("patient_id", id));
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) console.warn(`[e2e cleanup] could not delete fixture account ${id}: ${error.message}`);
}

/**
 * The patient's Health Profile keeps most of the record in closed <details>
 * blocks (B2: measures, examination, diary, answers, reports, past
 * recommendations). A spec that reads what is inside them opens them first,
 * the way a patient taps each one; the order and the closed default are
 * asserted by e2e/health-profile-layout.spec.ts.
 */
export async function openProfileBlocks(page: import("@playwright/test").Page): Promise<void> {
  // The dashboards stream in behind a loading screen (DashboardLoading), so
  // the page's load event can come before the profile's blocks exist. Wait
  // for them, or this opens nothing and the next click times out.
  await page.locator("details").first().waitFor({ state: "attached", timeout: 60_000 });
  await page.evaluate(() => {
    document.querySelectorAll("details").forEach((d) => {
      (d as HTMLDetailsElement).open = true;
    });
  });
}

/**
 * Lets a page's requests settle, for at most `timeout`, then carries on.
 *
 * Never use a bare `page.waitForLoadState("networkidle")` against the admin
 * dashboard. On the gate's local stack it hung for the whole test timeout
 * about once per run (RWD-001/002/006, PL-UI-006, WAIT-AREA-001, the
 * partners case). Chromium's own net log for those runs shows every request
 * finished within 2.4s and nothing open afterwards: the page was quiet, but
 * Playwright's count of requests in flight never reached zero. So this is a
 * courtesy pause, not an assertion. What each spec checks next is a
 * web-first assertion with its own timeout, and that is the real wait.
 */
export async function settleNetwork(page: Page, timeout = 15_000): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
}

/**
 * Ticks Step 2's agreements on the booking wizard: the telehealth consent
 * always, and the Terms of use and Privacy policy box when it is there (a
 * signed-out visitor creating an account on the way).
 */
export async function tickBookingAgreements(page: Page): Promise<void> {
  // A signed-in patient who agreed on an earlier booking of this service is
  // shown that instead of the box (booking.md, consent on file).
  const consent = page.getByRole("checkbox", { name: /I agree to the Consent terms/ });
  const onFile = page.getByTestId("bw-consent-on-file");
  await expect(consent.or(onFile)).toBeVisible({ timeout: 30_000 });
  if (await consent.isVisible()) await consent.check();
  const terms = page.getByRole("checkbox", { name: /I agree to the Terms of use/ });
  if (await terms.count()) await terms.check();
}
