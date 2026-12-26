# The four dashboards, and moving between screens

Real routes rather than anchors, the shared Overview, the derived feed, realtime, and every way back in.

**Mostly lives in:** src/lib/dashboardFeed.ts · patientDashboardData.ts · liveUpdates.tsx · refreshCoverage.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **Patient, therapist and hospital dashboard sections are real routes**, not
  anchors on one long scroll. Each nav item has an `href`
  (`/patient/dashboard/sessions`, `/therapist/dashboard/earnings`, ...) and
  its own `page.tsx`, and no entry lists a page's own sections under itself:
  Edit Profile is a list of rows already. The reason is UX: spy-highlighting
  made the sidebar appear to change its mind while you read. Each dashboard
  has one server-only loader (`src/lib/patientDashboardData.ts`,
  `therapistDashboardData.ts`, `hospitalDashboardData.ts`) that every one of
  its routes calls, so seven routes cannot grow seven slightly different
  copies of the same queries, and a `*DashboardShell` component holding the
  sidebar/header/realtime props. Each loader takes the screen asking
  (`loadPatientDashboard("receipts")`) and skips what that screen cannot
  render - a tab is a server round trip now, so it must not pay for the
  whole dashboard's data to show one list. What the sidebar needs to decide
  which entries exist stays in the always-loaded core, or the nav would
  change shape as you move between screens. Anything rendered by more than one route
  (the session cards) is a real component, not a closure.
  A detail page under a section (a patient's chart at
  `/therapist/dashboard/health-profile/[id]`) keeps that section lit in the
  sidebar (`DashboardShell` matches `href` + `/`, never the base path), so
  the sidebar is the way back and the page carries no "Back to ..." link
  (`e2e/therapist-patient-chart.spec.ts`).
