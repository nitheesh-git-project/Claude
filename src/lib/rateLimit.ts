/**
 * What a rate limit *is*, with no database and no request object in it.
 *
 * Split from `rateLimitServer.ts` for the reason `promoCodes.ts` is split
 * from `promoCodesServer.ts`: the judgements -- which caller a request
 * counts against, how long they are held off, what they are told -- are
 * worth unit-testing, and none of them needs a round trip to find out.
 */

/** A named limit. One per kind of thing being protected, never per route. */
export type RateLimit = {
  /** Goes into the bucket key, so renaming one resets its counters. */
  readonly scope: string;
  /** Hits allowed per window. */
  readonly limit: number;
  /** Window length in seconds. */
  readonly windowSeconds: number;
  /**
   * What happens when the limiter's OWN query fails.
   *
   * `"open"` allows the request, which is right wherever refusing costs the
   * clinic something real: a limiter whose database call hiccupped and then
   * refused a checkout has turned a blip into a lost booking, which is worse
   * than the burst it would have stopped.
   *
   * `"closed"` refuses it, which is right where the limit is the ONLY thing
   * standing between a caller and an unbounded lookup. For those, failing
   * open does not degrade gracefully -- it removes the protection entirely
   * for as long as the outage lasts, and nobody finds out, because a limiter
   * that allows everything looks exactly like a limiter with nothing to do.
   *
   * Stated per limit rather than as one global posture, so the direction is
   * a reviewable decision on each one instead of a property of the file.
   * Defaults to `"open"` when omitted, which is what every limit did before
   * this existed.
   */
  readonly onCheckFailure?: "open" | "closed";
  /**
   * What the refused caller is told.
   *
   * Two rules, both enforced by `rateLimit.test.ts`. It carries **no
   * numbers**: the cap and the window are configuration, and a sentence
   * quoting them goes stale the moment either moves -- the concrete wait is
   * composed by the caller from `retryAfterSeconds` instead, which is
   * measured rather than configured. So a message says **what happened** and
   * stops: one that also said "please wait and try again" produced "Please
   * wait a few minutes and try again. You can try again in about 9 minutes",
   * the two halves talking over each other. And it does not **blame** the person
   * reading it: a limit is reached by a shared office address, a flaky
   * connection retrying, or somebody correcting a form, far more often than
   * by anybody doing anything wrong. "Too many attempts" reads as an
   * accusation to all three.
   */
  readonly message: string;
};

/**
 * The limits, in one place.
 *
 * They are deliberately coarse. A per-route number is a number nobody
 * revisits, and the interesting question is not "how many calls may this
 * route take" but "what does this protect and who is accountable for the
 * call" -- an unauthenticated lookup has nothing but an IP behind it, while
 * a checkout has a real account.
 *
 * Every one of these is generous next to what a person does by hand and
 * mean next to what a script does, which is the only band worth aiming for.
 */
