# Discounts and the checkout quote

The four acquisition discounts, promo codes, patient invites, and the one module that resolves what a booking costs for three callers that must never disagree.

**Mostly lives in:** src/lib/discounts.ts · promoCodes.ts · inviteRewards.ts · checkoutQuote.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **Prices & areas -> Offers & codes lists who claimed a code, under the codes.**
  `PromoClaimsList` (loaded by `readPromoClaims`, shaped and filtered in
  `src/lib/promoClaims.ts`) shows every row carrying a `promo_code_id` --
  appointments, programme purchases and home-visit programme purchases --
  with the patient and their ID, the code and its campaign note, what it was
  used on, when, and how much it took off. It opens on **paid** (the
  successful claims); filters widen it to unpaid and cancelled, by code, by
  what, by date and by name or ID. The ID and **Open profile** open the same
  patient pop-up as People -> Patients. A failed read says so, never "nobody
  has claimed one". Money scope only. Guard: `acquisition-codes` PRC-008.
- **A discount is a rule an admin configured, never a number a browser
  sent.** The same reasoning that keeps a therapist picking a package rather
  than a price: an amount that can be posted is an amount that can be posted
  wrong. There are exactly four, and the two that arrived last are the two
  where something the patient sends is involved - which is why each of them
  sends a **name**, never a figure.
  1. **The first-session offer** is standing configuration
     (`first_session_offer_enabled` / `_type` / `_value`, Settings → Offers
     & Discounts, off by default). Eligibility is `has this patient ever
     committed to paying for a session`, asked of the database in
     `/api/razorpay/create-order` -
     so it cannot be claimed twice, asked for, or sent from a browser, and a
     patient is only new once. **Committed, not paid**, and the word is
     load-bearing: it was `payment_status = 'paid'` until pay later existed,
     and a session on terms is never paid - so that test read every trusted
     patient as brand new on *every* booking they ever made and handed the
     offer out again each time. A confirmed booking on terms is not an
     abandoned checkout, because its price and its discount are frozen on it
     and can never be taken back; a **cancelled** one was never delivered and
     leaves them new. `countPriorCommittedSessions`
     (`src/lib/priorSessionsServer.ts`) is the one query all three readers of
     that question share - the offer, a `first_session_only` promo code and
     `claim_invite()` - and `priorSessions.test.ts` fails when a reader grows
     its own copy back. It fails **closed**: an unreadable answer
     means list price, because charging somebody who was owed an offer is a
     complaint while discounting everybody forever is a hole in the revenue
     nobody notices for a month. Video consultations only; a programme comes
     from a recommendation and a home visit carries travel.
  2. **The goodwill adjustment** is one admin, one session, one reason -
     `/api/admin/apply-goodwill-discount`, `requireAdminScope("money")`, a
     ten-character reason enforced by the route *and* a CHECK, and a
     `payment.goodwill_discount` audit row. Only **before** payment: a
     discount on something already paid for is a refund, and refunds have
     their own route, their own Razorpay call and their own audit.
     **Every route that later collects reads it.** `create-order` always
     did, through `checkoutQuote`; `/api/admin/mark-paid-by-cash` did not,
     and wrote the full category price as the cash taken -- so a goodwill
     adjustment given and then collected at the door overstated the cash
     ledger and gross revenue by exactly the amount given away, with the
     discount facts on the row describing a reduction the recorded amount
     did not reflect. It subtracts `discount_paise` now and records the
     list price beside it, like every other collecting path.
  3. **The promo code** (`src/lib/promoCodes.ts`, `promoCodesServer.ts`,
     `promo_codes`, `promo_codes_enabled` off by default) is a campaign an
     admin sets up on Prices & areas → Offers & codes, beside the figure it produces -
     `/api/admin/save-promo-code` and `delete-promo-code`, both
     `requireAdminScope("money")` with `promo.*` audit rows. Five things
     hold it together:
     - **The code is an identifier.** The browser sends its name; the kind,
       the amount, the window and the caps are read from the row. That is
       what keeps the rule above true for a discount the patient triggers.
     - **The cap is enforced under a row lock**, by `claim_promo_code()` in
       `schema.sql`, not by a count taken a moment before an update - two
       patients at one checkout each are a race, and "100 uses" has to mean
       100 while forty of them are open. `previewPromoCode` counts the same
       way and is deliberately *not* the authority: a preview being a moment
       stale costs nothing, because nothing has been promised yet.
     - **A claim that is never paid for stops counting** after a checkout
       hold computed at read time (`PROMO_HOLD_MS`, matching `v_hold`).
       Nothing writes an "expired" status, for the reason a pending session
       suggestion does not: a status recording the passage of time needs a
       sweep, and there is no worker here to run one.
     - **The claim lives on the booking**, `appointments.promo_code_id` +
       `promo_claimed_at`, not in a redemptions table. A second place the
       same claim is written is two places that can disagree about how many
       times a code was used, which is the bug a cap exists to prevent.
     - **A refused code refuses the checkout.** `/api/razorpay/create-order`
       answers 409 rather than quietly charging list price: the patient was
       shown a figure with the code applied, and taking more money than they
       were quoted is the one outcome a payment screen must never produce.
       A code that is claimed but then loses to a larger discount is
       *released*, so it does not count against its own cap for nothing --
       and so is a claim an earlier attempt left on the booking when this
       checkout carries no code, or a refused one: the row names the code
       its price actually used.
     - **An open order is reused only at the price just resolved.**
       `mintAppointmentOrder` used to hand back a prior `created` /
       `attempted` Razorpay order before re-pricing, so a code applied after
       a failed try showed its discount on screen while the sheet charged
       the old amount, and a code whose cap had filled since was still
       honoured. It now resolves (and claims) first and reuses the order only
       when the amount matches; otherwise it mints a new one -- unless a
       payment on the old order is still `created`, `authorized` or
       `captured`, which is a 409 ("still being processed"), and a lookup
       that fails is a 503, never "nothing in flight".
     - **A code may come off a recommended programme only when an admin
       said so.** `promo_codes.valid_on_programmes` ("Valid on recommended
       programmes" on the code's form) is **off by default**, so a campaign
       written for single sessions never silently becomes 20% off a
       twelve-session bundle; with it on, the code still works on a single
       session exactly as before. A programme's claim lives on its purchase
       (`patient_package_purchases` / `home_visit_package_purchases`:
       `promo_code_id`, `promo_claimed_at`, `list_price_paise`,
       `discount_paise`) through `claim_promo_code_for_purchase()` and
       `release_promo_code_for_purchase()`. **The cap is one number across
       both**: `promo_code_claim_count()` counts bookings and both purchase
       tables (paid, on pay-later terms for a booking, or inside the
       30-minute hold; a cancelled or refunded purchase does not count), and
       both claim functions read it under the same promo row lock. The
       preview counts the same way (`countClaims` in `promoCodesServer.ts`).
       A session-only code meeting a programme is refused with *"This code
       can't be used on a programme."* - on the page, and as a 409 from
       `/api/care-plan/create-order`, never a quiet list-price charge. The
       discount comes off the programme line only (travel is never
       discounted), and one that would leave less than the gateway minimum is
       refused, because a programme has no free path (see
       `docs/rules/programmes.md`).
     `promo_codes` has no patient select policy - a patient who can list it
     reads every campaign the clinic has ever scheduled, including the ones
     not yet running. A **claimed** code is never deleted, only paused: a
     paid session or programme pointing at a campaign nobody can name cannot
     answer which rule gave the money away (`delete-promo-code` counts all
     three tables, and the foreign keys have no `on delete` clause).
  4. **The patient invite** (`src/lib/inviteRewards.ts`,
     `inviteRewardsServer.ts`, `patient_invites`, `profiles.invite_code`,
     `invite_rewards_enabled` off by default) is two halves: a **welcome**
     off the invited friend's first booking, and a **reward** off the
     inviter's next one. Six rules:
     - **"Invite" is not "referral".** A referral is a hospital sending a
       patient under a commercial agreement, with its own table, dashboard
       and revenue share. One back office cannot have two things called an
       invite, so the referral flow's own strings now say *registration
       link* - this is the "one word for one concept" rule applied before
       the second meaning got in rather than after.
     - **The reward is earned by a paid session, never a signup.**
       `grant_invite_reward()` fires from both capture paths (idempotent, so
       the browser callback and the webhook racing produce one reward). A
       reward that pays out on signups is a reward for creating accounts,
       and somebody will. `settleInvitesOnCapture` checks the RPCs' returned
       `error` (it used to catch only a throw, so a failed settlement read
       as done) and reports whether it finished; the webhook runs it on
       every appointment capture, applied or not, and answers a failure as
       retryable so Razorpay's next delivery is the repair.
     - **A patient is new exactly once**, the same test the first-session
       offer uses - and that phrase was a comment in `claim_invite()` while
       the two had silently parted: an invite is claimable only before that
       patient's first **committed** session (paid, or standing on pay-later
       terms - see the first-session rule above), at most once ever (a unique
       index on `invitee_id`, not a route check), and never their own code
       (`claim_invite()` and a CHECK).
     - **Amounts are snapshotted at claim.** Lowering the reward next month
       must not lower what was already promised - the same reason a
       purchased entitlement reads its package snapshot rather than the live
       catalog. An unspent half is honoured even after the feature is
       switched off; the switch stops new claims, it does not withdraw a
       promise.
     - **A half is spent once**, attached to a booking by
       `claim_invite_half()` and made final by `settle_invite_half()` on
       capture. The same checkout hold the promo claim uses stops one reward
       being quoted on two open checkouts, which would otherwise spend it
       twice.
     - **A ceiling per inviter** (`invite_max_rewards_per_patient`, 10).
       Someone who genuinely sends ten patients is worth ten rewards;
       someone sending a hundred is running a scheme, and the refusal is
       worded so it does not tell the invitee about somebody else's account.
     - **A new patient claims on the pay step, not only on Home.** The
       dashboard's "Got a code from a friend?" was the only entry, and a
       patient booking through the wizard reaches Home only after paying -
       by which time `claim_invite()` refuses them as no longer new. Step 3
       now offers the same claim (`InviteCodeField`, the same
       `/api/patient/invite/claim`) when the quote says so
       (`inviteCodeOpen`: invites on, a welcome above zero, a signed-in
       patient who is still new); a claim re-quotes, and the welcome lands
       on the bill if it is the largest discount. The inviter's card has
       **Share invite link** (`/book?invite=CODE`, the phone's share sheet
       where there is one): the link only fills the field in, it never
       claims without the friend's tap.
  They never stack (`resolveDiscount`), and where more than one applies the
  patient pays the lowest - the clinic agreed to every one of those prices,
  so charging a higher one because an admin tried to help would be perverse.
  A tie goes to the more deliberate decision: goodwill, then the code the
  patient typed, then a campaign that runs itself.
  **A new patient's promo code** is the one admin-chosen exception (owner's
  decision, Dec 2026; Prices & areas -> Offers & codes, beside the promo master switch):
  - `promo_codes_first_timers_enabled` (on by default, which is how it
    behaved before): off hides the code field from a patient who has never
    committed to a session, and the quote and the promo preview both
    refuse a code typed anyway with *"Promo codes are for returning
    patients..."* - a hidden field is not a rule. The quote carries the
    answer as `promoCodesEnabled`, so the wizard hides the field per
    patient, not per page.
  - `first_session_promo_stacking`: `largest` (default; the rule above)
    or `combine` - the First session offer's discount plus the code's, each
    worked on the list price, capped at the price, a sub-gateway remainder
    given away (`combineFirstSessionAndPromo`). Only these two ever
    combine; goodwill and invite halves still compete. A combined discount
    is recorded as `promo_code` (the owner chose one line in the books over
    a split), labelled *"First session offer + promo code"* on the bill,
    and is clinic-funded like both its parts, so the therapist's share does
    not move (`shareBase.ts`).
  - Any change that leaves both running for new patients - the offer
    turned on, codes opened to new patients, codes switched on, the
    stacking rule changed - asks first, with the rule in force and a worked
    figure on a real category price (`firstTimerPromoWarning.ts`).
  Three rules are load-bearing:
  - **Travel is never discounted.** It is a pass-through reimbursement paid
    to the therapist in full, so discounting it makes them fund their own
    transport to subsidise the clinic's marketing. Discounts apply to the
    service line; every caller adds travel back afterwards.
    **It is refunded, though, and `amount_paid_paise` is the wrong figure to
    refund.** Travel is deliberately kept out of that column (it is not
    revenue -- see `bookHomeVisitSession`), while
    `/api/razorpay/create-order` charges the service line *plus* travel. So
    a directly-paid home visit -- which is only ever a hospital home-visit
    referral, since every other one is paid on its purchase -- was refunded
    the service line alone and the patient went on paying for a journey
    nobody made. `cancelAppointmentAndRefund` and
    `/api/admin/refund-session-partial` both add the travel back now, the
    second as the ceiling on what an admin may hand over, so the automatic
    and the typed refund agree about what the gateway is still holding.
  - **All four facts are recorded** - `list_price_paise`, `discount_paise`,
    `discount_source`, `discount_reason` - because a discount implemented by
    simply charging less leaves the books unable to tell "we sold this
    cheap" from "we discounted it", and that difference is the one number
    that decides whether an offer continues. `amount_paid_paise` keeps its
    existing meaning: what was collected.
  - **`sumDiscountsGiven` is reported, never deducted.** A discount means
    less was collected, so it is already inside gross revenue as a smaller
    number; subtracting it from operating profit would count it twice and
    understate profit by exactly the amount given away. It sits on Money →
    Costs as a stated figure answering the question no revenue line can -
    what buying those patients cost.
  Every **configured** amount - the offer, a promo code, either invite half
  - is floored at **zero**, and a total of zero is a free booking rather than
  a gateway order. That floor used to be `MINIMUM_CHARGE_PAISE`, which meant
  a clinic advertising a free first session charged ₹1: the quote-versus-
  charge bug again, in the place it matters most. The constant now means only
  "the least a Razorpay order may be" and `isGatewayPayable` is the test
  callers use to choose between paying and
  `/api/appointments/confirm-free`. A goodwill
  amount at or above the session price is **refused** instead - that one is a number a person typed with the price
  on screen beside it, so more than the price is a typo, and quietly
  charging ₹1 because of it is far worse than saying no.