- **A dashboard read that can pass 1,000 rows is paged, and the one every
  screen is built from says when it failed.** The patient and therapist
  loaders read each appointment column group with `readAllRowsAsData`
  (`{ data, error }` shape, so the `Promise.all` destructuring is
  unchanged) and the id-keyed lookups behind them with `readAllRowsByIds`.
  These reads are merged by id, so a capped one lost Meet links, session
  codes, refund lines and payment terms on whichever sessions fell off its
  end - and a therapist's earnings were summed over the first page. A
  failed main appointments read shows the load banner instead of "no
  sessions" or "₹0".
  **Every read a money figure is built from counts, not only the main
  one.** The therapist loader used to discard errors on the home-visit
  details, the home-visit fee and revenue-share reads, payout batches and
  payout requests -- so a failed read priced home visits at the online
  share, showed no payout history, or said "Not yet requested". Each is now
  named in `loadIssues.missing`, and `earningsLoadFailed` makes the
  Earnings screen show an error card instead of any figure: money is shown
  whole or not at all. The availability screen does the same with
  `availabilityLoadFailed` and shows no editor, because an empty week from a
  failed read, saved, would wipe the real schedule.
  **The same rule on every Edit Profile screen.** Patient, therapist and
  partner profile pages withhold their forms when the profile or the
  pending-change read fails and show `ProfileLoadFailed` instead: what could
  not load, that nothing is lost, that nothing can be sent until it does, and
  a **Try again** that refreshes in place. Blank fields standing in for "what
  is on file" invited people to retype details that exist or resend a change
  already queued. It is scoped to the section that failed -- a patient's
  saved-addresses read fails on its own and withholds only that card (an
  empty list offers "Add an address", i.e. a duplicate) -- and Account Security
  (*Sign-in and password* on the patient's) always renders. The notice carries the replaced sections' ids, so the
  sidebar's section links land on it rather than on nothing.
  The admin dashboard follows the same rule for every read over a table
  that grows (appointments' supplementary column groups, profiles,
  purchases, referrals, payout batches and requests, expenses - no more
  `.limit(500)` on costs that feed profit), and the System Health
  accounting check narrows its query to unbacked sessions and reads them in
  full rather than filtering the newest 200.
- **A partner sees what was delivered and what it earned them - never the
  session.** The hospital loader reads referred patients' **completed**
  sessions only, and never `meet_link`: a consultation is private to the
  patient and their therapist, and the Earnings screen once rendered a live
  Join button into it. Each session's commission comes from
  `hospitalSessionLine` (`src/lib/hospitalEarnings.ts`), which calls
  `partnerCutFor` - the same function the admin Money screens use - so the
  two screens agree by construction, at the rate frozen at completion
  (`hospital_share_percent_at_completion`) and on pay-later sessions from
  delivery. A session whose completion snapshot names no partner or a
  different one earns this partner nothing. Earnings opens on what is still to
  be paid and the button to ask for it, then the payments received, then the
  sessions, each marked *Paid* or *To be paid* (`docs/rules/money.md`, "A
  hospital is paid like a therapist"). Every read is paged
  (`readAllRows` / `readAllRowsByIds`), and a failed read shows the load
  banner instead of "no referrals" or "₹0".
- **The therapist's headline is a "Next up" card** (`renderTherapistNextUp`,
  `therapistNextUp.ts`): the session in progress (until half an hour after
  its end, for the note) or else the next one, with Join, Start guided
  check, Done and Health Profile - each only when it can be used, and until
  Join opens one line saying when (Join and the
  guided check decide on the debug clock in the browser, Done once a
  confirmed session has started) - its time through `formatDateTime`.
  There are no quick actions on this Home: the menu has them. **A finished
  session never stays on Next up**: the copy of Home the browser kept (Back
  from the guided check, the router cache, a restored tab) was drawn before
  it closed, so every Done, no-show and wrap-up records the session on the
  device (`recordFinishedSession`, `sessionChangeSignal.ts`) and
  `FinishedSessionSync` in the therapist shell re-reads a page still showing
  one of those as open - on mount, on a back/forward restore, on return to
  the tab and when another tab finishes one. By id, never by clock.
- **Every dashboard opens on the same Overview.** Patient, therapist,
  hospital and admin all render `DashboardOverview.tsx` - a strip of
  figures (`StatStrip`; a figure the blocks above already say is left out of
  it: the therapist's shows Upcoming and Your next pay only, Master Admin's
  unassigned count; the patient's Home has no figures at all and leaves the
  feed out when it is empty, `hideEmptyFeed`; a partner who has sent nobody
  has no figures either), the notification feed (`ActivityFeed`), and a
  quick-actions list - in that order, because that is the order people ask
  "how am I doing / what needs me / what do I do next". Sections are
  `SurfaceCard`, statuses are `StatusPill`, blank states are `EmptyState`
  (all in `src/components/dashboard/`); do not hand-roll another white
  rounded box with a bold heading. The feed itself is *derived*, not
  stored: `src/lib/dashboardFeed.ts` turns rows each page already queries
  into `FeedItem`s, so there is no notifications table to keep in sync and
  no cron to write it (see the no-cron rule in `docs/rules/data-schema.md`).
  `needsYou` replaces
  read/unread - it marks what is still waiting on the viewer, and `sortFeed`
  pins those above everything else before sorting by date within each group,
  then caps repeats of one title at `MAX_PER_TITLE`. The cap is the other
  half of the pin: pinning alone let one noisy kind fill all twelve slots -
  a patient with a dozen abandoned checkouts saw "Payment not completed"
  twelve times and never saw that they had sessions already paid for and
  never booked. The twelfth identical line was never information.
  **A feed item's date is the row's, never the render's.** The three admin
  queue rollups -- signups waiting, change requests, sessions with no meeting
  link -- took a bare count and stamped themselves `new Date()`, and this
  dashboard re-renders on every realtime event, so "5 signups waiting for
  approval" reset to *just now* on every refresh. A signup that had waited
  three days read as having just arrived, which is exactly backwards for the
  one class of item that gets more urgent the longer it is ignored, and it
  pinned the queue to the top of a date-sorted feed for a reason that had
  nothing to do with the queue. They take a `QueueRollup` now -- the count
  **and** the oldest waiting row's own timestamp, built by `queueRollup()`,
  which takes the oldest rather than the newest because a queue's age is the
  age of what has waited longest. The two halves travel together in the type
  precisely so a count can no longer arrive without a date; changing it
  failed at every call site, which is what a bare count could not do. An
  empty list yields count 0 and no item is pushed, so an item on screen
  always has a real date behind it and there is no missing-date case to
  invent a fallback for.
  The pinning is load-bearing rather than cosmetic: an item dated when it
  arose sinks further the longer it goes unanswered, which is backwards for
  the one class of item that is still owed something - a programme paid for
  a month ago with sessions unbooked is the case that made it obvious.
- **Every state of a recommendation reaches the clinic.** A
  recommendation is where a programme - most of the clinic's revenue -
  starts, and Home used to say only "N waiting for approval": a patient
  paying, declining or letting one lapse reached nobody.
  `buildRecommendationPulse` (`src/lib/recommendationPulse.ts`) turns each
  plan into the one event its state is, dated from the row: waiting for
  approval and paid-with-nothing-booked-for-two-days are `needsYou` and
  pinned; with the patient, lapsing soon, paid, declined (with the reason)
  and lapsed are news. They render at the top of Sessions -> Programmes ->
  Recommendations (`AdminRecommendationPulse`) and go into Home's Latest
  activity; the two kinds that need somebody are rows of Home's To-do list. Built over the rows Programmes lists, so the card and the
  screen agree; amounts only for a scope that can open Money; no link for
  one that cannot open Programmes. Each event leads with the programme's ID
  and progress (`PED_PKG001-0/6`) and links to that programme on
  Sessions -> Programmes -> All programmes (`?view=code:...`); one waiting for approval
  links to Sessions -> Programmes -> Recommendations for a desk that manages it, and to
  the Waiting approval stage for one that only reads. The paid-unbooked
  inbox row opens the stage narrowed to the same two days
  (`?view=late:48`).
- **A programme is named by its ID everywhere it appears.** The patient's
  My programme cards and session cards, and the therapist's session
  cards and Programmes view, show `ProgrammeIdChip` -- `PED_PKG001-2/6`,
  completed over bought, counted across every session of the programme
  rather than one therapist's share -- read by
  `src/lib/programmeTagsServer.ts` in its own tolerant call, so a database
  without the column shows the old SP/HS code instead. The patient is told
  to quote it; it is the same ID the clinic searches (`programmes.md`).
- **Assigning is not reassigning, and the word has to say which.** A session
  nobody has ever been assigned to offered only "Reschedule / Reassign",
  which reads as editing something that already happened - so the one
  action an admin most often needs had no name on screen. Where a therapist
  is missing, every surface now says **Tap to assign**: the All Sessions and
  Calendar rows carry it as a chip (the row click already opens the drawer,
  where the work is done), `SessionDetailDrawer` leads with
  `AssignTherapistForm` - one tap, honouring `preferred_therapist_id`, the
  therapist the patient asked for - with the reschedule form kept below for
  when the time has to move too. That form's trigger is named for the time,
  never for assigning alone (two "assign" buttons read as one control
  twice): **Change time & reassign**, or **Change time & assign** while
  nobody is assigned (`currentTherapistId`).
- **A session is listed once - on every dashboard, not only the admin's.**
  The patient's and therapist's video sessions and home visits were
  separate sidebar entries over the same `appointments` rows, so "what is
  next?" was a two-screen question. Both are now one Sessions screen using
  `SessionFilterList` (Upcoming / Past / Cancelled, plus a Video / Home
  visit filter that only appears for people who have both). Add a filter
  rather than a second list.
- **A programme session waiting on the clinic says "Booked - confirming
  your therapist".** Every programme session reaches the admin unassigned
  (`programmes.md`), so for a while it is `requested` with nobody on it --
  and "Requested" read as though the patient had asked for something that
  might be refused, about a session that is paid for and booked.
  `patientSessionStatus` (`src/lib/sessionRowStatus.ts`) is the one reading:
  `requested`, unassigned and drawn from a purchase is "Booked - confirming
  your therapist" on the session card, the Sessions list row
  (`FilterableSession.statusLabel`), the Home feed ("Video session booked -
  confirming your physiotherapist", `awaiting_programme_therapist` on
  `FeedAppointment`) and both bulk schedulers' result rows. A single
  consultation keeps "Requested" / "waiting for a physiotherapist"; an accepted
  suggestion reads "Accepted - clinic confirming".
- **Status decides a session's tab before its time does**
  (`src/lib/sessionBucket.ts`). Completed is Past and cancelled is
  Cancelled whatever the slot says; only an open session is bucketed by
  time (started-but-unfinished stays under Upcoming for a day). Done can
  land before the slot's start on the dashboards' real clock - an admin's
  Done has no time gate and the debug clock moves the therapist's - and a
  time-first split left those completed sessions under Upcoming.
  The Calendar view's "coming up this month" asks the same rule
  (`src/lib/calendarMonthStats.ts`, from the same server `nowMs`): it used
  to count confirmed/requested by status alone, so a session from last week
  read as coming up one tap from a List that filed it under Past.
  With nothing ahead, the patient Overview says "Nothing booked yet" only
  to a patient who has never booked; one with a paid or completed session
  behind them reads "No upcoming sessions" (`src/lib/patientOverviewCopy.ts`).
- **A different way of looking at the same rows is a view switch, not a
  sidebar entry.** Calendar was its own entry on the patient and therapist
  dashboards and is now a List/Calendar toggle on Sessions
  (`SessionsView`); Programmes was its own entry and is now a
  Patients/Programmes toggle on the therapist's My Patients
  (`TherapistPatientsView`). Both render the *same* server-rendered cards,
  passed in by id, so the two views can never disagree about a session.
  Before adding a nav entry, ask whether it is a different set of rows or
  the same rows arranged differently - only the first earns an entry.
- **A screen that can only ever be empty is not in the sidebar.**
  `buildPatientNavItems` hides Sessions, Packages and Payments until the
  patient actually has one, and the therapist's Programmes toggle only
  appears for a therapist with package patients. Booking is the deliberate
  exception: it is always shown, because that is how a patient gets their
  first of anything.
- **The feed says who wrote the health profile.** `submitted_by_role` is
  required on `buildPatientFeed`'s `conditionRequests`: dropped on the way, it
  told every patient whose physiotherapist filled the record in that their own
  answers were approved, and handed them the physiotherapist's returned draft
  as a to-do. Spec LK-007.
- **A patient's requested session says what it is waiting on.** Home's feed
  (`buildPatientFeed`) and the status pill (`patientSessionStatus`) read,
  in order: a pay-later booking the clinic has not approved -> *waiting for
  the clinic to approve pay later*; a programme session not yet staffed ->
  *booked - confirming your physiotherapist*; a paid or pay-later session
  with a therapist on it -> *with <name> - the clinic is confirming* /
  **Requested - clinic confirming**; otherwise *waiting for a
  physiotherapist* / **Requested**. The feed used to say "waiting for a
  physiotherapist" while the card named the therapist. An assigned session
  still waiting on a payment keeps **Requested**: the clinic is not what it
  waits on.
- **A dropped live connection is said, and caught up on.** `RealtimeRefresh`
  passes a status callback to `channel.subscribe`: `CHANNEL_ERROR`,
  `TIMED_OUT` or an unexpected `CLOSED` shows a small "Live updates paused"
  notice with a Refresh button, and the next `SUBSCRIBED` clears it and
  refreshes once, since nothing that changed during the gap was delivered.
  It used to subscribe with no callback, so a refused or dropped socket
  stopped the dashboard updating with nothing on screen to say so.
- **A realtime channel joins only after the socket has the person's token.**
  Every subscription goes through `joinRealtimeChannel`
  (`src/lib/realtimeJoin.ts`), never `supabase.channel(...).subscribe()`
  directly. The client library builds the join the moment `subscribe()` is
  called, with whatever token it holds then; if the session's token lands
  while that join is still in flight, the library never sends it, and the
  server keeps the channel as `anon`. The channel then says `SUBSCRIBED`,
  the server says "Subscribed to PostgreSQL", and RLS filters out every
  change for as long as the page is open -- a dashboard that silently never
  updates, decided by milliseconds at page load. The helper settles the token
  first (`realtime.setAuth()`), then makes and joins the channel; its unit
  test pins that order, and `admin-refresh-badge` RB-000 reads the role each
  join carried.
- **A dashboard refresh is expensive; debounce accordingly.**
  `RealtimeRefresh` turns a `postgres_changes` event into `router.refresh()`,
  which on the admin dashboard re-runs the whole Server Component - ~40
  queries, every screen, not only the visible one. It fires on the **leading
  edge** and then holds a `cooldownMs`, rather than debouncing: the first
  change always lands immediately, and only the burst behind it is collapsed
  (a plain trailing debounce would delay every lone event too, which is the
  case an admin is actually watching for). `AdminShell` runs two channels on
  that basis: operational tables (bookings, payouts, profiles, care records)
  on a short cooldown, and catalog/settings tables (`site_settings`,
  treatments, packages, testimonials, FAQs, areas) on a much longer one,
  since those change only when an admin edits them and the editor already
  sees their own change. Put a new table in one of those two
  `*_REALTIME_TABLES` arrays rather than inlining a third list - the coverage
  check reads them by that name - and add the matching `alter publication`
  to `schema.sql` in the same change.
  **On the admin dashboard the channels count instead of rebuilding.** Both
  are passed `mode="notify"`, `AdminShell` wraps itself in
  `LiveUpdatesProvider` (`src/lib/liveUpdates.tsx`), and the header's Refresh
  button turns teal and carries the number waiting. Two controls were
  answering the same question and only one of them was asked: a rebuild here
  is ~41 queries and every screen's markup, almost nothing arriving is a
  change the reader is waiting on, and the page moved the list they were
  reading while they read it. The other three dashboards keep
  `mode="refresh"` -- a rebuild there is cheap and the reader usually *is*
  waiting for that row (a patient watching for a therapist's suggested
  time). What it costs is stated rather than hidden: a Today figure can be
  minutes old, and the badge is the sentence saying so. The count clears on
  **any** deliberate refresh, through `onLocalRefresh`, never on the button's
  own click -- a control that mutates and refreshes would otherwise leave a
  count standing for rows it had just fetched. `useLiveUpdates` answers 0
  outside a provider rather than throwing, same posture as `useToast`, so
  `RefreshButton` renders unchanged where nothing counts.
  **A browser does not rebuild, or count, for its own work -- and a refresh is
  a window rather than an instant.** Most events reaching an open admin
  dashboard are that dashboard's own writes coming back: a control's route
  changes its row *and* writes an `admin_activity_log` entry, and the control
  has already called `router.refresh()`. Left alone those two events cost two
  more full rebuilds, the second up to the catalog channel's 30 seconds later
  -- by which time the admin has forgotten the tap and reads it as the page
  reloading on its own; on the admin dashboard, where the channels count
  instead, they cost two on the Refresh badge instead.
  `useRouter().refresh()` stamps `src/lib/refreshSignal.ts` when it starts
  **and again when the transition lands**, and `RealtimeRefresh` asks
  `isCoveredByRefresh` (`src/lib/refreshCoverage.ts`) whether the event falls
  inside that window.
  **Comparing against the start alone was a bug, and it was the loud kind.**
  That test -- "did a refresh start after this event arrived" -- can never be
  true for the browser's own work: the route commits, the response returns,
  the control refreshes, and only *then* does the event reach the browser. So
  the window was empty, it suppressed nothing it was written for, and on the
  admin dashboard every action an admin took added one (two, across the two
  channels) to a badge their own refresh had just cleared. It was reported as
  the count going up for no reason, which is exactly what it was doing.
  Five details are load-bearing. It compares timestamps rather than tagging
  events, which is what makes it work across both channels and across every
  control in the app -- none of which knows which rows its route touched. It
  tests the **newest** waiting event, not the oldest, so a burst whose tail
  landed after the window still fires. A *skipped* fire does not start a
  cooldown: counting one would hold the next genuine change off for up to 30
  seconds for a rebuild that never happened. A refresh **still in flight
  covers everything**, because this dashboard's own render was measured at
  3.5s and its news lands inside that -- but only up to
  `MAX_REFRESH_IN_FLIGHT_MS`, so a settle that never arrives (a transition
  that died) cannot wedge the suppression on and leave the admin told that
  nothing ever changes, which is the worse failure of the two. And once
  settled the window closes after `REALTIME_HOP_GRACE_MS`, which is for the
  websocket hop and nothing else.
  **What it trades is stated rather than hidden:** a change by somebody else
  landing inside that window is absorbed and this browser is not told. That is
  a real loss and it is the better side -- the badge exists to say the screen
  is behind, and one that also counts the reader's own taps is one they learn
  to ignore, the same reasoning that keeps a red health banner off a screen
  where it would always be showing. The next change re-raises it, and the next
  refresh reads every row either way. `refreshCoverage.test.ts` pins the
  arithmetic and `e2e/admin-refresh-badge.spec.ts` pins what a person reads --
  driven as a screen because no route and no row changed, and carrying its own
  RB-000 egress probe, since the badge is fed by a socket that never opens in
  a sandbox and every other case would pass vacuously. Each case prints the
  browser's realtime trail (`src/lib/realtimeTrail.ts`, development builds
  only) as one line, and in full on a failure: the role each join carried,
  the server's word on the Postgres side of it, every refresh start and
  landing, every event, and whether it was counted, deferred by the cooldown
  or judged covered -- the timing a "no badge" assertion cannot show on its
  own. On the gate's local stack a failed case also attaches what Realtime
  stored (its subscriptions and the role they are for, its replication slot).
  **And a lazy sweep must not be able to refresh the render that started
  it.** Anything running in the dashboard's `after()` that *writes* a table
  on one of these channels closes a circle: render, write, realtime event,
  render. Every such sweep therefore carries a minimum interval remembered
  per server instance - `runRiskSweep`'s five minutes, and
  `retryDueMeetSyncs` / `retryDueMeetAccess`'s one, claimed only once the
  sweep has found work so an empty backlog never holds off the next one.
  Without it the circle is bounded only by each row's attempt cap, which
  bounds it by spending all five of an appointment's automatic retries inside
  a minute and retiring it to "needs a person" before the transient failure
  it was retrying could clear. `risk_signals` moved to the catalog channel in
  the same change, for the same reason: it is written by that sweep and read
  by a queue an admin opens deliberately.