export const RATE_LIMITS = {
  /**
   * A patient's name and medical issue, keyed on a token, with no account
   * needed -- the most sensitive unauthenticated read in the app. Tight,
   * because the honest use is one person opening one link they were sent.
   */
  referralPreview: {
    scope: "referral-preview",
    limit: 10,
    windowSeconds: 600,
    message: "We couldn't check your link just now.",
  },

  /**
   * Pincode serviceability, typed into the home-visit wizard and read again
   * by the care-plan offer card.
   *
   * Its own bucket rather than sharing one with the referral-code lookup:
   * they belong to different flows, and one scope for both means a partner
   * hospital checking codes can spend the allowance a patient needs to find
   * out whether we come to their street. Two cheap counters beat one shared
   * one whose exhaustion is somebody else's fault.
   */
  areaLookup: {
    scope: "area-lookup",
    // Fails CLOSED, for the same reason: it answers "do you visit this
    // pincode", which is an enumerable space, and the honest answer when the
    // limiter cannot be asked is "we could not check" -- which the callers
    // already resolve as a third state rather than as "no".
    onCheckFailure: "closed",
    limit: 40,
    windowSeconds: 300,
    message: "We couldn't check that pincode just now.",
  },

  /**
   * The booking picker asking which hours a therapist can take
   * (/api/appointments/open-hours). Read-only and cheap to answer, but it
   * walks the whole roster, so it is bounded. Its own scope: a picker paging
   * through months must not spend the allowance a patient needs to pay.
   * Fails open -- the picker then offers every hour, as it did before, and
   * the booking route re-checks.
   */
  openHours: {
    scope: "open-hours",
    onCheckFailure: "open",
    limit: 60,
    windowSeconds: 300,
    message: "We couldn't check the open times just now.",
  },

  /**
   * A hospital referral code, typed on the signup form. Enumerable, so it is
   * limited -- but a whole hospital sits behind one office address, and every
   * one of those staff shares this bucket, which is why the cap is well above
   * what one person types.
   */
  referralCodeLookup: {
    scope: "referral-code-lookup",
    // Fails CLOSED. This answers "does this hospital referral code exist",
    // so the cap is the whole of the defence against walking the code space
    // -- and a partner checking their own code a handful of times a day
    // loses nothing by being asked to retry during an outage.
    onCheckFailure: "closed",
    limit: 40,
    windowSeconds: 300,
    message: "We couldn't check that code just now.",
  },

  /**
   * A public INSERT with no account behind it -- the waitlist and the
   * hospital partnership form. The ceiling exists as much to bound the table
   * as to stop abuse: nothing in this deployment sweeps it.
   *
   * Ten rather than five because these are the two forms where being refused
   * costs the clinic the enquiry, and because a caller only reaches this
   * counter once their submission is *valid* -- see the ordering note in
   * `rateLimitServer.ts`. Five was a number that a person correcting a phone
   * number could reach.
   */
  publicWrite: {
    scope: "public-write",
    limit: 10,
    windowSeconds: 3600,
    message: "We already have your details from a moment ago.",
  },

  /**
   * The developer's "Say hello" form behind the footer credit.
   *
   * Its own scope on the one-scope-per-flow rule, for the same reason
   * `referralSubmit` is: folding it into `publicWrite` would let somebody
   * saying hello spend the allowance a stranger needs to ask the clinic about
   * a partnership. Tighter than that one, because nothing here is time
   * sensitive and a person writes to a developer once, not repeatedly.
   */
  /** Changing a password from the profile: the current password is checked
   *  against the sign-in, so this is what stops a borrowed session guessing
   *  it. Per account; closed, because failing open removes the only bound. */
  passwordChange: {
    scope: "password-change",
    limit: 8,
    windowSeconds: 900,
    onCheckFailure: "closed",
    message: "That is several password checks in a row, so this is paused for a moment.",
  },

  /** Redeeming a trusted-patient code: per account, closed on failure --
   *  the cap is the only bound on guessing a six-character code. */
  trustedCodeRedeem: {
    scope: "trusted-code",
    limit: 6,
    windowSeconds: 3600,
    onCheckFailure: "closed",
    message: "That is several codes tried in a row, so this is paused for a while.",
  },

  /** Typing an identity at the stats page door (/api/stats-door). This is
   *  the coarse ceiling only: the door's own pause, counted from wrong tries
   *  and set on the admin screen, is what a person normally meets. Per
   *  address; closed, because the cap bounds guessing the identity. */
  statsDoor: {
    scope: "stats-door",
    limit: 30,
    windowSeconds: 900,
    onCheckFailure: "closed",
    message: "That is a lot of tries at this door in a row, so it is paused for a while.",
  },

  /** "Create report" as a PDF on the stats page (/api/stats-report): every
   *  call re-reads every source the page shows, so it is bounded per
   *  address. Open on a failed check, like the page itself, which has none. */
  statsReport: {
    scope: "stats-report",
    limit: 20,
    windowSeconds: 900,
    message: "Several reports were made just now, so this one is paused for a moment.",
  },

  /** Live View's own re-read, every ten seconds while it is open (90 in a
   *  quarter of an hour): room for a few screens behind one address. Open on
   *  a failed check, like the page itself. */
  statsLive: {
    scope: "stats-live",
    limit: 600,
    windowSeconds: 900,
    message: "Live View was asked for too often just now. It will carry on in a moment.",
  },

  devReachout: {
    scope: "dev-reachout",
    limit: 5,
    windowSeconds: 3600,
    message: "I already have your message from a moment ago.",
  },

  /**
   * A cookie consent choice (/api/consent). Its own scope so a visitor
   * changing their mind a few times never spends anybody else's allowance.
   * Generous, because a refusal here costs nothing visible -- the choice is
   * already kept in the browser -- but bounded, because the table is public
   * to write to and nothing sweeps it.
   */
  cookieConsent: {
    scope: "cookie-consent",
    limit: 30,
    windowSeconds: 3600,
    message: "Your choice is saved.",
  },

  /**
   * The public pages' visit record (/api/visit): one small report every page
   * or so, and a shared office or mobile address holds many people. Refusing
   * costs one line on the stats page, so the limit only bounds a flood.
   */
  siteVisit: {
    scope: "site-visit",
    limit: 900,
    windowSeconds: 3600,
    message: "This visit is already counted.",
  },

  /** Downloading "Your data" (a PDF built from every table the person has
   *  rows in): heavy enough to bound, and nobody needs it twice a minute. */
  dataExport: {
    scope: "data-export",
    limit: 5,
    windowSeconds: 3600,
    message: "Your data was downloaded a moment ago. Please try again a little later.",
  },

  /** "Delete my account" and taking that request back. */
  deletionRequest: {
    scope: "deletion-request",
    limit: 5,
    windowSeconds: 3600,
    message: "We already have your request from a moment ago.",
  },

  /** The grievance form on /grievances. Its own scope, so a complaint never
   *  spends the allowance somebody needs to ask about a partnership. */
  grievance: {
    scope: "grievance",
    limit: 5,
    windowSeconds: 3600,
    message: "We already have your complaint from a moment ago.",
  },

  /**
   * Asking for a sign-in code by text (/api/auth/phone/send). Every code is
   * an SMS the clinic pays for, and the answer never says whether a number
   * has an account, so a script's only reward is the clinic's bill. Per
   * caller, and fails CLOSED: "we couldn't check" sends nothing.
   */
  phoneCodeSend: {
    scope: "phone-code-send",
    onCheckFailure: "closed",
    limit: 10,
    windowSeconds: 3600,
    message: "We can't send another code just now. Please try again later, or sign in with your email and password.",
  },

  /** The same, per number: five codes an hour to one phone, whoever asks. */
  phoneCodeSendNumber: {
    scope: "phone-code-send-number",
    onCheckFailure: "closed",
    limit: 5,
    windowSeconds: 3600,
    message: "We can't send another code just now. Please try again later, or sign in with your email and password.",
  },

  /** Typing a sign-in code (/api/auth/phone/verify): six digits are a small
   *  space, so guesses are capped per caller as well as by Supabase. */
  phoneCodeVerify: {
    scope: "phone-code-verify",
    onCheckFailure: "closed",
    limit: 20,
    windowSeconds: 900,
    message: "We can't check that code just now. Please wait a few minutes and ask for a new one.",
  },

  /** The same, per phone number, whoever asks: the per-caller cap alone is
   *  only a cap per IP, and changing IP gets around it. Ten checks per number
   *  in 15 minutes leaves room for typos and is a tiny share of a million
   *  codes; at most five codes an hour reach that number to guess at. */
  phoneCodeVerifyNumber: {
    scope: "phone-code-verify-number",
    onCheckFailure: "closed",
    limit: 10,
    windowSeconds: 900,
    message: "We can't check another code for this number just now. Please wait a few minutes and ask for a new one.",
  },

  /** Creating an account from a referral link. */
  registration: {
    scope: "registration",
    limit: 5,
    windowSeconds: 3600,
    message: "We couldn't finish setting up your account just now.",
  },

  /**
   * Quoting and ordering. Keyed on the account where there is one, so this
   * is the one limit an attacker cannot get round by changing address --
   * and it is loose, because a patient comparing a promo code against the
   * list price legitimately re-quotes several times on one screen.
   */
  checkout: {
    scope: "checkout",
    limit: 40,
    windowSeconds: 600,
    message: "We couldn't start that payment just now.",
  },

  /**
   * The booking wizards reporting how long a Pay tap took to open the
   * Razorpay sheet (see checkoutTiming). Its own scope on the
   * one-scope-per-flow rule: a measurement must never spend the allowance a
   * patient needs to actually pay. Loose, because one is sent per tap and a
   * patient retrying a declined card taps several times; the ceiling exists
   * to bound the table, not to judge anybody.
   */
  checkoutTiming: {
    scope: "checkout-timing",
    limit: 60,
    windowSeconds: 600,
    message: "That measurement was not recorded just now.",
  },

  /**
   * A patient telling the clinic they have paid what they owe.
   *
   * Its own scope rather than `checkout`, on the one-scope-per-flow rule: a
   * patient comparing a promo code re-quotes several times on one screen, and
   * spending that allowance would leave somebody who has genuinely sent money
   * unable to say so. Tight, because there is nothing to re-try -- one
   * declaration is refused outright while it is waiting to be checked, so a
   * second attempt is a correction rather than a retry.
   */
  settlementDeclaration: {
    scope: "settlement-declaration",
    limit: 6,
    windowSeconds: 3600,
    message: "We couldn't record that just now.",
  },

  /**
   * A partner hospital filing a patient referral.
   *
   * Its own scope on the one-scope-per-flow rule -- folding it into
   * `publicWrite` would let a hospital's morning batch of referrals spend
   * the allowance a stranger needs to ask about a partnership, and the two
   * are refused for completely different reasons.
   *
   * Generous, because a hospital legitimately files several in a sitting
   * after a ward round, and keyed on the hospital's own account rather than
   * an address, so a shared hospital network cannot have one clinic lock
   * out another.
   */
  referralSubmit: {
    scope: "referral-submit",
    limit: 40,
    windowSeconds: 3600,
    message: "We've taken a lot of referrals from this account just now.",
  },

  /**
   * A patient (or the family member holding their phone) writing in their
   * diary -- a fall, a freezing episode, a near-miss.
   *
   * Its own scope on the one-scope-per-flow rule. Keyed on the account, and
   * loose: a family catching up on a week of episodes writes several in a
   * sitting, and refusing one is a fall missing from the chart. The ceiling
   * bounds the table, it does not judge anybody. Fails open (the default):
   * a limiter that cannot be asked must not cost a patient their entry.
   */
  patientDiary: {
    scope: "patient-diary",
    limit: 60,
    windowSeconds: 3600,
    message: "We've saved a lot of diary entries from this account just now.",
  },

  /**
   * The patient's "I'm ready" on the get-ready list before a video session
   * (/api/patient/session-ready). One tap per session in normal use; keyed on
   * the patient's account, its own scope on the one-scope-per-flow rule.
   */
  sessionReady: {
    scope: "session-ready",
    limit: 20,
    windowSeconds: 3600,
    message: "We've saved that a few times just now. Please wait a moment.",
  },

  /**
   * The everyday questions a patient answers before a video session
   * (/api/patient/session-ready/answers). The whole list is sent after each
   * answer, collapsed when they tap quickly: twenty questions, gone over
   * twice with corrections, stays well inside it.
   */
  sessionPrepAnswers: {
    scope: "session-prep-answers",
    limit: 120,
    windowSeconds: 3600,
    message: "We've saved a lot of answers just now. Please wait a few minutes.",
  },

  /**
   * The guided check's live display: the therapist's cockpit
   * telling the patient's companion screen which step, phase and clock to
   * show (/api/therapist/assessment-runs/display).
   *
   * Called on every step and phase change -- get ready, go, done, rest --
   * but never once a second (the screen runs the clock itself from a start
   * time), so a whole assessment is a few dozen calls. Its own
   * scope on the one-scope-per-flow rule, so a busy session can never spend
   * the allowance the run's saves need. Keyed on the therapist's account;
   * generous, and fails open: refusing it costs the patient their screen in
   * the middle of a test, which is worse than the burst.
   */
  assessmentDisplay: {
    scope: "assessment-display",
    limit: 300,
    windowSeconds: 600,
    message: "The patient's screen has been updated a lot just now.",
  },

  /**
   * The guided check's other writes: start, the step events
   * (set-up, safety, saved, skipped, stopped, opened) and end. Keyed on the
   * therapist's account. A run is tens of events, so the ceiling bounds the
   * tables, not a person. Fails open (the default).
   */
  assessmentRun: {
    scope: "assessment-run",
    limit: 400,
    windowSeconds: 3600,
    message: "We've recorded a lot of assessment steps from this account just now.",
  },

  /**
   * The patient's companion screen asking for its row when live updates are
   * not reaching it (/api/patient/assessment-display): once every three
   * seconds for as long as the fallback is in use, so a 40-minute session is
   * about 800 reads. Keyed on the patient's account, in its own scope so it
   * can never spend an allowance something else needs, and it fails open:
   * refusing it blanks a screen in front of a person mid-test.
   */
  assessmentDisplayRead: {
    scope: "assessment-display-read",
    limit: 1500,
    windowSeconds: 3600,
    message: "This screen has asked for updates a lot just now.",
  },

  /**
   * The cockpit asking whether the patient's screen is open
   * (/api/therapist/assessment-runs/companion-seen, E12): every fifteen
   * seconds while a run is open, so a long session is a few hundred reads.
   * Its own scope so it never spends the display or the run's allowance;
   * keyed on the therapist, failing open (a refusal only hides the line).
   */
  assessmentCompanionSeen: {
    scope: "assessment-companion-seen",
    limit: 600,
    windowSeconds: 3600,
    message: "We've checked the patient's screen a lot just now.",
  },

  /**
   * Camera measuring during a guided check (assessment_camera_measure): the
   * cockpit asking for the patient's camera reading, and the patient's
   * screen asking whether a measurement is wanted, each about every two
   * seconds while a camera step is open. Keyed on the account, its own
   * scope, failing open like the display read beside it.
   */
  assessmentCameraRead: {
    scope: "assessment-camera-read",
    limit: 2400,
    windowSeconds: 3600,
    message: "We couldn't check the camera request just now.",
  },

  /**
   * Asking for a camera measurement, and the patient's screen sending its
   * held number back: a few a minute at most while measuring.
   */
  assessmentCameraWrite: {
    scope: "assessment-camera-write",
    limit: 600,
    windowSeconds: 3600,
    message: "We couldn't send that camera reading just now.",
  },

  /**
   * Publishing a home exercise plan (/api/therapist/exercise-plans/publish,
   * phase 7d). A session publishes one or two versions; a correction is a
   * new version, so the ceiling only bounds a runaway client filling the
   * patient's history. Its own scope on the one-scope-per-flow rule, keyed on
   * the therapist's account, failing open (the default). Teaching marks and
   * the demo display share the run's own limits (assessmentRun,
   * assessmentDisplay).
   */
  exercisePlan: {
    scope: "exercise-plan",
    limit: 60,
    windowSeconds: 3600,
    message: "We've saved a lot of exercise plans from this account just now.",
  },

  /**
   * The notebook saving itself (/api/notebook). It saves a moment after the
   * person stops typing, so an hour of steady writing is a few hundred
   * writes from one honest account -- the limit sits well above that and
   * exists only so a script holding a session cannot rewrite pages without
   * end. Fails open like every other limit: a limiter that cannot be asked
   * must not cost somebody what they just wrote.
   */
  notebook: {
    scope: "notebook",
    limit: 900,
    windowSeconds: 3600,
    message: "Your notebook has saved a great many times just now.",
  },

  /**
   * Closing an announcement, or recording that its pop-up was seen
   * (/api/announcements/receipt). A handful per announcement per person.
   */
  announcementReceipt: {
    scope: "announcement-receipt",
    limit: 120,
    windowSeconds: 3600,
    message: "That is a lot of banners closed just now.",
  },
} as const satisfies Record<string, RateLimit>;