- **One resolution, three callers, and a total of zero is free.**
  `src/lib/checkoutQuote.ts` is the only place a booking's price and
  discounts are worked out, because three things need that answer and must
  not be able to disagree: `/api/appointments/quote` (what the payment screen
  prints), `/api/razorpay/create-order` (what the patient is charged), and
  `/api/appointments/confirm-free` (what happens when there is nothing to
  charge). Before it, `BookingWizard` printed the category price on its own
  Pay button while create-order silently resolved a first-session offer
  behind it, so a patient owed ₹499 read "Pay ₹1,200 Now" and watched a
  different figure open in the Razorpay sheet.
  **A quote may be unidentified, and that is the case that matters.** At step
  3 a self-signup patient has no account yet - the account, the booking and
  the payment are all created by one tap further down the same screen - and
  that visitor is exactly who a first-session offer is for. So
  `/api/appointments/quote` and `/api/patient/promo-code/preview` both accept
  a **category-only** request with no session, answering for a new patient:
  the offer applies, and the three things needing an identity (a goodwill
  adjustment, an invite half, a promo code's per-patient cap) are simply not
  part of it. Naming an actual booking still requires being its patient. It
  is never authoritative - the wizard re-quotes against the real appointment
  the moment the account exists, and `create-order` resolves everything again
  under a row lock - so the worst an anonymous quote can do is promise
  something checkout then reports rather than silently charging. Refusing
  these callers, which is where this landed first, means showing list price
  and charging the offer: the same bug, on the one path the offer exists for.
  It has two modes and the difference is only whether anything is claimed:
  `claim: false` is a read (being a moment stale costs nothing, nothing has
  been promised), `claim: true` claims the promo code under
  `claim_promo_code()`'s row lock, attaches an invite half, and releases
  whichever candidate lost.
  **A free booking never touches a gateway.** Five rules hold
  `/api/appointments/confirm-free`:
  1. **The browser never says it is free.** The route re-resolves everything
     through the same module and answers 409 when `isGatewayPayable` is still
     true. A route that trusted a `free: true` flag would be a way to book
     anything for nothing.
  2. **No `payments` row.** That table is the record of money that moved,
     keyed on Razorpay's own order and payment ids; a collection of zero has
     neither, and inventing them would put a fiction in the one place the
     books are reconciled from.
  3. **`amount_paid_paise = 0` with all four discount facts**, written inside
     the same claim, so the giveaway is still nameable and a fact can never
     be recorded against a booking whose claim was lost.
  4. **Idempotent by that claim.** A double tap finds the row paid and
     answers success rather than confirming twice.
  5. **Everything else still happens** - auto-assignment, the Meet event, the
     invite halves settling, the patient's approval. A free session is a
     session, and `confirmPaidAppointment()` is that sequence shared with
     `/api/razorpay/verify` so the two cannot drift.
  `create-order` answers a zero total with `409 {free: true}` rather than
  minting an order Razorpay would refuse, and `payForAppointment`'s `onFree`
  callback turns that into the confirmation - so a quote that goes stale
  between render and tap still lands correctly instead of erroring.
- **Goodwill reaches what a pay-later patient owes.** On pay-later terms the
  amount owed is `amount_due_paise`, so `/api/admin/apply-goodwill-discount`
  lowers it too (to the payable, rounded down to the rupee); a delivered pay-later session is refused ("Write it off
  if the patient shouldn't pay for it") because its amount is fixed in an
  append-only settlement row. It used to change the discount columns only, and
  the patient still owed the full price. The route also starts from the
  booking's own `list_price_paise` (a session priced for another country
  carries its converted price) and only falls back to the category's rupee
  price. **On terms, goodwill must lower the due or it is refused**
  (`decideGoodwillOnPayLater`, `src/lib/payLaterDue.ts`): the price is frozen
  with whatever discount won at booking, and discounts never stack, so a
  goodwill amount no larger than the discount already there changes nothing
  and is a 409 naming the current figure. It used to write the goodwill facts
  anyway while keeping the due at the lower of the two -- a ₹200 promo then
  ₹50 goodwill recorded "₹50 goodwill" on a session owing the promo price, so
  list minus discount disagreed with what was owed. When goodwill wins, the
  promo claim or invite half it beat is **released** (a pay-later booking
  holds its discount for good, so nothing else would hand it back), and the
  write is guarded on the due it compared against. A prepaid booking needs
  none of this: create-order re-resolves and releases the loser itself.
  Guard: `e2e/admin-booking-flow.spec.ts` ABF-005, `payLaterDue.test.ts`.

- **The goodwill route checks what it reads.** `appointmentId` and `reason`
  are text and the id a uuid, or the answer is 400 (a number reached
  `.trim()` and answered 500; a malformed id read as "that session no longer
  exists"). `amountPaise` is a number or its text through `numberFromRequest`
  (`requestFields.ts`): `Number(true)` is 1, so `true` took one paisa off the
  booking. A read that failed is a 503 "couldn't load", not a 404. The reason
  is 10 to 500 characters (`GOODWILL_REASON_MAX_LENGTH`, shared with the
  form's `maxLength`); it had no upper bound and a 20,000-character reason
  was stored in the audit row. `e2e/bell-goodwill-edge-cases.spec.ts` NB-001
  to NB-003.
- **A second goodwill on a prepaid booking must take off MORE than the first**
  (`decideGoodwillOnPrepaid`, `src/lib/discounts.ts`), the same rule pay-later
  terms already had. It used to replace the first, even with a smaller one,
  so two admins acting together could leave the lower figure standing. A
  figure no larger than the discount already there changes nothing and is a
  409 `goodwill_not_higher` naming the current figure. The write is a
  compare-and-set on `discount_paise` (what this request read), so a racing
  goodwill that landed first fails the claim and the route re-reads rather
  than overwriting it. `e2e/bell-goodwill-edge-cases.spec.ts` NB-007.