- **The way back in is one rule, not one per surface.**
  `useAccountDestination()` (`src/lib/useAccountDestination.ts`) answers
  "where does this account go, and what do I call it", and both surfaces that
  offer somebody a route back into the app read it: the public `Navbar` and
  the booking wizard's exit link. Two copies of that logic is two chances to
  send a patient somewhere the label did not name. It resolves on the client
  deliberately -- `/book` and `/book-home-visit` are ISR-cached, and reading
  the session server-side would force every one of those pages dynamic to
  answer a question about one link.
  It returns **`signedIn` separately from `destination`**, and that
  separation is load-bearing: both are null while the session is still being
  read, and a caller that swaps one control for another needs to tell "not
  signed in" from "not known yet". Collapsing them showed Sign In and Get
  Started to somebody who was already signed in.
  **The booking wizard's exit follows the account, except into a waiting
  screen.** It read *Back to Home* always, which is right for a visitor who
  arrived from the marketing site and wrong for the commonest case -- a patient
  who came from their own dashboard to book, and was being sent to the public
  home page. Signed out it still says Back to Home (or Back to Home Visit, per
  wizard); signed in and approved it says **Back to Dashboard** and goes there.
  It stays outside the wizard so it covers every one of its states without
  being repeated four times.
  **It must never offer `/pending-approval`, and it did.** A patient who signs
  up *inside* the wizard is unapproved **by construction** --
  `/api/razorpay/create-order` flips `approved` the moment they genuinely
  attempt checkout, precisely so they land in their dashboard rather than on a
  waiting screen. So between Step 2 creating the account and Step 3 taking the
  payment, the one control on the payment screen read **"Approval pending"**,
  telling somebody their account was awaiting approval at the exact moment they
  were about to pay -- which reads as "you cannot do this" and offered, as its
  only way out, a dead end that abandons the booking. A patient mid-booking is
  not waiting on approval; they are mid-purchase, and they get the ordinary way
  back. The public `Navbar` still names that destination and is still right to:
  out on the marketing site an unapproved account really would be bounced
  there. **Suspended is still named** on both, because that is not a state
  somebody leaves by paying -- checkout refuses them -- so saying nothing would
  leave them tapping a button that cannot work.
  `e2e/booking-exit-link.spec.ts` holds both halves.