export type RateLimitName = keyof typeof RATE_LIMITS;

/**
 * Which caller this request counts against.
 *
 * An account id where there is one, because it cannot be changed by the
 * person being limited. An IP otherwise -- which is evadable, and that is a
 * property of IP limiting rather than a bug here: the point is to stop
 * casual enumeration and accidental floods, and somebody who rotates
 * addresses buys themselves one fresh bucket per address rather than an
 * unlimited one.
 *
 * `x-real-ip` is preferred over `x-forwarded-for`, because it is
 * single-valued and set by the platform rather than assembled from what the
 * caller sent.
 *
 * **The forwarded list is read from the RIGHT, not the left.** This used to
 * take the leftmost entry, and its own comment said why that was unsafe --
 * the header is a list a client can pad from the left -- and then did it
 * anyway as the fallback. A proxy *appends* the address it saw, so the
 * leftmost entry is whatever the original caller claimed and the rightmost
 * is the only one a trusted hop actually observed. On a host that does not
 * set `x-real-ip` -- which is precisely the case System Health's "Public
 * doors" check exists to detect -- every request was therefore keyed on a
 * value the caller chose, so each one got a fresh allowance and every public
 * cap was off while appearing to work.
 *
 * How many entries from the right to trust is the one thing only the
 * operator knows, because it depends on how many proxies sit in front of
 * this app. `RATE_LIMIT_TRUSTED_PROXY_HOPS` is that number and defaults to
 * 0, meaning "the last hop is the one I trust". Getting it wrong in the safe
 * direction puts several visitors in one bucket, which the Public doors
 * check reports; getting it wrong in the unsafe direction is what this
 * change removes, and no setting can reintroduce it -- the value is clamped
 * so it can never walk past the start of the list into caller-supplied
 * territory.
 *
 * Returns null when neither header is present, which is the local-dev case
 * and is handled by the caller rather than invented here -- a made-up
 * constant would put every visitor in one bucket and lock the app out of
 * itself the moment it ran somewhere without those headers.
 */