- **A signed-in person always has a way back in.** The public `Navbar` hides
  Sign In and Get Started once somebody is signed in, so whatever replaces
  them is the only route back into the app from the marketing site. It used
  to be one boolean: an account waiting on approval, or suspended, got
  **nothing** -- the two CTAs gone because they are signed in, and no button
  in their place -- which is how an unapproved patient ends up on the home
  page with no way forward at all. The reasoning was sound and the fix was
  the wrong half: the button was dropped to avoid a round trip through
  `/dashboard`, when the round trip is what wanted removing.
  It is three destinations now, from the same `approved`/`active` pair the
  proxy enforces on, each linked **directly**: `/dashboard` ("Go to
  Dashboard"), `/pending-approval` ("Approval pending"), `/account-suspended`
  ("Account suspended"). Suspended is checked first, since an account can be
  both and the suspension decides where they land. The label names the real
  destination -- a button reading "Go to Dashboard" that opens a waiting
  screen is the "never tell someone they did something they did not do" rule
  in its navigational form. It starts **null** so a slow lookup offers
  nothing rather than briefly offering the wrong thing -- but a lookup that
  *finishes* badly, a read error or a row that is not there, falls back to
  `/dashboard` rather than staying null. Null forever is the original bug in
  its failure case: the navbar hides Sign In the moment somebody is signed
  in, so a dead profile read left them with no Sign In **and** no
  destination, stranded on the marketing site. `/dashboard` resolves the role
  server-side and the proxy carries an unapproved or suspended account onward
  from there, so the fallback is always correct and only ever one hop longer.
  `/pending-approval` and `/account-suspended` are in
  `AUTH_CTA_HIDDEN_ROUTES` so, for a signed-in account, the button never
  points at the page it is on (a signed-out visitor there gets Sign In).
- **Every dashboard needs a way back to the public site.** All four are in
  `NAV_HIDDEN_ROUTES`, so the public `Navbar` never renders there; without an
  explicit link the only exit is Log Out, which also ends the session. Both
  shells (`dashboard/DashboardShell.tsx`, `admin/AdminShell.tsx`) carry a
  **Go to website** entry (`WebsiteLink` in `dashboard/SideNav.tsx`) in every
  render (side menu, phone More sheet / admin menu). It is not called Back to
  Home: the menu's first entry is Home, and two of one name with one icon
  were taken for each other. It is a plain `<a>`, not
  `next/link`: client-side transitions into a differently-chromed route were
  silently not completing.
- **Switching tabs is instant, the way the admin dashboard's screens are.**
  The admin dashboard's payload carries every screen, draws each one when it is
  first opened, and switches with `setState`; the patient, therapist and hospital dashboards are one route
  per tab, so each tap used to be a full page load with the loader frame in
  between. Now every `DashboardShell` entry whose `href` is a screen of the
  *same* dashboard (`basePath` or below it -- `NavEntry`, `inApp`) is a
  `ProgressLink` with `prefetch`: Next fetches that screen's whole render in
  the background as the entry comes on screen and keeps it in the client
  cache (five minutes), so the tap swaps the content in with no request and
  no loader. It is safe because the destination shares this chrome -- the
  reason above is about *leaving* it -- so Go to website, the hospital's
  sign-out and anything that is not under `basePath` stay plain anchors with
  `useLeavingPage`. Fresh by construction: every `router.refresh()` (a save,
  a realtime event via `RealtimeRefresh`) empties that cache -- **so a flow
  that changes data only through API routes must refresh when it finishes**.
  Both booking wizards call `router.refresh()` once the booking is confirmed:
  without it "Go to Dashboard" opened Home exactly as it was before the
  booking, and the patient had to find Refresh to see the session they had
  just paid for. Prefetching
  happens only in a production build, so `next dev` still shows the loader
  on a tap. The price is a server render per visible tab once per five
  minutes, which is the trade the admin dashboard already makes in one go.
  The tap with nothing cached yet (just after a refresh, or a tab that was
  never on screen) still gets the loader and keeps the sidebar:
  `e2e/chrome-and-loader.spec.ts` CHROME-002 refuses the prefetch to test
  exactly that. The e2e suite runs on `next dev`, which never prefetches,
  so the instant tap itself is checked on a production build by hand.
- **An online session's tile says when its Meet link shows.** With no link
  yet, `JoinSessionButton` renders a note in place of the button - "The Meet
  link will show here - you can join from 5:45 pm" (or "...once a therapist
  is confirmed..." while requested) - and the greyed button's caption names
  the same clock time. The time is the slot less `join_window_minutes`,
  printed through `formatClinicTime`. Admin surfaces (`alwaysActive`) get
  neither. `e2e/meet-link-note.spec.ts`.
- **Something waiting in Suggested Sessions is named on every patient
  screen.** `buildSuggestedTeaser()` (`src/lib/suggestedTeaser.ts`) picks a
  recommendation awaiting the patient's answer first, then proposed times,
  and `SuggestedTeaserBar` renders it as one link above every screen's
  content except Suggested Sessions itself. A plan the clinic has not
  approved, or one that has lapsed, is not mentioned. So the loader reads
  the live plan and pending suggestions on **every** screen - which also
  keeps the sidebar's Suggested entry from appearing and disappearing as the
  patient moves between tabs. On Home it is a full card with the price and
  **See the plan** (`leadSuggestion`), above "Book your next session", which
  goes quiet while a plan is waiting (`planWaiting`); elsewhere it is a
  strip. The plan itself puts what the physiotherapist wrote before the
  price, and its photo last. `e2e/recommendation-course.spec.ts` RC-006.

- **Navigation is chosen by width, and only one form is ever displayed.**
  Below `lg` a dashboard has a **bottom tab bar**: the four screens a role
  opens most (`TABS_BY_BASE_PATH` in `src/lib/dashboardNavItems.ts`, split by
  `splitTabs` in `src/lib/dashboardTabs.ts`), with Book / Refer raised in
  the middle, and **More** opening a sheet with every other entry, the
  person's identity, Go to website and Log Out. An entry a person does not
  have yet (Sessions before their first booking) is skipped, never a gap.
  **The raised button is always in the exact middle**: with More on the end
  that takes two entries or four, never three, so a skipped entry's place
  goes to the first of `fallbackIds` the person has (a new patient gets
  Home, Profile, Book, My progress, More), and with none the bar drops to
  two. A stand-in must be a word that fits a 360px phone's 70px column --
  "Recommended" and "My programme" do not. **Every column has one shape**
  (`TAB_COLUMN`: a fixed icon slot, then the label hanging from it), so
  icons share a line and labels share a first line; the raised button rises
  out of the same slot, and a label too wide for its column ("My progress"
  at 360px) wraps downward at its space. Guard: `src/lib/dashboardTabs.test.ts`
  (every combination keeps the centre in the middle), HS-007.
  From `lg` up it is **one side menu for all four dashboards** (`SideNav`):
  the name beside its icon, and a button at the foot, *Show icons only* /
  *Show names*. The choice is kept on the device (`src/lib/navWidth.ts`) and
  put on `<html data-nav>` before the first paint, so the page never shifts;
  with no choice made, a window under 1280px starts with icons only. Three
  rules hold it. **One set of elements**: names are hidden with
  `nav-mini:sr-only`, never left out, so a link is found by the same words
  either way. **Icons only still says its name**: anything in the menu carries
  `data-nav-tip`, shown beside it on hover and on keyboard focus. **Its width
  is `--nav-w`** (`globals.css`), which the page, `DashboardLoading` and
  `NavigationLoader` all read; never write the number again. The active entry
  carries `aria-current="page"` -- assert on that, not on a colour class.
  Guards: `navWidth.test.ts`, CHROME-013. The admin shell follows the same widths: on a
  phone two shortcuts (`adminShortcuts` in `src/lib/adminMobileNav.ts`,
  only screens this scope can open), Search and **All sections**, which opens
  a menu with a **Find a screen** filter (`filterAdminScreens`); from `lg`
  the side menu names the sections only, and the open section's screens are
  the row of pills above its content at every width. Anything else
  pinned to the bottom of the screen (toasts, the live-update banner, the
  scroll hint) adds `--app-bottom-inset`, which a `data-tabbar` element sets
  in `globals.css` (the guided check's action bar sets it to its own height),
  so nothing sits under the bar.
- **The dashboard tutorial is told with dummy data, and its (i) explains
  the thing it sits beside.** A patient's, therapist's or hospital's first
  visit opens it over the dashboard (`TutorialGate` in each role's layout,
  `profiles.onboarding_seen_at` null); Done or a confirmed Skip records it
  through `/api/dashboard/tutorial-seen` and it never opens by itself again.
  Four rules:
  1. **Never the person's own data.** Scenes draw from
     `TUTORIAL_FIXTURES` and render miniature copies of the screens, not the
     real components - a tour that read real rows would need every page's
     loaders, and one that wrote anything would be a tour with side effects.
  2. **The words are the screens' words.** "waiting for a physiotherapist",
     "Waiting for the clinic to approve", "Onboarding needed", the five
     referral labels - a person meets each twice, first with nothing at
     stake. Change a label on a screen and change it in
     `src/lib/tutorial.ts` in the same commit.
  3. **Every dashboard page has a chapter.** The page title's (i) is
     automatic (`DashboardShell`), and `tutorial.test.ts` walks the app
     directory and fails on a page no chapter claims - so a new page ships
     with its explanation or the build says why not. Cards opt in with
     `SurfaceCard info="card:..."`; Home feed rows map by id prefix
     (`tutorialSectionForFeedItem`).
  4. **A failed read does not open it, and an admin viewing as the person
     neither opens nor uses it up.** "We couldn't tell" is not "first visit".
  Guard: `e2e/dashboard-tutorial.spec.ts`. Global setup marks the QA
  accounts seen, since the tour takes every click; only that spec clears it.

  **Guides** are chapters on the same stage that are *not* in the tour,
  opened only from their own button (`GUIDES` in `src/lib/tutorial.ts`,
  reached through `chapterForSection`). The one so far is the therapist's
  **How onboarding works** (`guide:onboarding`): what onboarding is, getting
  ready, the four triage questions with all three suggestions, each condition
  type's question set, saving, and changing the type later. Its question
  scenes (`src/components/tutorial/onboardingScenes.tsx`) read
  `TRIAGE_QUESTIONS`, `suggestSpecialtyFromTriage` and
  `questionsForSpecialty` directly, so a changed question set changes the
  guide with it; the step text names the questions too, so update it in the
  same commit.
- **The orthopaedic, the neurological and the paediatric Health Profile are
  each one layout in three places -- whole for the clinician, in the
  patient's order for the patient, and only the sections the clinic shows.**
  Each `*ProfileTop` takes `only` (the widget keys to draw,
  `src/lib/profileWidgets.ts`), so the therapist's chart and the admin's
  record draw it whole in the order below, and the patient's page draws it in
  slices (B2): home exercises, once there are any -> **"Am I getting
  better?"** with the one graph inside it -> the status and Where things
  stand in **one card** (with where their answers stand and the locked safety
  pieces) -> *Log a fall* (where the record keeps a diary) -> closed
  `<details>` blocks (*Your measures*, *Your body map / examination*, *Your
  diary*, *Your answers*, *Reports and scans*, *Past recommendations*) ->
  *Share with another doctor* (Download as PDF, Print; print opens every
  block). The status card comes first of all when something in it should be
  read before exercising: a status that needs attention, and always for
  Strength and balance care and Heart and lung rehabilitation
  (`statusBeforeExercises`, `src/lib/patientProgress.ts`). **The patient is not
  shown an empty thing:** with no exercises taught there is no card
  (`hasHomeExercises`); with nothing measured twice the progress card is one
  plain line under the status; no phase, no stages bar; no "Not enough to tell
  yet" pill; a "Not yet" tile (`KeyTile.empty`), an untested fall dial and a
  block with nothing recorded are left out, and *Your answers* waits for the
  first session. A read that failed always keeps its place and says so. The
  closed blocks are **one list, not a stack of cards** (`ProfileDetailsList`):
  `.details-flat` (globals.css) takes the card and the repeated title
  (`.details-title`) off what is inside, and `.details-tile` tints instead of
  outlining. One card on the page has the teal edge, the thing to do. The graph is drawn once a line has two readings, only
  those lines are tabs, and a yes-or-no sign is never one
  (`patientGraphLines`). **The answers line counts before it claims**
  (`answersLine`): the green tick is for a complete set, a part-filled one
  reads *Your physiotherapist has 3 of your 7 answers*, and *Open the
  questions* opens the closed block (`#your-answers`, which Home's card links
  to). No `SpecialtySnapshotStrip` on any new-layout patient page. The
  page wrapper carries the kind's test id. Both patient stand-alone pages
  (Health Profile, Edit Profile) use `PatientDashboardShell`, so the
  guided-check bar, Suggested bar, load banner and `assessment_live_display`
  subscription are there too (A9). The rest of this rule describes the
  clinician's whole layout. The patient's page, the
  therapist's chart and the admin's condition detail render `OrthoProfileTop`
  for `specialty === "ortho"`, `NeuroProfileTop` for `specialty === "neuro"`
  (plain neurological or the Parkinson's sub-profile, by `profileKindFor`) and
  `PedsProfileTop` (`src/components/profile/peds/`, phase 5b) for
  `"pediatrics"`: the child's name, the concern and the age line
  (chronological and corrected), the status pill, the phase bar, *Told by
  Priya Sharma, her mother*, equipment chips -> *Where things stand* -> four
  tiles (milestones achieved of 6, or of the intake's list before an exam;
  independent steps; independent standing; sessions) -> the milestone-window
  chart with the intake's "what your child does on their own" list -> the
  graph -> steps -> measures. The parent's page is written for the parent
  ("your child"; `childVoice.ts` turns the shared components' patient
  sentences into the parent's via a `subject="child"` prop - `"self"`
  everywhere else, Strength and balance care included, where a named carer is
  a header line rather than a voice). No four-figure
  `SpecialtySnapshotStrip` on a neurological or paediatric page (the tiles
  cover it; it remains for ortho and any specialty not on the new layout). Both share
  `ProfileHeader`, `ProfileProgressSection` and `KeyNumbers`. It is
  mobile-first: one column on a phone, two for the cards from `sm`, the sticky
  picture column (the body map, or the neurological quick-look column) only from
  `lg`, tables scroll inside their own box, every control is 44px or taller, and
  the page never scrolls sideways (checked at 360, 390, 834 and 1280 wide, light
  and dark). A therapist's chart for a patient nobody has onboarded shows the
  condition card first, because onboarding happens there. The page title is the
  shell's `h1`; the header's name is an `h2`. A neurological page's realtime
  tables add `patient_diary_entries`; the admin sees the diary read-only. Detail:
  `clinical.md`.
  Strength and balance care and Heart and lung rehabilitation (phase 6b) use
  the same skeleton (`GeriatricProfileTop`, `CardioProfileTop`: header,
  where things stand, four tiles, the condition picture, the diary, graph,
  steps, measures) with `subject="self"`; their realtime tables add
  `patient_diary_entries` and the progress tables, no new table. No
  `SpecialtySnapshotStrip` on either. Dials, tracks and bars are SVG or divs
  that stay readable at 360 and use the chart colour variables so they hold
  in dark. Detail: `clinical.md` rule 9 of the phase 6a/6b entry.
- **The guided video assessment's two screens (phase 7b): the cockpit is a
  standalone second screen, the companion follows it live.** Neither is in a
  sidebar: they have no dashboard shell, because one is a second screen beside
  a video call and the other is a display. **The cockpit**
  (`/therapist/dashboard/assessment/[patientId]`) has no nav entry; it is
  reached by *Start guided check* on a video session's card (decided in
  the browser on the debug clock, `StartGuidedAssessmentLink`) and on the
  chart, and it carries its own way back (Chart). It needs no realtime
  subscription: it is the writer, and what it does it merges into its own
  state and then `router.refresh()`es. **The companion**
  (`/patient/dashboard/session`) is not in the patient's sidebar either ("a
  screen that can only ever be empty is not in the sidebar"): while a check is
  live every patient screen carries **the live check banner**
  (`GuidedCheckBar`, `src/lib/liveCheckBanner.ts`, owner approved Dec 2026) -
  one solid teal banner right under the app header that stays as the page
  scrolls: *Your guided check is live*, the step the physiotherapist is on
  (*Step 8 of 10 · Step down from a stair*; wider screens add *Session ends
  8:38 am*, which turns to *Session ended 8:38 am* once that time passes -
  `liveCheckEndsPrefix`, timed against the server's clock like the hide),
  and **View**. The whole banner is the link to the companion. It
  goes the moment the physiotherapist ends the check, or
  `live_check_banner_after_minutes` after the booked session's end time
  (Settings -> Clinic -> Booking, 0-60, default 10; 0 is at the end time) if
  nobody does - whichever comes first. A check started outside a session has
  no end time, so only End (or the companion's six-hour staleness) takes it
  away; an unreadable session also leaves it up rather than guess. The
  dashboard loader works it out from the patient's own display row and the
  run's appointment (`loadLiveCheckSession`, `liveCheck`), the shell
  subscribes to `assessment_live_display` so it appears and goes by itself,
  and the banner hides itself at `hideAt` against the server's clock, so a
  page left open does not keep it. The companion is not under the shell, so
  the banner never points at the page it is on. The second-device help (short
  link and QR) is no longer on the banner: it sits folded behind *Use a bigger
  screen* under the live area of the companion, on a phone only
  (`BiggerScreenHelp`) -
  itself), and the cockpit tells the therapist the address to hand over
  (the same short `/screen` link as the companion's help), and says in one line whether
  the patient is following (`screenStatusLine`, never *Live*). A failed read on the companion says *We couldn't load your screen. Trying again…*, not *will start soon* (`clinical.md`). The companion reads one row, `assessment_live_display`, with the
  patient's own client (`loadLiveDisplay`; `assessment_live_display_select_own`
  is the gate) and subscribes to it on the realtime publication filtered to
  `patient_id=eq.<their id>` - RLS decides what the socket delivers, so the
  patient never receives the therapist's runs or events, which they have no
  policy on. Each change is a step or phase change, never a tick: the row
  holds the clock's start time and length and the screen counts, correcting
  for its own clock with the loader's `serverNow` (it reads once as soon as it
  opens, since the page's own `serverNow` is as old as the page load).
  **Every timer in a guided step drives that clock** (`src/lib/timerClock.ts`):
  a trial, hold, count or walk starting sends Go with the clock (count-up for
  trials, the step's countdown for holds and counts), finishing sends Done,
  throwing it away or **Stop test** sends Rest, which clears it - the
  physiotherapist never starts it a second time. The brand splash never
  covers this page (`splashSkipsPath`): it printed a ghost of the greeting
  behind the picture.
  **Realtime is not trusted to be there:** until the channel reports
  `SUBSCRIBED` (after a four-second grace), and again whenever it reports an
  error, a timeout or a close, the screen polls
  `/api/patient/assessment-display` every three seconds (the same loader, the
  patient's own client, rate limited under its own scope and failing open), a
  tab coming back to the front reads at once, and three failed reads in a row
  say *Reconnecting* rather than leave a frozen screen unexplained. A row that
  fails `validateLiveDisplay` is not drawn at all ("unreadable", never a
  partial screen); an ended run shows *All done* for fifteen minutes, a run
  nobody has touched for six hours is not a run in progress. The live display
  is the one realtime table this feature adds. Detail: `clinical.md` rules 9
  and 10.
- **Home exercises reach the patient's dashboard live, read-only (phase
  7d; the card is `HomeExercisesCard` on the Health Profile page).** The patient's plan is read with their **own** client through
  `loadActiveExercisePlan` (`src/lib/exercisePlanServer.ts`; RLS
  `exercise_plans_select_own_active` and friends are the gate, so they get
  their one active version, its items in order and their own teaching
  marks, never another patient's and never a replaced version) and drawn
  through `exercisePlanView` - the library's picture and steps, the dose in
  plain words (`doseText`), the physiotherapist's note, the safety line, a
  "do this with another adult beside you" line where needed, and *practised
  with your physiotherapist on <date>* with the one cue to remember, the
  date through `formatDateTime.ts`. Nothing on it is a report: the patient
  types and sends nothing. Its buttons are the language, where the clinic
  offers Hindi (`clinical.md`, "Hindi on the patient's screen"), and *I've
  done these today* (`ExercisesDoneToday`, `src/lib/exerciseDays.ts`), which
  thanks them, counts the days of the last seven and can be undone. **That
  note stays on the device** (`localStorage`, by plan) and says so, with the
  ask to tell the physiotherapist how it went: it is never sent, stored or
  shown to a clinician, so no one can take silence or a tap for a report. `exercise_plans` is on the realtime publication, so a version
  published in the session appears on the patient's dashboard without a
  reload (`exercise_plans` is in the Health Profile pages' `realtimeTables`;
  RLS decides what the socket delivers). Apart from the plan the card has one
  state, could not load; with nothing taught yet it is not drawn. A
  child's record reads in the parent's voice (`parent`). The therapist's
  chart has the same data read only, every version, as *Home exercises*. It is called **Home exercises** on every screen,
  never a care plan, which is the programme recommendation. The patient's
  **Overview** has one calm row, *Your home exercises* (`homeExercisesFeedItem`
  in `dashboardFeed.ts`: "4 exercises from your physiotherapist, last
  practised together on <date>", "your child's physiotherapist" for a
  paediatric record), neutral and never `needsYou`, linking to
  `/patient/dashboard/health-profile#home-exercises` (the card's anchor). It
  reads the plan with the patient's own client in its own call; no plan, or
  a read that fails, shows no row (never a false "none yet"), and
  `exercise_plans` is in the patient shell's `realtimeTables`. During the
  session the demo itself is on the companion (`assessment_live_display`,
  above), not on the dashboard. Detail: `clinical.md`, "Home exercises".
- **Two guided-check cards sit above the patient's Overview, each only when
  it has something to say** (phase 2, `clinical.md` rule 12). *Get ready for
  your session* (`GetReadyCard`) from two days before a confirmed video
  session until it ends: the things to have to hand and **I'm ready**, then
  *Thanks. Your physiotherapist can see you're ready*. *Your session recap*
  (`SessionRecapCard`) for a week after a summary is shared: what was done,
  before next time, the home exercises with *See how*, and the next session.
  Both are read with the patient's own client (`loadPatientPrep`, the
  newest `session_summaries` row) in calls of their own started early; a
  failed read shows no card rather than a false "nothing to do".
- **A patient nobody has onboarded is said in two places on the
  therapist's side**, because until it is done the patient's own Health
  Profile is locked: a card on Home under Next up and Today, so the next
  session stays the first thing on a phone
  (`OnboardingNeededBanner`, by name with their next session, the rest
  counted), and an amber strip on that patient's session cards
  (`OnboardingStrip` in `TherapistSessionCards.tsx`, on one open session per
  patient, the nearest: `onboardingSessionIds`). That card has **no button**
  -- it says once to fill it in with them **during the session** (the owner's
  call: it reads as a job for the session, not a task to start now). The session card's strip has **Fill onboarding in this
  session**, which links to the patient's Health Profile with
  `?start=onboarding` so the triage opens on arrival (consumed once, first
  fill only). Both have **How onboarding works**. The link from a session
  card and the cockpit to the record reads **Health Profile**, never
  "Chart". There is **no Home feed row** for it any more: with the banner
  directly above, a row per patient was the same sentence again (22 patients
  was 22 repeats), and My Patients likewise says the count once, in its
  summary card, with a chip per row. The list is
  `patientsNeedingOnboarding` in `src/lib/onboardingNeeded.ts`, shared by
  Home (`onboardingNeededIds`) and My Patients so their counts cannot drift
  again (they once read 22 and 24) - a patient with no answers on file and a
  non-cancelled session with this therapist - and is empty when the record
  read failed, never "everyone". Guard:
  `e2e/therapist-onboarding.spec.ts`.
- **From `2xl` the dashboards use the width by moving blocks, never by adding
  them.** The Overview's blocks are placed by `.overview-grid` (globals.css):
  stacked on a phone; from `lg` the feed sits beside whatever the dashboard
  puts in its side column (quick actions, `aside`), and with neither it takes
  the row. The admin's To-do list and today's sessions are the `brief` block,
  above the figures at every width. The
  patient passes no `actions`: sessions, payments and My progress are each
  one tap away in the phone bar or the sidebar, so their Home has no Quick
  actions and the feed takes the full width (`.overview-grid-single`). In
  their place is `HomeProgressCard`, one line that opens My progress: sessions
  done and, only once it has come down, their pain then and now (the same
  series and rule as My progress). A booked session is the one card with the
  teal edge; the programme card goes quiet beside it.
  `PagedList` also takes `viewPresets` / `focusPrefix` so a `?view=` link
  opens a list on the rows a count counted (admin.md). Sessions (`SessionFilterList`) shows a compact row
  per session on the left and the chosen session's card on the right
  (`.session-split`); each card is still rendered exactly once, so nothing
  in a card -- a half-typed form included -- is ever on the page twice. The
  row's words come from the caller (`title`, `detail`) and are the ones the
  card already leads with; its status word is `sessionRowStatus`, which says
  No-show rather than Completed. The calendar puts the chosen day's cards
  beside the month (`.calendar-split`) instead of below the fold. Below
  `2xl` all three are exactly as they were.
- **The phone's More button carries the Suggested badge.** Suggested
  Sessions is not on the patient tab bar (Progress is: the teaser banner
  already names the suggestion on every screen), so the entry's badge --
  `suggestionsWaiting`, a live plan once plus each proposed time -- is
  summed onto More, where the entry lives. The sidebar and rail show it on
  the entry itself.
- **A delivered session's card carries what the therapist told the patient.**
  The patient's session card (`PatientSessionCard`, via
  `PatientSessionSummary`) shows the session summary on a completed,
  non-no-show session: *What we did* / *Before your next session*, "From
  <therapist> · <date>" through `formatClinicDate`, an "updated" date after
  an edit, and a link to a programme recommended after that session. With
  none written it says "Your therapist hasn't added a summary for this
  session"; when the read failed it says it couldn't load and never that
  none exists. Only the Sessions screen reads summaries
  (`summariesRead` in the loader), so no other screen renders "none" for
  want of asking. `session_summaries` is on the patient's realtime list, so
  a summary written as Done is pressed appears without a reload. The admin
  `SessionDetailDrawer` shows the same summary ("Summary for the patient")
  to a desk that manages Sessions, read through `/api/admin/session-summary`
  (`requireAdminScope("sessions")`) - Finance reads that drawer to reconcile
  money and is neither shown the panel nor answered by the route.
- **A session rating is a card, and its quick picks live in the feedback
  text.** `SessionFeedbackForm` (patient and therapist) asks for stars
  first, then offers picks that suit the score (`picksFor` in
  `src/lib/feedbackPicks.ts`: what went well from 3 stars, what could be
  better at 1-2), then an optional note. The picks are saved at the front of
  the ordinary feedback text joined by " · " (`composeFeedback`), so there is
  no new column, and every screen that shows feedback splits them back out
  with `splitFeedback` -- only leading recognised phrases count, so an old
  free-text note stays a note. Sending ends on a short thank-you (a tick
  that draws itself and a small burst, the `fb-*` keyframes in globals.css;
  reduced motion lands on the final frame), shown only in the page where it
  was sent; a later visit shows a still summary. Neither side ever sees the
  other's rating, and the card says so to the therapist. The admin drawer
  draws each side as its own card (`FeedbackBody`, amber when excluded,
  Exclude and Clear as real buttons), tables use `RatingChip` ("★ 4.0", a
  bubble when there is a note, struck through when excluded), and
  `RatingManager` shows the average with a bar per star level from
  `computeRatingAggregate().distribution`. `e2e/session-feedback.spec.ts`.

- **Home asks for a rating until it is given (owner's decision, Dec 2026).**
  Patient and therapist Home both carry "How was your session?" / "How did
  the session go?" (`RateSessionReminder`) while any completed, non-no-show
  session has no rating from that person (`sessionToRate`,
  `src/lib/rateReminder.ts`, tested). One session at a time, the most recent
  first, with how many more are waiting and a link to Sessions. The stars
  are in the card - it is the same `SessionFeedbackForm` - and there is
  **no dismiss**: it goes only when the session is rated. After sending, the
  thank-you stays on screen through the page's refresh and the next session
  is offered as a button, never swapped in under the person's thumb.
  `e2e/rate-reminder.spec.ts`.

- **The hospital's dashboard.** Home is one main card (`HospitalHomeCard`:
  where their referrals stand and *Refer a patient*; *Refer your first
  patient* for a new partner), the figures, then the updates. There are no
  quick actions: they were the menu again. An update is dated by when it
  happened; where the table records no time for it (assigned, registered) it
  shows none (`FeedItem.undated`), never the day the referral was sent. One
  word and one colour per state, on the badge, the chips and the updates
  (`partnerReferralStatusLabel`, `referralStatusTone`): waiting amber, moving
  blue, registered green, declined red, withdrawn grey. `converted` says
  **Registered**, never "Booked". Only a status
  somebody is in gets a chip, and on a phone the chips are one drop-down
  (`PagedList compactFilters`): seven of them filled four rows.
  Edit Profile is the list of closed rows the other two have. Specs REF-008 to
  REF-011. The Overview "Accepted" cell opens `/hospital/dashboard/referrals?show=accepted`.
  "Updated" is shown only where the table timestamps a change
  (`declined_at` / `withdrawn_at`); never invent one.

- **The patient side has one word per concept.** The clinician is always a
  **physiotherapist** (not therapist, physical therapy or "virtual"): sessions
  are video physiotherapy. The first screen is **Home** in every patient-facing
  label (the tab bar always said Home; the sidebar said Overview). The
  Health Profile screen is **My progress** in the sidebar, on the tab bar and
  as its page title (the route stays `/patient/dashboard/health-profile`).
  What the clinician offers is **Recommendations** (`/suggested`); what the
  patient has bought is **My programme** (`/packages`). The brand label is the
  clinic's own name from settings (`adminSettings.siteName`), never "Patient
  Panel". The strip's programme tile ("Programme sessions left") exists only
  for a patient who owns a programme. My programme's nav entry is hidden
  until there is one, but its URL still answers (the tutorial, an old
  bookmark), so with nothing owned it says so (`programme-empty`) instead of
  a title over a blank page. **An empty patient tab never sends anyone to
  another empty tab:** My programme and Recommendations share `EmptyTabCard`,
  whose one button is `emptyTabAction` (`src/lib/emptyTabAction.ts`) -- a
  recommendation only when one is waiting, else the session already booked,
  with its date, else the programme sessions they have already paid for
  (`leftToBook`; Sessions' booking buttons follow the same rule, so nobody is
  sent to pay for a session they own), else booking. Change a label here and change it in
  `src/lib/tutorial.ts` and `patientScenes.tsx` in the same commit; the
  therapist, hospital and admin dashboards keep their own words.
- **Under the headline, Home is the shortest way to the next booking.**
  `DashboardOverview` takes a `lead` (its own grid area, `.ov-lead`, full
  width under the headline and above the figures). The patient's is
  `PatientHomeLead`: **My programme** (the active programme with the most
  paid sessions left to book, its ring of done / total and "N paid sessions
  left to book", one tap to My programme where credits are scheduled; the
  feed under it repeats nothing about it, and speaks up only when several
  programmes have sessions left; home visits left in a programme get the same
  place, `visitsLeft`),
  **Same again?** (the care they last had, with the physiotherapist they had
  it with, opening `/book?from=dashboard&category=…&therapist=…` -- the
  therapist is a *request*, and the card says the clinic confirms who is
  free; a card built from a session still to come asks **Need another
  session?** in outline buttons and never says "last time"; so does any
  *Same again?* while a session is booked or waiting for payment, and it then
  sits under the progress card, so the booked session is the one main card).
  The greeting is the first name, and *Welcome back* only for somebody who
  has booked before (`patientGreeting`). **One main
  button at a time (owner-approved, Dec 2026):** with paid programme sessions
  still to book, "Same again?" is left out; there are no tiles, because the
  Book tab is always there; **Chat to book** is one quiet link under the
  card; and the recap card says *Not booked yet* rather than carrying its own
  way in.
  A patient with neither a programme nor a "Same again?" sees one booking
  card: **Book your first session** if they have never been seen, **Book your
  next session** if they have (`hasBeenSeen`: a completed session that was not
  a no-show), and none while a session is booked or waiting for payment
  (`hasUpcoming`: the quiet line is then *Need another session?* **Book
  another** or **Chat to book**) -- a long history whose service was retired must never be greeted
  as new. The choices are `pickHomeProgramme` and
  `pickSameAgain` (`src/lib/patientHomeCards.ts`): only single sessions are
  rebooked (programme sessions are already paid for and scheduled from My
  programme), never a no-show, a cancellation or a service the clinic has
  switched off, and a physiotherapist is only requested when they can be
  named. The headline card above it keeps the Join button, so a call that
  is due still comes first.
  **Same again?** has two buttons (owner-approved UX change, Dec 2026):
  **Same day and time** adds `&again=<last slot>`, and the wizard opens on
  the same weekday and hour, the first week it clears the lead time
  (`sameAgainSlot`, `src/lib/bookingSlots.ts`, tested), with the time already
  chosen - Continue, then pay. The roster check still runs and clears an hour
  nobody can take, so the patient picks another rather than requesting a
  closed one. **Another time** is the plain link.
  Guard: `e2e/dashboard-home-shortcuts.spec.ts` HS-001/HS-002.
- **Chat to book is the booking asked as a tap-only chat, and nothing more.**
  `/patient/dashboard/chat` (`ChatToBook`, data from
  `chatCareOptions`, `src/lib/chatToBook.ts`) asks what the patient needs
  help with (the Book hub's catalog, in its order), then video or a home
  visit (only where the clinic has a home-visit price for that care), then
  -- for video, when "Same again?" has a physiotherapist for that same care
  -- whether to ask for them again. **Pick a time** then opens the existing
  wizard for that mode with the answers filled in (`chatBookingHref`), so
  slots, lead time, prices, consent, the pincode check and payment are
  decided in one place. It is a sidebar entry after Book a Session; on a
  phone it is in More (the bar stays Home, Sessions, Book, My progress) and
  under Home's booking card. Guard: HS-003.
- **The therapist's Home lists today, in the clinic's day.** Under Next up,
  `TherapistToday` lists every non-cancelled session on today's date in
  Asia/Kolkata (`todaysSessions`, `src/lib/therapistToday.ts`), in time
  order, each with one word -- Done, No-show, Now, Next, Later, Awaiting
  clinic, or **Mark complete** for a past session nobody closed -- and a
  progress bar of the day. Rows open the patient's Health Profile; Join,
  Done and no-show stay on Next up and Sessions. The **Today** figure is the
  same list's length: it used to compare dates in the server's zone, so on a
  UTC host a 9 AM IST session counted as yesterday until 5:30 AM. Guard:
  `src/lib/therapistToday.test.ts`, HS-004.
- **What waits on a therapist is said once, in one "To do" card.**
  `TherapistJobs`, under Next up: session notes to write (one line, which
  opens Sessions on its **To write** tab, `?show=notes`), a recommendation
  the clinic turned down, and patients with no recommendation yet (each name
  opens that one session, `?session=<id>`; not while its own note is
  unwritten, because the recommendation is part of the note). The rules are
  in `src/lib/therapistJobs.ts`. With the card there, the feed below is news
  only and shows four rows, and no row in it asks for anything. A session
  counts as *to write* when it was completed with no note, or is confirmed
  and ended over half an hour ago. From `xl` the page is two columns (To do
  and Today beside onboarding, the rating under both); on a phone it is one, in that
  order. Guard: `therapistJobs.test.ts`, HS-012.
- **A therapist's session card has one job at a time.** Name and status,
  when, what for; then the one thing that can be done now (Join, Done, or the
  note); then Health Profile and the number. A line about when Join or Done
  opens is there only within half a day of the start, and while a note is
  still to write the rating waits behind *Rate this session*. The next
  session's card leads the list with the teal edge (`next-session`).
- **The therapist's page about a patient says the name once.** The title is the
  name, so the record's first card leads with what they came in with
  (`nameInTitle`), and the guided check has one door, the card at the top.
  Progress has none: a session that started days ago is not "in session".
  That door is **the page's one solid button**; every way to record something
  (an exam, a test, a goal, a falls check) is outlined, and stays so. An
  onboarded patient with nothing measured gets one line in the first card
  (`recordEmpty`, only when every read worked) instead of an unknown status,
  an unset phase, an unmarked bar and an unwritten summary; Pain Map and
  Progress are then a title and their buttons. The answers card leaves out an
  answer the first card already gives whole (`src/lib/saidAbove.ts`), and says
  what is unanswered in one line. Spec PC-002.
- **A new patient's page names what is empty once.** `chart-not-on-file` is
  one line; a section with nothing in it and nothing to do there is not drawn, and
  before onboarding the blank exam is folded (`chart-before-onboarding`). A
  read that failed says so and is never listed as "nothing on file".
- **Every dashboard tab opens with its answer.** Each patient and therapist
  tab starts with a `TabSummary` (`src/components/dashboard/`): the one
  question the tab exists for, answered in a line, with its one action and
  at most four small figures -- Sessions (with a session ahead there is no
  summary: that session's own card leads the list, marked *Your next session*
  (`next-session`), with a quiet *Book another*; with nothing ahead the card
  says so and the list opens on Past, and with nothing at all there is no
  list under it; an empty Cancelled tab is left out), Recommendations (what is waiting, only when something is), My
  programme (no summary: each programme's own card, `OwnedProgrammeCard`,
  leads with what is left and carries the one booking button, the most left
  first as on Home), Payments
  (the latest payment, and a count of refunds and failures only when there
  are some; under it one card of one-line receipts, `receiptRow` in
  `src/lib/receiptRow.ts`, each opening its details), My progress
  ("Am I getting better?" from the same series the charts draw, with the
  graph inside the same card so the question is asked once; home exercises,
  when there are any, come above it), the
  therapist's Sessions (the next session's own card; a summary only when
  nothing is ahead),
  Availability (hours a week, the next date that differs, time off),
  Earnings (**Your next pay**, the figure settling will send, with *Request
  payout* in the same card, the only place it is said; when they hold cash the
  line under it gives the working, `therapistPayLine`: earned, less the cash)
  and My Patients
  (onboarding, profiles not opened, active programmes). Long tabs add
  `JumpChips`, plain anchors to each section, except the patient's,
  the therapist's and the hospital's profile, a list of closed rows (`ProfileDetailsList`): each says what is on
  file (`src/lib/profileSummaries.ts`), opens to read, and shows fields only
  after **Edit**; a hash or a sidebar entry opens its row (`scrollToSection`); `.dash-content [id]` keeps a
  jumped-to section below the phone's sticky header. Everything the tab held
  before is still below, unchanged. Three rules hold the figures honest:
  **a count is made by the list's own rule** (`sessionsSummary` uses
  `sessionBucket`, so the card can never disagree with the list under it);
  **Payments shows counts, never totals** (a sum over part refunds and
  programme-covered sessions is the figure that disagrees with the list;
  the latest payment's amount is that one receipt's own); and **a trend
  needs two readings** and never alarms (`trendSentence`, `progressHeadline`
  in `src/lib/tabSummaries.ts`: a reading that went the wrong way is
  "Worth raising at your next session"). **Good news is made of the same
  figures, larger** (`progressWin`, `ProgressWinFigures`, the `win` tone): the
  first and latest reading side by side and one kind sentence, never a cause,
  and never while the status needs attention. A record with no pain or intake
  line reads it from the measure its Improving status was judged on
  (`improvingMeasure`), and claims nothing when a measure has two sides.
  Guard: `tabSummaries.test.ts`, `patientProgress.test.ts`, HS-005/HS-006/HS-010/HS-011,
  HPL-008.
- **Home puts the Join button where a patient looks for it.** The session card
  (`HomeSessionCard`, `#home-join`), the one place Home mentions the session,
  carries `JoinSessionButton size="hero"` for `joinSession`
  (`pickJoinSession`, `src/lib/joinHeadline.ts`): the soonest booked online
  session that has not closed yet - so it stays on the headline from the
  moment the session starts until its window ends, which `nextSession` (future
  sessions only) did not. Inside the window it is one full-width 56px teal
  **Join your video call** with the physiotherapist and the time (clinic zone)
  beneath; before it, *Your join button appears here at 5:45 pm* (with the day
  when it is not today); with the window open and no link, the same amber "no
  link yet" line as the card, large. **When the link becomes available is the
  server's rule and the window comes from Settings; this only decides what is
  drawn.** The session card's Join is the `large` size (48px, 16px text) and
  every join note and caption is at least 13px.
- **Patient text floor: 16px body, 14px secondary, nothing under 13px** on
  everything a patient reads (the booking wizard, session cards, the waiting
  screen, the pending-approval page). On the dashboard it is one place,
  `.dash-readable` (globals.css, set by the patient, therapist and hospital shells and the back office's layout): shared
  components keep `text-xs` for clinicians and read as 14px there, small print
  a shade darker, and dialogs opened from it follow (`data-overlay`,
  `OverlayPortal`). Never raise a size in a shared component for the patient's
  sake; HPL-008 measures the page. The phone tab bar and rail
  labels are 12px with wrapping allowed because six columns share 360px.
- **Back-office controls are easy to hit in one place too:** `.dash-tap`
  (globals.css, set by the back office's layout) gives a bare input 44px and a
  bare button 40px (44px on a touch screen). It sits in the base layer, so a
  height written on a control still wins; a square icon button writes its own.
- **A patient waiting on approval is not made to wait.** `/pending-approval`
  for a patient leads with **Book your first session** (`/book`; checkout opens
  the account, so booking is the quickest way in), says the wait in words
  (`approvalWaitPhrase`, `src/lib/clinicPromises.ts` - *usually within 1
  working day*, a default until a setting has a column), shows WhatsApp / call
  links only when Brand & Contact holds a real number (`contactLinks.ts`) plus
  the support email, and says "the clinic", never "an admin". Text is 16px.
  Get Started's patient card is split the same way: *New here? Book your first
  session* and *Signed up before? Sign in*.
- **The second-screen help is written for a patient with one device.** The video
  call stays on the phone and the companion screen can go on a second
  device, so `BiggerScreenHelp` (folded under the companion's live area on a
  phone) says *Open this on a laptop, tablet or TV and keep
  your video call on your phone. Only one device? That's fine - your
  physiotherapist will talk you through it.* (`SECOND_SCREEN_HELP`,
  `companionScreen.ts`), with a typed short link (`/screen`, a plain redirect
  to `/patient/dashboard/session`, `companionShortLink`) and a QR code of the
  same link. The QR is drawn in the browser from the page's own origin by
  `src/lib/qrCode.ts` - a dependency-free byte-mode encoder for versions 1-10
  (L/M), tested against the standard's worked Reed-Solomon example, its
  format and version words, and a decoder in the test; text that does not fit
  returns null and the QR is simply absent. The waiting screen adds *Keep your
  video call open.* `e2e/assessment-cockpit.spec.ts` AC-001 / AC-005b.
- **Notifications are read once by the layout and drawn by the shell: a
  bell on every screen, a pop-up once if asked for, and a Home banner only
  if asked for.** An admin sends one on Settings -> How the clinic runs ->
  Send a notification (the rows are `announcements`, with `announcement_receipts`
  and `announcement_recipients`; every judgement is in
  `src/lib/announcements.ts`). Each role's `dashboard/layout.tsx` mounts
  `DashboardExtrasGate`, which works out who is looking, reads what is live
  for that role with the service role (the same rule is also an RLS policy),
  and hands it down a context. `DashboardShell` draws `NotificationBell`
  twice -- in the phone top bar, and beside Refresh in the page header from
  `lg` up, one hidden by CSS -- `NotificationPopupHost` once, and
  `AnnouncementBar` on the dashboard's home only. What follows from that
  shape:
  - **Live is worked out from the clock, never stored.** `announcementStatus`
    reads `published_at` / `starts_at` / `ends_at` against now; nothing has
    to run for one to end, and the bell and banner re-check once a minute so
    an open tab drops it too. "End now" moves `ends_at` to this moment. The
    bell lists what is live (at most `ANNOUNCEMENT_INBOX_MAX`); an ended one
    leaves every inbox by itself.
  - **Two deliveries, one column.** `auto_open` on: the pop-up opens once,
    on whichever screen the person opens first (never over another dialog --
    the first-visit tutorial, the session-timeout warning), and closed it is
    under the bell already read, with a "Kept under the bell" note. Off: it
    only adds to the bell's count. **The Home banner is opt-in**
    (`show_banner`, off by default): the one-line strip on every other screen
    is gone, because the bell's count says the same without pushing a task
    down the page. A row from before the column existed keeps its banner.
  - **A whole role, or named people** (`recipient_mode`). A people notice is
    shown only to the people in `announcement_recipients`; the gate reads
    this person's rows there, and **if that read fails no people notice is
    shown at all** -- another patient's message on this dashboard is the
    failure that matters. The select policy on `announcements` says the same,
    so the two cannot disagree. Their roles are `audiences`, worked out by
    the save route from their profiles, never sent by the browser. The chip
    in the bell names who else got it: "Only you", "Everyone", "All
    patients".
  - **Read, dismissed and seen are per person** (`/api/announcements/receipt`,
    actions `read` -- one id, or `ids` for Mark all read -- `seen` and
    `dismiss`). Opening one, its pop-up showing, and dismissing all count as
    read; the bell counts the rest. The route re-derives the person and the
    role, refuses a receipt for a notice that is not live for that role or
    does not name them, and refuses "dismiss" for one the admin pinned -- in
    which case an older "dismissed" receipt is ignored too. An admin signed
    in as the person changes nothing: their visit must not read, dismiss or
    use up the person's pop-up. `notificationStore` keeps what was done in
    this tab (sessionStorage) so the two bells, the banner and the pop-up
    agree at once and the very next page does not bring a dismissed one
    back -- that is a bridge, never the record.
  - **A failed read shows nothing**, logged on the server. "We couldn't read
    your notifications" is not something to put in front of a patient, and
    a missing one costs nobody anything. A failed *receipt* read also shows
    nothing: without it a dismissed one would come back. A database without
    the notifications columns is read with the base columns, so nothing
    disappears before the schema is applied.
  - **A button leads to a screen that role can open, or to an https link.**
    The admin picks from `ANNOUNCEMENT_DESTINATIONS` per dashboard (the
    dashboards' own nav, minus the conditional entries); a free-typed in-app
    path is refused on purpose, since a patient path on a therapist's notice
    is a redirect to `/get-started`.
  - **The banner slot is a native scroll-snap row**, so a swipe is the
    browser's own gesture. It slides by itself only until somebody touches
    it, pauses on hover and focus, never starts under "reduce motion", and
    has a Pause button.
  - **Pictures are optional and uploaded through a route**
    (`/api/admin/announcements/upload-image`, into the public
    `catalog-images` bucket under `announcements/`). The form crops to 6:1
    (banner) or 4:3 (pop-up) in the browser before upload; with no banner
    picture the banner is the title on a brand strip.
  Guard: `e2e/announcements-notebook.spec.ts` ANN-001..007,
  `src/lib/announcements.test.ts`.
- **The notebook button is small, says what it is for, and never covers
  anything, words included.** It is a 44 x 52 closed notebook (50 x 60 from `lg`) in the
  bottom-right corner, above the phone's tab bar through
  `--app-bottom-inset`. Anything else that claims the bottom of the screen
  carries `data-notebook-avoid` -- every toast, the cookie card, the
  live-updates banner, the booking wizard's pinned Continue / Pay bars, the
  assessment's action bar -- and the button lifts to sit just above it, or
  tucks into the right edge when lifting would take half the screen
  (`placeNotebook`, `src/lib/notebookPlacement.ts`; re-measured on scroll,
  resize and DOM changes). **A new pinned bottom element adds the
  attribute.** It also tucks -- a strip of it showing at the edge (11px on a
  phone, 22px from `sm`, inside the page's side margin), still one tap, out
  again on hover or focus -- whenever, where it would sit, it would
  cover something the person can tap or read in the page scrolling under it:
  it probes a 3 x 3 grid over its (tilted) face with `elementsFromPoint` for a
  link, a button, a field, a line of text or a picture. It comes back out only
  once the page has been still for 0.7 seconds (`holdTuck`), so it does not
  pop in and out at every gap between cards. From `lg` up, for its first three visits and on
  hover or focus, a small tip beside it says *Use me for quick notes. A few words, short and
  to the point.*; the tip is left out of a visit where it would lie over
  something to tap or read; the button stays out while the tip is up, the tip goes on
  the first scroll or tap elsewhere (or after a few seconds, or its close
  button), and never shows again once the notebook has been opened. Never on
  a phone, where it lay over the page being read
  (`mr-notebook-hint-v1`, read in a mount effect). While tucked it carries
  `data-edge-tucked`, which tells the layout audit (`e2e/layout/layoutProbe.ts`)
  that sitting past the edge is the design, not an offscreen bug. Guard:
  `src/lib/notebookPlacement.test.ts`, NB-003, `e2e/layout-audit.spec.ts`.
- **The notebook teaches itself in three tips, the first time it opens.**
  `NotebookTour`: Write anything / Pages, like a real notebook / It saves
  itself, each ringing the real control it names (the page, the page
  buttons, the save line), never covering it -- on a phone the tip sits
  above or below, on a laptop on the free left-hand page. Skip, Next, Got
  it; remembered in this browser (`mr-notebook-tour-v1`, a per-person
  convenience), and the header's **?** replays it. Guard: NB-001.
- **The notebook is private to its owner, and that is enforced in three
  places.** Every patient, therapist and hospital dashboard carries a
  floating notebook (`NotebookLauncher` in `DashboardShell`, `NotebookDialog`
  loaded on first tap; `notebook_pages`, `src/lib/notebook.ts`). It is the
  person's own scratch space and deliberately **not** a clinical record --
  the patient diary (`patient_diary_entries`) is the opposite on every
  count, so the two share nothing but a word. The promise on its cover is
  "Only you can read this", kept by:
  1. **One RLS policy and no admin policy.** `notebook_pages_select_own` is
     the only policy on the table; every other table in the schema has an
     `is_admin()` read and this one must not.
  2. **`/api/notebook` filters every query by the session's own user id** --
     an id in the body only ever names a page within that person's pages --
     and nothing else in the app reads the table: no admin screen, no
     export, no therapist view.
  3. **An admin signed in as the person is refused** (403) and the button is
     not rendered for them: a session swap is otherwise indistinguishable
     from the owner.
  It is a notebook, not evidence: pages are edited and deleted freely, with
  no append-only guard, and deleting the account takes them with it. It
  saves itself a moment after the last keystroke (`NOTEBOOK_AUTOSAVE_MS`),
  before a page turn and before closing, retries a failed save by itself,
  and never re-reads a page from the server while it is open -- so nothing
  overwrites what is being typed. The opening cover is scenery, removed once
  it has turned, so nothing typed ever sits on a 3D-transformed face; under
  "reduce motion" there is no cover at all. Its colours are literal
  (`bg-[#fbf7ec]`), because a notebook is teal with cream pages whatever the
  theme. Guard: `e2e/announcements-notebook.spec.ts` NB-001 / NB-002,
  `src/lib/notebook.test.ts`.
- **A dashboard's reads start as soon as their inputs are known, and nothing
  in a dashboard layout waits for data.** Every round trip to the database
  is a few hundred milliseconds from a server that is not beside it, and the
  loaders were written top to bottom, so each read waited for the one above
  it whether it needed it or not: fifteen of them in a row was most of a
  five-second therapist dashboard, and the admin's eleven seconds. The rules
  that came out of fixing it:
  1. **Start a read where its inputs exist, await it where it is used.**
     `startEarly()` (`src/lib/startEarly.ts`) does both halves; each read
     keeps its own error handling at its await. A Supabase query is
     **lazy** -- built is not sent -- so a query "started early" by being
     assigned to a variable and awaited later is not started at all; the
     admin page had two of those, commented as early reads. Wrap it.
  2. **Reads that need the same inputs go in one `Promise.all`**, never a
     loop of awaits (the admin's storage check listed each patient's folder
     one after another; it now lists eight at a time).
  3. **A layout hands down promises, not answers.** `TutorialGate` and
     `DashboardExtrasGate` start their reads and pass the promise to the
     client (the tour opens when it answers; the banner and the notebook
     button resolve inside their own Suspense boundary), so the page and the
     loading frame are never held for them. The root layout reads the
     home-visit supply alongside the settings rather than after them.
  4. **The frame first.** Each dashboard's `loading.tsx` is the dashboard
     frame with the loader (`frontend.md`), streamed before the page's data.
     **Never above a page that answers 404.** A loading boundary streams
     every page under it, and a streamed page can no longer set its status:
     `notFound()` then renders the not-found page with a 200. So the
     therapist dashboard keeps its home loader in the `(home)` route group
     and one per screen, and the patient pages
     (`assessment/[patientId]`, `health-profile/[patientId]`) have none: a
     therapist with no link to the patient must get a real 404
     (`assessment-cockpit` AC-007, `neuro-exam` NE-004).
  Measured on the production build against staging from a distant server:
  patient 5.5s to 2.5s, therapist 5.5s to 2.2s, hospital 2.1s to 1.5s,
  admin 11s to 6.3s, and the loading frame within about a second on all of
  them. The admin page is still the slowest because it builds every screen
  of the back office on each load, so tab switches need no request.

- **Every profile page ends with "Your data", for all three roles.**
  `YourDataSection` (reads the person's open deletion request under RLS) draws
  `YourDataCard` on the patient, therapist and hospital profile pages:
  **Download PDF** (`GET /api/account/my-data`, a designed "Your data" PDF from
  `src/lib/personalDataPdf.ts`, filled per role by
  `personalDataExportServer.ts` -- a therapist's sessions and a hospital's
  referrals leave out other people's names) and **Ask to delete my account**
  (a dialog saying what is removed and what the law keeps, then
  `POST /api/account/deletion-request`). An open request shows its reference
  and status and, while still `open`, a "Take back my request" link. Staff
  viewing as the person are refused by both routes (403); a failed read of
  the request says "couldn't check" rather than offering a second request.
  Each section of the PDF that could not be read says so in the PDF, never as
  an empty table.
- **A therapist's Today counts a no-show apart from done.** `todayProgress`
  (`src/lib/therapistToday.ts`) fills the bar with what is settled
  (delivered or a no-show) and labels only delivered sessions as done:
  "0 of 1 done · 1 no-show" (`todayProgressLabel`, Home and Sessions). A
  no-show can be marked a quarter of an hour into the slot, and counting it
  as done had Home read "1 of 1 done" while that session's time was still
  running.
- **The therapist's payout banner says Paid, and only for two weeks.** It
  appears for a completed (paid) request the therapist has not dismissed and
  that was paid within `PAYOUT_NOTICE_DAYS` (14, `src/lib/payoutNotice.ts`):
  "Paid. Your payout request for ₹X (requested on D) was paid on D." It read
  "is being processed by admin" for a request already paid, and stayed until
  dismissed.
- **A feed item is dated by when it happened, and a future time is never
  "just now".** The patient and therapist feeds dated a booking by its slot
  time; for an upcoming session that is in the future, minutes-ago came out
  negative, and every booking read "just now" until its session had
  happened. A booking is dated by `created_at` now (a session waiting to be
  marked complete keeps its slot time -- that is what makes it overdue), and
  `feedTimeLabel` (`src/lib/feedTime.ts`) prints the date for any time more
  than a minute ahead.
- **Therapist Home's empty headline says what is true.** With no session in
  progress and none ahead, it said "No sessions booked yet" over a Today list
  full of sessions that had already happened. `therapistNoNextUpLine`
  (`src/lib/therapistNextUp.ts`): sessions to mark complete are counted, any
  other history reads "Nothing else booked for now", and "No sessions booked
  yet" is kept for a therapist with none.

- **Patient Home says each thing once, most urgent first.** Home used to put
  a "next step" card on top of the blocks it pointed at, so one session was
  on the screen four times and the card said "Go to the join button" days
  before there was one. The blocks are now the list, and
  `patientHomeBlocks` (`src/lib/patientNextStep.ts`, tested) orders them: a
  call whose join window is open, a session waiting for payment, the next
  session, a pay-later total, the get-ready list, an unfinished health
  profile. The first one that *asks* for something carries "Your next step"
  (`data-testid="patient-next-step"`, `data-step`); a session days away asks
  for nothing and carries none. Do not add a card that points at another
  card on the same screen, and do not bring back a "Next session" figure or
  a feed row for something a block already shows. Proposed times to answer
  live in the shell's own bar; booking lives in `PatientHomeLead`. Dates
  arrive formatted in the clinic's zone.
  `e2e/session-change-requests.spec.ts` SCR-009, `patient-upcoming-rule` PU-002.

- **A session status has one colour, everywhere.** `sessionStatusStyle.ts`
  (tested) is the only place that picks it: waiting is amber, confirmed teal,
  completed green, cancelled red, a no-show orange. A no-show used to share
  Completed's colour on the calendar, and Confirmed was purple on one screen
  and teal on the next.

- **Home is one list, and there is one count of it.** `buildTodo`
  (`adminHome.ts`, tested) puts every job this desk can clear in a single
  list, urgent first; `todoTotal` is what it adds up to, and the headline, the
  number beside Home in the menu and the phone's menu button all read that
  figure. The same work used to be counted seven ways (a headline, a "Needs
  you" figure, Most urgent, Queues, a feed pin, a red health line, a strip on
  every Money screen). So: no other section of the menu carries a mark (five
  of six once had a dot, which told nobody anything); at most three jobs say
  "Do first" (`DO_FIRST_LIMIT`), picked by `urgency`: 1 a patient about to go
  without their session, 2 somebody already kept waiting, 3 the rest. A late
  fourth job stays next in line and its sentence still says so; the figures under the list are sessions and balances,
  never jobs; Latest activity is history and pins nothing; and a new kind of
  waiting work is a new row in `inboxGroups`, never a card, strip or banner of
  its own. A patient mid-checkout is not a job and is not listed.

- **An announcement's picture is typed by its bytes, not by its label.**
  `/api/admin/announcements/upload-image` believed the type the browser
  declared, so HTML, an SVG or plain text labelled "image/png" was stored
  under that name at a public address. It now reads the file's first bytes
  (`sniffAnnouncementImageType`, `src/lib/announcements.ts`) and refuses
  anything that is not a JPEG, PNG or WebP, or whose label disagrees with its
  bytes, with the same "Please upload a JPG, PNG or WebP picture."; the
  stored type is the sniffed one. A patient's report was already typed this
  way (`clinical.md`). `e2e/bell-goodwill-edge-cases.spec.ts` NB-006.
- **What edge-case testing found holding on the bell.** A notice addressed to
  named people is invisible to everyone else (404 on a receipt), as is a
  draft, a notice for another role and a dismiss on one that stays until it
  ends; a link in a notice's text other than https, mailto or tel is dropped
  before storage (`safeHref`), an HTML string is refused (the text is a
  document, not markup), nesting is capped at six levels, mark-all-read is
  bounded and exact, and a duration over a year is refused. NB-004 and NB-005
  pin them. Two things are left as they are, on purpose: an inline link in a
  notice's text may be plain http (only the *button* must be https), and a
  document with a node type we do not know saves with an empty body rather
  than failing, since the editor cannot produce one.
- **The next session is one that is still to come.** `sessionsSummary`
  stops calling a session "next" 90 minutes after it began; it stays under
  Upcoming, and in To write up, until somebody marks it done.
- **A therapist with no weekly hours is told on Home** ("Set your working
  hours"): nobody can book them until they do. Not while on leave, and not
  when the hours could not be read.