export function clientIdentifier(
  headers: { get(name: string): string | null },
  options: { trustedProxyHops?: number; trustRealIp?: boolean; trustCfConnectingIp?: boolean } = {}
): string | null {
  // On Cloudflare Workers the platform overwrites CF-Connecting-IP on every
  // request with the address it saw, so it is single-valued and cannot be
  // padded -- the same property x-real-ip has on Vercel. Like x-real-ip it
  // counts only when the caller says this deployment runs behind Cloudflare
  // (RATE_LIMIT_TRUST_CF_CONNECTING_IP=true): anywhere else a caller could
  // send their own and get a fresh bucket on every request.
  if (options.trustCfConnectingIp) {
    const cf = headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }

  // x-real-ip is only an address when a trusted hop wrote it (Vercel
  // overwrites it). Anywhere else the caller can send their own value on
  // every request and get a fresh bucket each time, so it counts only when
  // the caller of this function says the platform sets it.
  if (options.trustRealIp) {
    const real = headers.get("x-real-ip")?.trim();
    if (real) return real;
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);

    if (entries.length > 0) {
      // Counted from the right. Clamped to the list, so a misconfigured hop
      // count degrades to the leftmost entry at worst *and only when the
      // whole list is that short* -- it can never index outside it.
      const hops = Math.max(0, Math.floor(options.trustedProxyHops ?? 0));
      const index = Math.max(0, entries.length - 1 - hops);
      return entries[index] ?? null;
    }
  }

  return null;
}

/**
 * The key a counter is kept under.
 *
 * The scope is part of it so one caller hitting two different limits keeps
 * two counters -- otherwise a patient re-quoting a price would spend the
 * allowance that exists to protect the referral lookup.
 */
export function rateLimitBucket(scope: string, identifier: string): string {
  return `${scope}:${identifier}`;
}

/**
 * How long to tell a refused caller to wait.
 *
 * Never zero and never fractional: `Retry-After: 0` invites an immediate
 * retry that is certain to be refused again, which turns one refusal into a
 * loop. The database returns the same figure; this is the guard for a
 * malformed or missing answer rather than a second implementation.
 */
export function retryAfterSeconds(value: unknown, windowSeconds: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return windowSeconds;
  return Math.ceil(n);
}


/**
 * The wait, in words a person can act on.
 *
 * `retryAfterSeconds` was being returned by every refusal and read by
 * nothing, so "please wait a few minutes" was the whole of what anybody was
 * told -- vaguer than the answer we already had. The message stays
 * number-free because it describes a policy; this describes a measurement,
 * which is exactly the half that can be specific.
 *
 * Rounds **up** to the next whole unit, so the advice is never earlier than
 * the door actually opens: telling somebody "1 minute" when 90 seconds
 * remain earns a second refusal and teaches them the number is a guess.
 */
export function describeRetryAfter(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "in a moment";
  if (seconds < 60) return "in under a minute";
  const minutes = Math.ceil(seconds / 60);
  if (minutes === 1) return "in about a minute";
  if (minutes < 60) return `in about ${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "in about an hour" : `in about ${hours} hours`;
}

/**
 * The whole sentence a refused caller reads: what happened, then when to
 * come back. Built here so five forms cannot word it five ways.
 */
export function rateLimitNotice(message: string, retryAfterSeconds?: number): string {
  const wait = typeof retryAfterSeconds === "number" ? describeRetryAfter(retryAfterSeconds) : null;
  if (!wait) return message;
  // The message already ends in a full stop, so this reads as a second
  // sentence rather than a clause bolted on.
  return `${message} You can try again ${wait}.`;
}
