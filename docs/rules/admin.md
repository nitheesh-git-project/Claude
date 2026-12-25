# The admin back office

The six sections (the Morning Brief layout), scopes and levels, User Access, the Settings information architecture, System Health, the activity log, exports, and how a count links to its own rows.

**Mostly lives in:** src/lib/adminNav.ts · adminScope.ts · adminHome.ts · systemHealth.ts · activityLog.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **Settings' groups are titles, never shaped like what they title.** In
  the sidebar a group name ("Your website", "How the clinic runs") is a
  dark heading with a rule running to the edge, no hover; in the pill strip
  below `2xl` it is plain text between the pills with a divider before each
  new group. The old grey caps in the sidebar, and no group at all in the
  strip, read as more screens (owner's report).
- **A setting appears once, and says what it applies to.** Settings ->
  Programme & visit rules used to repeat "Default programme validity" and
  "Bulk scheduling limit" in the home-visit box under the programme ones
  (two settings each, read as one twice). Each now shows once under
  Programmes with a **Video sessions** row and a **Home visits** row
  (`NumberSetting`), and the home-visit box keeps only what is particular to
  a visit, named for it ("How far ahead a home visit must be booked", "Free
  cancellation window for a home visit").
- **What a scope is not shown, it is not sent.** The dashboard is one
  Server Component and every prop reaches the browser, rendered or not, so
  a `canSeeMoney &&` in a component hides nothing from someone who reads the
  page source. Strip the data in the page before the prop. Today -> Risk:
  a desk is sent only its own rules' signals, with names, sessions and
  reviews for those alone, its rules' wording without thresholds, and no
  flagged messages or contact reveals (Master Admin only; those reads do not
  run for anyone else). Sessions: a desk without Money gets rows through
  `moneyFor` (`src/lib/redactMoney.ts`). Schedule and All sessions keep what
  managing a session needs (amount paid and due, refund amount, travel fee,
  cash collected: the cancel dialog and the home-visit panel use them) and
  lose payouts, shares, list price, discounts and gateway refund ids.
  Delivery shows only counts and rates, so it gets no amount, cost or share.
  `e2e/admin-scoped-dashboard.spec.ts` S-010 reads an operations admin's
  page for both.
- **The admin dashboard's information architecture lives in
  `src/lib/adminNav.ts`** - six sections in the Morning Brief layout (Home,
  Sessions, People, Money, Prices & areas, Settings; URL keys `today`,
  `sessions`, `people`, `money`, `catalog`, `settings`), each with its own
  tabs. A tab that holds several old screens lists them as **chips**
  (`AdminTabDef.subs`, URL `&sub=`, screen key `section:tab/sub`); every chip
  is an old screen kept whole, so a merge never drops a control.
  **Access is per screen scope, not per menu position**: a tab or chip's
  `scope` (default: its section) is what `visibleTabs`/`visibleSubs` check,
  so Programmes (under Sessions) keeps the `programmes` grant and History
  (under Settings) keeps `logs` -- Master Admin only. API routes are
  untouched: they guard with the same `requireAdminScope` section as before.
  Every old address is in `LEGACY_SCREENS` and `adminScreenHref` resolves it
  for every call site; `adminNavScreens.test.ts` opens all 48 old addresses
  and checks each lands on its own screen. The sidebar, the URL
  (`?section=&tab=&sub=`), the content map in the dashboard page, and the scope
  check all read that one list, so adding a screen is one entry there plus
  one entry in the page's `screens` map. Tab state is written with the
  History API, never `router.push`: the dashboard is a single Server
  Component making ~40 queries, and a router navigation would re-run all of
  them to move between two already-rendered screens. The page also reads
  `?section=/?tab=` server-side and passes them to `AdminShell` as
  `initialSection`/`initialTab`, so a shared deep link server-renders that
  screen instead of painting Today first and jumping once the client effect
  runs. A screen that moved keeps its old link working through
  `LEGACY_SCREENS` (Sessions -> Recommendations and Catalog -> Purchases
  both land on Programmes), and the shell rewrites the address bar to where
  it lives now.
- **Programmes is its own section and its own scope.** A recommendation and
  the purchase it becomes are one programme (`programmes.md`), so the two
  screens that split it -- Sessions -> Recommendations, Catalog -> Purchases
  -- moved into one section: **All Programmes** (the pipeline, the list, the
  drawer) and **Recommendations** (the approval queue, `requiresManage`).
  `programmes` is a section key in `SECTION_ACCESS`: Master Admin,
  Operations and Clinical manage it (each held one or both halves before),
  Finance reads it -- the list and the money in it, never the decisions.
  The routes moved with it: the four care-plan routes (were `sessions`) and
  the purchase detail / reassign / extend / restore routes (were `catalog`)
  guard with `requireAdminScope("programmes")`, and their audit actions sit
  under `programmes` in `ACTION_DOMAIN`. A refund stays `money` on its own
  route, so the drawer shows *Refund what is left* to any desk that can
  open Money -- including Finance, which cannot open the purchase modal.
  Amounts, discounts and refunds are filled only for a Money desk by the
  loader itself, so they never reach the page props of one that cannot.
- **Every session and every person has a timestamped history, built from
  what is already recorded rather than a new event table.** The session
  drawer's "Session history" and the "Activity log" on a patient's or
  therapist's profile (and **View activity** on a hospital's card under
  People -> Hospitals) read `/api/admin/timeline` (`sessions` scope for a
  session, `people` for a person), which `src/lib/activityTimelineServer.ts`
  assembles from the appointment row's own timestamps,
  `appointment_reassignment_log`, `admin_activity_log` (labelled with
  `ADMIN_ACTIVITY_LABELS`), payments, payment failures, refund attempts,
  session notes, pain assessments, care plans, profile change requests,
  documents, checkout payment tries and referrals. Shaping and filtering
  (what happened, who did it -- patient, therapist, hospital, admin or
  system -- a date range, free text) are `src/lib/activityTimeline.ts`,
  unit-tested; every date shows in the clinic's zone. Past history is there
  from day one; a read that fails is "couldn't load", never a shorter
  history. An admin assignment, written to both logs, is shown once. It
  replaced the drawer's reassignment-only history and the dashboard query
  that fed it. A new kind of action needs a line here only if it leaves a
  row nothing above reads.
- **People -> Requests -> Signed up, didn't pay is a list of leads, never approvals.** It
  reads `abandoned_booking_accounts()` (service role only): patients who
  signed up inside a booking wizard and have not paid, so their account is
  locked (`booking.md`). Each card names the contact details, the session
  they wanted, tries used of `payment_tries_before_access`, and the date
  `purge_abandoned_booking_accounts` (the maintenance sweep) removes the
  account if it stays unpaid -- `abandoned_booking_account_days` after
  signup, both set under Settings -> How the clinic runs -> Booking rules. **The same ids are
  filtered out of Home -> Approvals**: nobody reviews these accounts, and
  approving one would hand a dashboard to somebody who has not paid. A
  failed read is said ("couldn't be loaded") and leaves the approvals queue
  unfiltered rather than empty. Read-only on purpose. The purge deletes only
  accounts carrying the wizard's `signup_source: 'booking'` signup
  metadata, older than the window, below the try limit, with no payment,
  purchase, or session past an unpaid `requested` draft -- a
  `/patient/register` signup is never touched.
- **A scope that could not be read is refused, never promoted, and a
  screen outside the scope never leaves the server.** `resolveAdminScope`
  answers the guard: a real value passes, a failed read or an unknown value
  is `unavailable` (the retry page, a 403 from `requireAdminScope`), and the
  one exception is an unknown-column error, because on a database without
  `admin_scope` no limited admin can exist. `parseAdminScope` (unknown reads
  as `full`) is for *displaying* another admin's row only. The dashboard
  page then filters its `screens` and `badges` maps through
  `visibleScreenKeys` before handing them to `AdminShell`: hiding a screen
  in the client is presentation, and everything passed as a prop is in the
  RSC payload a Finance desk can read.
- **No password is issued, stored or shown - an admin hands over a
  one-time link.** Creating or resetting any account (the four
  `reset-*-password` routes, `/api/admin/create-account`,
  `/api/admin/onboard-hospital`) gives the account a password nobody knows
  (`unknowablePassword`) and returns a one-time Supabase recovery link
  (`issueSetPasswordLink`, `src/lib/accessLink.ts`) as a path to
  `/reset-password?token_hash=...`, which that page verifies with
  `verifyOtp`. The admin copies it from `SignInLinkResult` and sends it;
  the person sets their own password. Nothing readable is written to the
  `*_admin_notes` tables (the plaintext earlier versions kept there is
  cleared by `schema.sql`), so a lost link costs nothing - the person's
  page or row issues another, and a reset still locks out the old password
  at once. This replaced keeping the generated plaintext for up to 14 days
  so it could be read back: a working credential for every recent account,
  one service-role leak - or one look at the screen - away. The link is
  never written to the activity log. Its lifetime is Supabase's email OTP
  expiry (Authentication settings); raise it there if a day is needed.
  A password a person chose is a bcrypt hash and can never be shown.
- **User Access is where the access model is read, and it is derived.** Each
  colleague is a name and a level; suspend, a new sign-in link and delete wait
  behind *Manage* on the row, and your own row has none.
  Settings → Who gets in → User access is one screen doing what two half-screens did: the
  back-office directory (who can sign in, at what level, and whether they
  still can) and the **matrix** - rows are the jobs people describe, columns
  are the four desks, cells come out of `ADMIN_CAPABILITY_GROUPS` +
  `sectionAccess` in `adminScope.ts`. Nothing in the product said what a
  scope *meant* before it: an owner deciding whether to hire somebody into
  Operations could read four one-line blurbs, or read the source.
  Three rules hold it.
  1. **The matrix is derived, never a second list of permissions.** Every
     cell is answered by the module the routes enforce with, so the screen
     cannot claim an access nobody has. A hand-maintained copy goes stale the
     first time a scope changes, and then the screen showing it is lying
     about the one thing it exists to explain. Add a capability row only when
     the grid already decides its answer; a capability needing its own rule
     wants the rule in the grid.
  2. **The cells are not checkboxes.** A tick that does not change a route is
     a lie, and making them real means a per-capability check at 119 routes -
     the fine-grained matrix whose failure mode is one route quietly falling
     through a gap in it, which is what coarse scopes exist to avoid.
     Changing what a desk reaches is a code change, reviewed.
  3. **Deleting a person never deletes their records.** An account with
     history is deleted *with its records kept*: the confirmation lists every
     money row first (`readAccountMoneyRecords`), a reason from
     `DELETE_REASONS` is required (Other needs a note), and
     `admin_mark_account_deleted()` writes the append-only `account_deletions`
     row, clears the profile's email and phone and signs it out; the route then
     moves the login to a `@deleted.invalid` placeholder and bans it, so the
     real address can sign up again. The profile stays as the name every money
     row points at, tagged **Deleted user** with an (i) showing the reason, the
     note, who and when (`DeletedUserTag`, on the People lists and profiles).
     If the login step fails after the mark, pressing Delete again finishes
     it. **A tombstone is not for ever**: once nothing refers to it any more
     (its records were cleaned up since), Delete removes it for good like any
     empty account -- before, every later delete re-marked it and it never
     left User access (AD-DEL-005). A tombstone is also not a Master Admin:
     the last-full-admin guard counts only `deleted_at is null`. The
     paragraph below is the outright delete, which still only succeeds with
     no history at all.
  4. **Suspending is not deleting, and delete is the narrow case.**
     `/api/admin/delete-account` exists on all four roles' screens, and it is
     a delete that can only ever succeed on an account with **no history at
     all** -- the typo'd email, the duplicate, the one created against the
     wrong person. That is not a policy: thirty-five tables carry a foreign
     key to `profiles(id)` with no ON DELETE behaviour, so Postgres refuses
     outright for an account that has booked, paid, been paid, been treated
     or acted in the back office, and deleting one "properly" would mean
     deleting the money and the clinical record with it. So the route counts
     what points at the row first, groups it the way a person describes it
     (`src/lib/accountDeletion.ts` -- six groups, not fifty columns), and
     refuses with the counts named and **suspension offered beside them**,
     the same shape `describeCategoryBlockers` uses. Four rules:
     it is `full` scope only, checked directly rather than through
     `requireAdminScope("people")`, because every desk that manages People
     can already suspend and this one is irreversible; it carries suspension's
     own two guards, never yourself and never the last Master Admin who can
     still sign in; the audit row is written **before** the delete, since
     afterwards there is no row left to name and a failed attempt is worth
     recording on the one action with no undo; and it re-reads the profile
     afterwards, because GoTrue reporting success is not the same as the row
     being gone -- "removed nothing" and "removed it" must stay
     distinguishable. The counted groups are for the human; the database is
     still the authority, and a foreign key the probes do not cover produces
     `ACCOUNT_DELETE_REFUSED` rather than a Postgres string.
  3b. **What blocks a delete is asked of the database, never listed.** The
     route kept a hand-written list of the columns to count, and it drifted:
     35 foreign keys into `profiles(id)` carry no ON DELETE behaviour and the
     list named 13 of them. For the other 22 the screen offered a delete, the
     database refused, and the admin met `ACCOUNT_DELETE_REFUSED` -- a
     sentence apologising for a list being out of date.
     `account_blocking_references(uuid)` reads `pg_constraint` for every
     single-column FK into `profiles` whose delete action is NO ACTION or
     RESTRICT and counts the rows each holds, so a table added tomorrow is
     counted the day it arrives. The route keeps a table -> group map for the
     six words a person reads; that is **wording only**, and an unmapped
     table still counts and still blocks -- it lands in `other` rather than
     being folded into the nearest group, because "2 back-office actions"
     about a clinical table sends an admin to the wrong screen. Cascading and
     set-null references are deliberately not counted: they do not refuse.
     A read that fails is a **503**, never "nothing is in the way" -- the
     rule in `CLAUDE.md` ("a check that could not be run is not a check that
     came back negative"), applied to the one action with no undo.
     **It counts `auth.users` as well as `public.profiles`, because that is the
     row the delete actually removes.** Asking about `profiles` alone was the
     same drift one table over: the delete goes through GoTrue, so a foreign key
     into `auth.users` refuses it while the screen reports nothing in the way --
     chiefly `storage.objects.owner`, which every account that has uploaded an
     avatar carries. So the screen offered the delete, the database refused, and
     the admin met "The database refused to delete that account and did not say
     why", which is the sentence this function exists to prevent. `confrelid in
     ('public.profiles'::regclass, 'auth.users'::regclass)` and the label is
     **schema-qualified**, so `storage.objects` is distinguishable from a
     `public` table of the same name. Uploaded files get their own `files` group
     rather than landing in `other`: they are the expected hit and they are
     clearable, and "2 other records" sends an admin to no screen at all.
     This is also exactly why `e2e/admin-account-delete.spec.ts` kept passing --
     its fixtures are minted through the API and never upload anything.
     3b-i. **And the delete itself names what refused.**
     `admin_delete_account(uuid)` (`security definer`, three revokes) removes
     the `auth.users` row as the function's owner and, on
     `foreign_key_violation`, returns the offending **table and constraint** out
     of `GET STACKED DIAGNOSTICS` instead of GoTrue's empty 500. That is what
     makes the fix independent of the diagnosis above being complete: whatever
     refuses, the admin is told which table it was, and a foreign key nobody
     thought to count is a sentence rather than an apology. The route's two
     `ACCOUNT_DELETE_REFUSED` exits stay as the last resort, and the silent
     post-delete re-read logs now. A missing function (`PGRST202` / `42883`) is
     answered with "re-apply `schema.sql`", since that is the one cause.
  3c. **And the guard that counts Master Admins runs as its owner.**
     `profiles_keep_one_master_admin` had no `security definer`, so it ran as
     whoever issued the statement. Every writer in this app uses the
     service-role client, so it was correct everywhere except the one caller
     that is not this app: `auth.admin.deleteUser` executes as GoTrue's
     `supabase_auth_admin`, which has **no SELECT on public.profiles**.
     Deleting the auth user cascades into profiles, the AFTER-DELETE trigger
     fires as that role, its `select count(*) from profiles` is refused, and
     the refusal aborts the cascade -- so GoTrue answered 500 with an empty
     body and **no admin account could ever be deleted**, from any screen,
     however empty. A patient or therapist was unaffected, because the guard
     returns at `touched` when the statement removed no Master Admin and so
     never reads the unreadable table -- which is exactly what made it look
     like a data problem. It is `security definer` now; granting GoTrue
     SELECT on the whole of profiles to satisfy one count would have been the
     wider fix. It takes no revokes, per `check-function-grants.mjs`: a
     trigger function cannot be called by name, so an EXECUTE grant on one is
     not reachable. `e2e/admin-account-delete.spec.ts` is the guard, and its
     negative control is worth keeping in mind -- re-introducing either blind
     spot reproduces the reported sentence verbatim.
  4. **Suspending is not deleting.** `/api/admin/set-admin-active` mirrors
     `set-admin-scope`'s two guards (not yourself, not the last Master Admin
     who can still sign in) and flips `profiles.active`, which `getAdminUser`
     and the proxy already refused on - the enforcement existed and the
     control did not, so closing the door on somebody who left needed
     database access. The account stays because the admin's id is on every
     audit row they ever wrote.
  `src/lib/adminScope.test.ts` holds the grid's invariants - every pair has a
  level, manage never outruns open, every section has a capability group, and
  every group has at least one read-only row, without which a group cannot
  show the difference between `view` and `none`.
- **Settings is three short tabs, and one list of what is rarely opened.**
  *Your website*, *How the clinic runs* and *Who gets in* hold the eight
  screens an owner changes, as chips. The ten nobody opens in a normal week
  (System health, the log, Emails, WhatsApp, Cookie consent, Health Profile
  layout, Advanced, Developer messages, Archive & clear, Signed in as) are
  one tab, *Rarely used*: `menu: true` in `adminNav.ts`, which the shell draws
  as a list under short headings (`ScreenMenu`), each row saying what it is
  for and whether it needs somebody. A new settings screen goes in that list
  unless an owner will open it most months; if something there can break, it also
  gets a Home to-do (System health has one), because nobody looks in the list. The log keeps its
  `logs` scope there. Old addresses open the same screens (`LEGACY_SUBS`).
- **No two screens share a name.** *Programmes* is where programmes are
  worked; the settings for them are *Programme & visit rules*. A test in
  `adminNavScreens.test.ts` fails on a repeat.
- **What moved between Settings screens, and why.**
  Two screens moved, both because the label on the door
  was wrong about what was inside. **Sign-in & Security** (was *Account
  Security*, one button to email yourself a reset) now also carries the idle
  timeout and the sign-out banner, which sat on Booking Rules under a heading
  promising "when a patient may book, cancel, and join a video session".
  **Advanced** is the technical shelf: `entitlement_ledger_authoritative`
  alone, taken off Programme & visit rules where it sat between two rules
  about how a programme is sold. A switch belongs there when the clinic's own
  judgement cannot answer it *and* it is about how the app works inside rather
  than what it sells -- the test the ledger switch fails on both counts
  elsewhere, since its own help text sends the reader to System Health.
  Settings is `full` scope only, so Advanced needs no further gate.
  **Cookie consent is a read-only screen under *Rarely used*.** It counts
  what visitors chose in the public site's cookie pop-up (`cookie_consents`,
  written by `/api/consent`) over 7, 30 or 90 days -- accepted all, rejected
  all (and "closed it"), chose their own, analytics and marketing allowed --
  and lists the latest 50 choices. It is self-fetching
  (`CookieConsentStats` -> `GET /api/admin/cookie-consents`,
  `requireAdminScope("settings")`), shows whether a visitor was signed in but
  never who, and a failed read says so with a retry rather than showing zeros,
  which would read as "nobody has chosen anything". The summary stops at the
  newest 20,000 rows and says so when it does.
  **Developer messages is the one screen under Settings that is not about the
  clinic.** It is the developer's own inbox -- messages left through the
  "Contact me" link in the footer's credit line (`/developer/lets-talk` ->
  `/api/developer/reachout` -> `dev_reachouts`) -- plus the two switches that
  publish that page. It sits after Advanced so *Technical* stays one adjacent
  run, and it is `settings` scope on every layer, deliberately **not** the
  `people` scope the clinic's own lead pipelines use: a scoped admin must not
  receive a stranger's name, email and number, so the dashboard reads the
  table only when `scopeCanOpen(viewerScope, "settings")` and
  `/api/admin/update-dev-reachout` (status), `/api/admin/dev-reachout-note`
  (add / edit / delete a note) and `/api/admin/delete-dev-reachout` are
  `requireAdminScope("settings")`. **Deleting a message needs a reason**
  (`DEV_REACHOUT_DELETE_REASONS`; Other needs a note): the message and its
  notes go, and the `dev_reachout.delete` log row keeps who, why and the
  sender's name and email (never the message) - DEV-005. Notes are
  a dated thread, one `dev_reachout_notes` row each, oldest first, with author
  and an `edited_at` that stays null until a note changes; the old single
  `dev_reachouts.admin_note` was carried into it and is no longer read. The
  notes are a second read, so a failed one shows "could not be loaded", never
  an empty thread that invites a duplicate. Three
  rules are easy to undo. **The credit switch asks on BOTH directions** and
  saves nothing until the dialog is confirmed -- cancelling leaves the switch
  where it was -- because turning it off closes `/developer` for every
  visitor and turning it on opens it; the dialog is awaited *before* the
  transition, never inside it. **The published email defaults to blank and
  nothing is committed**: the owner types it into the card, and while it is
  blank the "Prefer email?" row is hidden and the form still works (blank is
  the one email value `update-setting` accepts, since it is how an address is
  taken back down). And **the audit log never carries the note's text** --
  `dev_reachout.add_note` / `edit_note` record only `noteLength` (and
  `delete_note` only the note's id); a note is free text
  about a person. `dev_reachouts` is in `ADMIN_REALTIME_TABLES`, so a new
  message arrives without a reload. Both tables and both `dev_contact_*`
  settings survive the debug data reset (see `ops-security.md`).
  **A settings screen is a list of closed rows, one per question an owner
  has, each saying today's answer.** `Fold` (`src/components/admin/Fold.tsx`,
  a native `<details>`) takes a plain title ("When a patient can book") and a
  `now` line ("From 12 hours to 15 days ahead"), so most visits end without
  opening anything. Inside, `SettingRows` (`SettingRows.tsx`) draws the boxes
  as one list with **one Save**, off until something changed, and
  `SettingSwitch` is a switch that saves itself. Do not add a card with its
  own heading, paragraph and Save: add a row. A row carries one line of help;
  how it works inside belongs here. The box keeps its `label` (its spoken
  name) when the title is reworded, because the specs find it by that. Fold
  ids are prefixed per screen (`booking-`, `prog-`, `public-`, `clinical-`,
  `access-`) because the shell keeps every opened screen mounted; a spec
  opens one with `openFold` (`e2e/foldHelpers.ts`).
  **Two settings can be set into a combination where one does nothing, and
  the screen says so.** The join control reads the Session Completed cutoff
  before the join window (`JoinSessionButton`: `completed` wins over
  `isJoinable`), so a cutoff at or below the after-window makes the grace
  period unreachable. Booking rules -> *Joining the video call* shows an amber line, computed off the
  typed values rather than the saved ones so it appears while the owner is
  still deciding. Stated, never refused: both numbers are legitimate alone,
  and which one they meant to move is theirs.

- **A settings screen says what it is and gives an example.** `AdminTabDef`
  carries an optional `blurb` and `example`, and `AdminShell` prints them
  under the page heading in place of the section's own line. Every Settings
  screen has both, because a section blurb cannot do this job: eight screens
  all sat under "How the product behaves", so the header explained nothing
  on the section people open least often and therefore remember least well,
  and a label alone ("Brand & Contact", "System Health") names a category
  rather than an action. The blurb is what the screen is, in a clinic
  owner's words -- no jargon, no column names, no feature names; if a
  sentence needs one, the screen is doing too many things and wants
  splitting. The example is one concrete thing you would come here to do,
  which is the half that makes an unfamiliar screen usable.
  **Every Money screen carries both too**, for a sharper version of the same
  reason: five screens named with abstract nouns ("Summary", "Breakdown",
  "Costs") make an owner open three of them to find the one answering the
  question they arrived with. The worst case of that was a dead end rather
  than a detour -- promo codes rendered on Money -> Overview while Settings ->
  Offers, the README and the QA plan all said Prices & areas -> Offers & codes, so following
  that note landed on a screen with no promo codes anywhere on it. A campaign
  belongs beside the figure it costs (*Discounts given*), which is where it
  is now.
  **Booking Rules was that "too many things" case**, and splitting it is
  what the field was added alongside. It had grown six unrelated stacks with
  no heading between them -- when a single session may be booked, cancelled
  and joined; the two acquisition discounts; the recommendation rules; the
  programme rules; the nine home-visit settings -- so an owner opening it to
  change a refund window scrolled past the discount that decides what every
  new patient pays. It is three screens now: **Booking Rules** (one video
  session), **Offers & Discounts** (money off, to win a patient), and
  **Programme & visit rules** (more than one appointment, arranged in
  advance). Offers carries a note saying where promo codes and goodwill
  live, because "where did the promo screen go" is the question a split
  otherwise creates.
- **System Health is thirteen checks in one shape, and every unhealthy one
  says how to fix it.** They are, in the order the screen draws them:
  **Payment confirmations**, **Google Connection**, **Session Links**,
  **Waiting Room**, **Session and money records**, **Public doors**, **Partner
  attribution**, **Settlement record**, **Refunds**, **Patient files**,
  **Pay Later**, **Activity log**, **Checkout speed** - the `HealthCheckId` union in `src/lib/systemHealth.ts` is
  the list. Do **not** number them by ordinal in prose: four passages here
  and in `CLAUDE.md` said "the sixth check", "the seventh", "the ninth",
  "the tenth", and every one of them was wrong within two additions, because
  a check added in the middle renumbers the rest silently. Name the check. **The page builds
  the list once (`systemHealthChecks`) and hands it to the screen**: the screen
  used to build its own from seven of the thirteen inputs, so Home counted a
  refunds or pay-later warning that had no card to land on. What needs
  somebody is drawn first; the rest sit in one closed row, *The other checks*.
  The screen reports rather than sets, so it is not an
  `AdminFeatureControlTab` view -- `src/lib/systemHealth.ts` decides each
  check's status, its one-line headline, the numbered steps that fix it, and
  the *what this watches* / *for example* pair behind its (i) button, and
  `AdminSystemHealthTab` draws what that module returns. It replaced five
  panels that each explained a subsystem in its own words and its own layout:
  an owner had to read all of them to learn nothing was wrong, and the one
  sentence naming the fix was buried mid-paragraph. Four rules hold it:
  1. **A status is a word as well as a colour** (`Healthy`, `Needs a look`,
     `Needs you now`, `Not set up`, `Not checked`), and **`off` and
     `unknown` are not faults**. An owner who never wired Google up has not
     got a problem, and painting that red is how red stops meaning anything
     -- `needsPerson()` is the one test for "this is asking for somebody".
  2. **Anything not healthy carries steps the owner can follow alone.** A
     red card with no way out is the screen this replaced. `systemHealth.test.ts`
     asserts it over every check.
  3. **The teaching text lives behind the (i), never on the card.** It is
     what somebody needs the first time they open the screen and never
     again; inline, it is the wall of text that made the old one unreadable.
  4. **The sidebar badge counts checks, not rows**, so it equals the verdict
     strip's own count and its chips. Counting rows badged **0** for the two
     failures with no rows behind them -- a missing `RAZORPAY_WEBHOOK_SECRET`
     (money arriving against unpaid bookings) and a dead Google credential.
  5. **What needs a person leaves the screen, as one row on Home.**
     `healthTodoItem` (`adminHome.ts`) turns the checks asking for somebody
     into one line of the To-do list, naming them, red when one is broken: the
     two worst failures are invisible from every other screen, and nobody
     opens System Health until they already suspect trouble. A check whose own
     rows are on the list already (sessions with no link, unmatched payments,
     what trusted patients owe) is left out, so nothing is counted twice.
  6. **A cached answer prints its own age.** Every check but Google is
     computed at render; the Google probe is held ten minutes on success and
     one on failure, so it passes `googleConnectionCheckedAt()` and the card
     says "Checked 4 minutes ago". The relative time is rendered after mount,
     never on the server -- "4 minutes ago" computed server-side is already
     wrong in the browser, and rendering it in both is a hydration mismatch.
  A twelfth check is an entry in that module plus, if it has rows, a card
  body in the tab -- never a new panel with its own shape. The two fix
  buttons render only under `scopeCanManage(scope, "settings")`, matching the
  routes.
  **Refunds watches the one direction of money that had
  nothing watching it.** Every gateway refund claims its local row first and
  calls Razorpay second, deliberately, so a refusal leaves no trace claiming
  money went back -- but the opposite failure, Razorpay accepting the refund
  and the write recording it failing, left the money gone, `refund_id` null,
  and the session indistinguishable from one that was claimed and never sent.
  All four refund writers had that window and in all four the only thing that
  noticed was a `console.error`. `refund_attempt_health()` asks the two
  questions `refund_attempts` makes askable, and they are different: a refund
  sent to the gateway whose answer was never recorded, and a refund the
  gateway accepted whose own session or purchase carries no id. Both red;
  both reported and never repaired, since no screen here can know whether
  Razorpay took the money. Its window (`REFUND_STUCK_AFTER_MINUTES`, 10)
  exists because a row is legitimately unresolved for the length of one
  gateway call, and counting every one would put a red light on a working
  clinic. See the refund-record rule below.
  **Patient files is the one reconciliation whose
  subject is a medical record.** `patient_medical_documents` holds metadata
  only, so the row and the file in the private `medical-reports` bucket can
  come apart in either direction and nothing looked. They are not the same
  finding: a **record with no file** is red, because it is on the patient's
  own health profile and the view route mints a signed URL for something that
  is not there -- the *patient* meets it; a **file with no record** is amber,
  since nothing is broken for anybody but a scan the patient believes they
  deleted is still stored. It **lists and never deletes**
  (`docs/DATA-POLICY.md` §5, and the steps say so out loud, because the
  obvious reading of an orphan list is "tidy it up"): a sweep that removes a
  file it could not find a row for is one bad query away from deleting a
  patient's scan. A walk that hits its own cap reports *"only part of the file
  store was checked"* rather than a clean bucket it did not earn, and one
  unreadable folder makes the whole answer null rather than an undercount. It
  found two orphans on its first run, and the cause is the ordinary one before
  launch: **the debug reset truncates that table and cannot reach Storage**,
  so every reset since uploads shipped has left its files behind. A `TRUNCATE`
  cannot delete an object in a bucket, so that is a consequence to state
  rather than a bug to fix -- which is what the check's own steps do.
  **The sixth is Public doors, and it watches the limiter rather than a
  backlog.** `enforceRateLimit` allows a request it cannot attribute, which
  is correct and is silent: there is no 429, no log line and no counter row
  to notice the absence by, so a deployment whose host does not forward the
  visitor's address has every public cap switched off and nothing anywhere
  says so. `rateLimitIdentifierStats()` counts what this server has actually
  seen and the check states it. Three things about it are load-bearing:
  1. **The failure that matters is not the one you would test for.** Next
     fills `x-forwarded-for` in from the socket, so a request arriving
     through a proxy that does not pass the original address still carries an
     identifier -- the proxy's. Every visitor then shares one allowance,
     thirty of them exhaust it and the thirty-first is refused for something
     somebody else did, and from the inside that looks exactly like a working
     limiter. So the check reports "every visitor is arriving as the same
     person" as its own state, above a floor of `MIN_SAMENESS_OBSERVATIONS`
     requests because below that it is just a quiet server.
  2. **It is `off`, not `broken`, when nobody can be told apart.** Nothing is
     failing: the app is doing what it was told, and the fix is one setting
     on the host. Red here is how red stops meaning anything.
  3. **The counter hangs off `globalThis`, and that is not a style choice.**
     Next bundles the App Router per entry, so a module imported by both a
     route handler and a page can exist twice in one process. Written as a
     plain module variable the route incremented one copy and the dashboard
     read the other, which never left zero -- the screen said "nothing has
     used a capped page yet" after fifteen requests that had. It holds the
     verdict and never an address: an IP belongs to a visitor, so only
     "one caller or more than one" is kept.
- **A count links to the rows it counted, never to the whole table.** A
  Today figure or queue row that opened an unfiltered list made the reader
  redo the filtering by hand and, worse, made the number look wrong.
  `adminScreenHref(section, tab, view)` adds a third, optional `?view=`
  preset, and the target screen applies it to its own filters on arrival:
  `AdminAllSessionsTab` knows `unassigned`, `awaiting_payment`, `today`,
  `cancelled`, `no_show`, `completed`, `home_visit` and `unpaid`; `PayPeopleTab` knows `owed`,
  `requested` and `cash`. Three rules keep it honest. It is **one-shot**:
  `AdminShell.navigate()` deletes `view` on the next tab change, so a preset
  never becomes a filter an admin cannot find the source of, and a repeat
  tap on the same row re-applies it. It **clears the screen's other filters
  first**, since a remembered therapist or date range would hide rows the
  count included - the same "list disagrees with the number" bug in a
  subtler form. And it is applied **during render** (read via
  `useSearchParams`, not at mount): an opened screen stays mounted behind
  `hidden`, so there may be no mount to hang it on when an admin already on
  the dashboard taps a figure, and an effect would paint the unfiltered table
  first. An unknown preset falls through to cleared filters, so a stale
  link shows everything rather than nothing.
- **"Sessions with no therapist" is committed sessions only.** It counted
  every unassigned row that was not cancelled, and the online wizard creates
  its booking on the first Pay tap -- so every abandoned checkout sat in the
  admin's assign queue looking like work, and assigning one held a
  therapist's hour for a session nobody had paid for. `needsTherapist` /
  `awaitsPatientPayment` (`src/lib/sessionAssignQueue.ts`) split them: an
  online, prepaid, unpaid, unassigned session not drawn from a purchase is
  **awaiting payment** -- its own non-urgent inbox row ("Waiting on the
  patient's payment", `?view=awaiting_payment`), an **Awaiting payment**
  chip instead of **Tap to assign** on All Sessions and the Schedule panel,
  and a "Waiting on payment" status option. Paid, on terms, purchase-drawn
  and home-visit sessions (cash at the door is a commitment) stay in the
  queue. A paid single consultation assigns itself when the roster has one
  answer (`roster.md`), so the queue is what that could not place -- plus
  **every programme session**, which never assigns itself
  (`programmes.md`): booked from credits, an accepted suggestion, or a visit
  on a home-visit programme. Those carry their programme's therapist
  pre-picked (`programmeTherapistFor`, built on the page from the purchase
  rows and the roster it already loads -- no new table, so nothing new for
  `ADMIN_REALTIME_TABLES`): the row chip reads "Tap to assign · <name>" (or
  "<name> not free"), the drawer leads with **Assign <name>** above the
  ordinary picker, and the Assign forms pre-select them as "Programme
  therapist". An admin can still open and assign an unpaid one; it just is
  not presented as work.
- **The assign list says who is free.** `freeTherapists` on the page runs
  `assignabilityFromRoster` for every upcoming session with nobody on it;
  the picker (`TherapistOptions`) groups **Free at this time** above **Not
  free at this time** and starts on the programme's or requested therapist
  when free, else the only one free, else nobody: never the first name in
  the alphabet. When the roster could not be read no group is shown. On an
  unassigned session the block sits at the top of the drawer; when the
  programme's therapist is free the picker folds under **Someone else**, so
  there is one main button. The route
  still refuses (`assign-availability` AV-001, AV-002).
- **Today counts what is really on today.** An unpaid booking is "not paid
  yet", never one of today's sessions; one whose time passed with nobody on
  it is named. To do puts what a person is waiting to hear (`needsAnswer`)
  above tidying, and Approvals names the yes-or-no jobs that live on other
  screens (`approvalsElsewhere`), so "is anything waiting for my yes?" has
  one answer.
- **Recording a payout asks once.** The panel names the amount, says it
  sends no money and cannot be undone; its own button is the confirmation.
- **A session is listed once.** All Bookings, Session Story, the calendar's
  day panel and the home-visit queue were four lists over the same
  `appointments` rows; they are now one filterable list
  (`AdminAllSessionsTab`) plus the calendar, both opening the same
  `SessionDetailDrawer`. Home-visit specifics (address, travel fee, cash)
  are a panel inside that drawer, not a parallel screen. If you find
  yourself building a second list of sessions, add a filter instead. All
  Sessions remembers its filters per browser (not the date range, which goes
  stale) and paints at most 200 rows before offering "Show all" -- the page
  server-renders every screen at once, so an unbounded table is HTML every
  admin downloads whether they open that screen or not.
- **A person's session list is ordered by the session, not by the booking.**
  The admin's patient and therapist profiles ordered **Booking History** and
  **Assigned Sessions** by `created_at` descending -- when the booking row was
  written, which is also the order `session_code` is handed out in, so the
  list read as being sorted by session ID. A session rescheduled to next month
  stayed wherever it was first booked, which is precisely the case the list
  exists to show. `src/lib/sessionOrdering.ts` is the one answer --
  `slot_time` descending (furthest ahead first, then today, then the past),
  a session with no slot **last** (the column is nullable, and "nulls last" is
  the order `schema.sql` already uses wherever it sorts by slot), and a tie
  broken on `created_at` descending **explicitly**, never by leaning on
  `Array.prototype.sort` being stable. Three details are load-bearing. It is
  applied in `ProfileSessionList`, the one component rendering that list on
  both profiles, so the two screens cannot grow two answers and a third caller
  gets the order without remembering it -- same posture as
  `SessionNoteHistory` and the drawer's reassignment log, which both sort what
  they are handed. An unreadable date is treated as an absent one rather than
  compared as `NaN`, which would leave the array in an arbitrary order with no
  error anywhere. And both queries keep their `.order("created_at")`, now as
  the deterministic input that tie-break reads rather than as a second copy of
  the slot rule to drift from the tested one. **Payment History** and
  **Payout History** on the same profiles stay on `paid_at` descending: when
  money moved is a different axis from when the session was, the same reason
  `refundState` keeps its own. `e2e/admin-profile-session-order.spec.ts` is
  the guard, driven as screens because the routes and the rows are unchanged
  and the order is only visible to somebody reading the page.
- **Every admin export offers CSV and PDF, from one column definition.**
  A call site passes `DataExportButtons` the rows it is already rendering
  plus `CsvColumn[]` - never a pre-built string - so the spreadsheet and
  the printable document can't describe different tables. CSV is still
  built in the browser (no dependency, no round trip); the PDF is typeset
  by `/api/admin/export-pdf` (`src/lib/tablePdf.ts`, on the shared letterhead -
  see `docs/rules/frontend.md`), which keeps pdf-lib
  out of the admin dashboard's client bundle - that page already ships
  every screen at once. That route reads nothing: the caller sends the
  exact filtered rows it rendered, which is what guarantees the two
  formats agree. Because the rows are the caller's, the route is **scoped
  to the section they came from**: `DataExportButtons` sends the shell's
  current `?section=`, and the route refuses one the caller's scope cannot
  open - any admin used to be able to print a clinic-branded document of
  anything. Every PDF also prints who exported it and a line saying it
  reproduces the screen and is not a statement of account. Give every export a `subtitle` naming
  what the rows are scoped to - a printed table nobody can date is
  worthless. Nothing in the admin dashboard exports JSON, and nothing
  should.
- **The log is a section of its own, and clearing it is the one thing that
  takes evidence away.** Logs (`logs` in `adminNav.ts`) is Master Admin only
  -- `SECTION_ACCESS` gives it to `full` at `manage` and to nobody else -- and
  holds two screens. **All Activity** is every entry with a search, a type
  filter, a date range, both exports and the detail dialog; the dashboard's
  render carries the newest 200 and `/api/admin/activity-log` pages the rest
  **by cursor**, never by offset, since rows are written continuously and an
  offset skips whichever entry crossed the boundary mid-scroll. **Archive &
  Clear** is the only delete path this table has ever had, and five things
  hold it:
  1. **A floor no setting can get under.** `MIN_RETENTION_DAYS` (30) is
     checked in `src/lib/activityLog.ts`, again in
     `/api/admin/clear-activity-log`, and again inside
     `purge_admin_activity_log()`. The database half is not belt-and-braces:
     that function is reachable by the service-role key and by hand in the
     SQL editor, where no route check runs. The newest month of the trail --
     where anything worth hiding would be -- is out of reach at every
     setting.
  2. **The clearing is logged, outside its own reach.** `log.clear` is
     written after the purge, with the cutoff and the count, and now is
     inside the protected window, so a clear can never remove the record of a
     clear.
  3. **A copy comes first.** The Clear button unlocks only once a download
     has actually been produced (`DataExportButtons`' `onExported`), not on a
     checkbox saying one was -- a record that is gone and was never kept is
     destroyed; one downloaded first has only been moved.
  4. **The count is taken server-side**, because the screen holds one page
     and a browser-side count would understate what is about to go.
  5. **Nothing here can be edited, and the screens say exactly that.** There
     is still no update path and never should be. The detail dialog's closing
     line was changed in the same change that added the cutoff -- it used to
     promise entries could never be deleted by anyone, and a screen making a
     promise the product stopped keeping is worse than the feature.
  Adding an action means adding it to `ACTION_DOMAIN` as well as the audit
  union: the type filter is derived from that map, so a second grouping of
  the same 80 actions cannot drift from the one the routes enforce.
  **A subject has a timeline, and it is keyed on the id.** Tapping an entry's
  subject fetches every entry against that `target_id`
  (`SubjectTimelineDialog`), because "what happened to this patient" is what
  gets asked in a dispute and the log was only good at "what did this admin
  do". Matching on `target_label` instead would split a patient renamed
  between two entries into two people -- the label is snapshotted at write
  time on purpose. An entry with no `target_id` is offered no timeline rather
  than one built by guessing, and the dialog's footer says what it is keyed
  on rather than claiming to be everything. One dialog is open at a time:
  opening a timeline closes the entry behind it, since two stacked modals
  over a table leave a reader unable to tell which Escape closes what.
  **So each replacement carries the way back itself.** `Modal` takes an
  optional `onBack` (with its own label), the timeline offers "Back to this
  entry", and an entry opened *from* a timeline offers "Back to this
  record's history". Without it the only exit from a dialog that replaced
  another was closing to the table and finding the entry again -- the cost
  of the one-at-a-time rule, paid by the reader rather than by the design.
  `e2e/logs-subject-timeline.spec.ts` is the guard, driven as a screen
  because nothing here is visible to an API test -- the routes are unchanged
  and both dialogs read the same rows either way -- and it skips itself on a
  log whose entries name no record.
  The way back is a real row, never a re-derivation: `timelineOrigin` holds
  the subject row the timeline was keyed on, because rebuilding it from the
  entry now on screen would open a different record's history. An entry
  opened from the table clears it, so no back button points at a timeline
  nobody came from.
- **All Activity is everyone's actions, not only admins'.** The log used to
  be `admin_activity_log` alone, so a patient booking, a therapist
  recommending a programme or completing a session, a hospital's referral and
  a payment arriving were nowhere in it. The feed is now two tables read
  together: `admin_activity_log` and `user_activity_log` (patients,
  therapists, hospitals and the system -- see `data-schema.md`). It is a
  separate table on purpose: the admin log is scope-filtered per desk and
  carries its own retention purge and gaps table, and mixing patients'
  actions into it would have put them in front of the three limited desks.
  Only Master Admin's Logs screen reads the merged feed
  (`mergeActivityRows`, newest-first, cut to 200 and paged by the same
  `created_at` cursor from `/api/admin/activity-log`, which reads both); Today
  -> Activity and the desk screens still show their own desk's admin actions
  and nothing else. Six rules:
  1. **Routes write through `recordUserActivity`
     (`src/lib/userActivityLog.ts`), after the action succeeded, awaited.**
     Best-effort: it never throws and never fails the booking or payment it
     describes. The caller passes whichever ids it has (`appointmentId`,
     `carePlanId`, `packagePurchaseId`, `homeVisitPurchaseId`, ...) and the
     rest -- patient, therapist, session code, programme ID, condition,
     every name -- is resolved there and stored with the sentence
     (`buildUserActivitySummary`), so an entry still reads after a rename.
     Never take an id, a role or an amount from the client for it. A new
     action goes in `USER_ACTIVITY_META` (label, Type group, sentence) --
     the union is derived from it, so it cannot be logged unlabelled.
  2. **A payment is logged in one place.** `recordPaymentCapture` is the
     funnel for the three browser callbacks and the webhook, so it writes
     `payment.captured` / `programme.purchased` (only when `applied`, and
     under `dedupeKey: payment:<id>`); nothing else logs a payment. Package
     and home-visit session bookings are logged in `bookPackageSession` /
     `bookHomeVisitSession` for the same reason -- only when the patient is
     the actor.
  3. **Logged today:** booking started / free / pay later / from a programme
     / home visit, cancel (with whether it was refunded), payment received,
     programme bought, payment declared, recommendation made / withdrawn /
     declined, session suggested / withdrawn / accepted / declined, session
     completed, session note written, Pain Map exam, health profile
     submitted (patient and therapist), session feedback (both sides), cash
     collected, payout requested, hospital referral sent / withdrawn, and
     account created (from the database, as the system). Not logged: a
     login, a read, and anything an admin does (that is the admin log).
  4. **Admin entries are filterable too, without touching the routes.**
     `enrichAdminRows` resolves each entry's `target_id` -- an appointment, a
     recommendation, a purchase or a profile -- to its patient, therapist,
     programme ID and condition at read time, so the entries written before
     the feed existed answer the same filters.
  5. **The filters are the feed's, and they live in the URL.** Actor role,
     actor name, Programme ID, Patient, Therapist, Condition, plus the old
     search / type / dates / money-only, as `al_*` keys
     (`ACTIVITY_FILTER_PARAMS`), the way Programmes keeps `pg_*`. Programme
     IDs match without case, spaces or underscores and by prefix. A row with
     no programme never matches a programme filter. Each row shows the
     actor's role chip, the programme ID chip and the session code; the
     export carries every one of those columns.
  6. **A half-read feed says so.** If the user table cannot be read the
     screen shows admins only *with a notice saying so*, never as if it were
     complete. The "Save and clear old entries" export and purge are the admin log's
     alone.
- **An audit write is tried twice, and a write that still fails is not
  lost.** `recordAdminActivity` stays best-effort - the action it records
  has already happened - but a single dropped insert used to be the whole of
  that effort; it now retries once and still reports `false` so a money
  route can return `ACTIVITY_LOG_WARNING`. After the second failure the
  entry goes to `admin_activity_gaps` (minimal, no foreign keys, append-only
  by trigger, cleared by the data reset with the log itself) instead of only
  a server log: System Health's **Activity log** check counts the last 30
  days, and both activity screens list them at the top
  (`ActivityGapsNotice`), so the history says what it is missing rather
  than reading as complete. Changes made while impersonating are recorded under
  the admin as `impersonation.action` (see the impersonation rule in
  `ops-security.md`).
- **An audit entry is read months later, so it says what changed from what.**
  Tapping a row in the Logs section -- or on a limited desk's
  Home -> Your desk's activity -- opens the whole entry
  (`ActivityDetailDialog`), and `src/lib/activityDetails.ts` turns the
  route's `details` blob into it. Four rules:
  1. **The before/after pair is found, not required.** Routes name it five
     ways -- `from`/`to`, `fromPercent`/`toPercent`, `oldExpiresAt`/
     `newExpiresAt`, `previousStatus` beside `status`, `before`/`after` --
     because each was written where it was needed. `readableDetails()`
     recognises all five (and `previousPaise` beside `amountPaise`, where
     the stem is only a unit), which is cheaper and safer than rewriting
     twenty routes to agree.
  2. **Nothing is dropped.** An unrecognised key is exactly the one somebody
     is looking for, so unpaired fields are listed plainly and the raw JSON
     stays behind a toggle.
  3. **Values are read, not parsed**: paise as rupees, an ISO stamp as a
     date in IST, a boolean as Yes/No, an absent value as a dash. `Paise` is
     a storage word and never reaches the screen.
  4. **Record the values, not that something changed.** `patient.update_contact`
     wrote `{emailChanged: true}` -- an entry saying a patient's sign-in
     address was altered without saying what it had been is unusable for the
     one question it gets asked. Both contact routes record the old and new
     values now. The exception is free text about a person: the four
     note routes record a **length**, deliberately, because this log is
     readable by every admin and a note about one patient must not be
     reproduced across the back office. A generated password still never
     goes in `details` at all.
- **A profile change is checked by value, and approving it is claimed
  before it is applied.** A request is written by the person it describes,
  through their own token, so `changes` holds whatever they sent; the route
  used to check field names only. `validateProfileChanges`
  (`src/lib/profileChangeValidation.ts`) bounds every gated field - names
  and organisation non-empty and capped, a phone that parses, experience a
  whole number 0-60, a specialty the clinic offers, a real past date of
  birth, a listed gender - and the profile form runs the same check before
  sending. Approval then claims the request (`pending` -> `approved`) first
  and applies it second, releasing the claim if the apply fails; the old
  order left a change live while its request still sat in the queue.
  A partner's **email** is a gated field too, because it is also their
  sign-in: approving it moves the auth login first
  (`auth.admin.updateUserById`), then the profile, and moves the login back
  if the profile write fails - an address already used by another account
  is refused with a 409.
- **Approvals are a queue, not a person.** Pending signups and profile
  change requests live under Today, beside the inbox that counts them, not
  on the patients directory.
- **A desk that can only read a page is told so, and shown no button.**
  Finance holds People (and Sessions, Programmes) at `view`
  (`adminScope.ts`), and every control that changes a person, an
  application or a partner is `requireAdminScope("people")`. So the patient
  and therapist pages, Home -> Approvals, People -> Hospitals and the
  Health Profile screen key every such control off
  `scopeCanManage(scope, "people")` (sessions controls off
  `scopeCanManage(scope, "sessions")` -- the person pages used
  `scopeCanOpen`, which offered Finance four buttons that answered 403),
  show the status as text, and print `ReadOnlyDeskNote`: "Your desk can read
  this page. Operations or Clinical make changes." Presentation only; the
  routes are the rule. An inbox row carries `workSection` when the section
  that works it differs from the one it opens (Approvals open on Today and
  are worked with `people:manage`), and `buildTodo`, the one list on Home,
  counts by it -- Finance is not told two accounts
  are waiting on it. *Refunds that need you* is the same case the other way
  round: it opens on Sessions and is worked with `money:manage`, because
  every refund route is, so Finance is told and Operations is not.
- **Home -> Approvals -> Health Profile reviews lists the rows the Today counts
  counted.** Pending intake answers (`condition_change_requests`) and
  therapist access requests (`condition_access_grants`) are rows -- patient,
  who filled it in or asked, how long it has waited, overdue after
  `REVIEW_OVERDUE_AFTER_DAYS` -- with Approve and Decline on the row
  (`ConditionRequestActions` / `ConditionAccessActions`, the same routes the
  patient's own screen uses, `people`). Both Today inbox rows link there
  (`healthProfileReviews.ts`, `healthProfileReviewsServer.ts`). Each read
  carries its own verdict: unreadable is "couldn't load", never an empty
  list. Approving intake answers says it puts them live on the patient's
  Health Profile; granting a therapist access and removing it each ask first
  in both names ("Remove Dr X's access to Y's Health Profile? They stop
  seeing it immediately; their notes stay.") and the toast afterwards names
  them. `await confirm()` happens before the transition, never inside it.
- **The admin's Health Profile record reads in a fixed order**
  (`ConditionDetailContent`): summary (type, status, phase, anything
  waiting) -> `HEALTH-PROFILE-WIDGET-CONTROLS-SLOT` (the patient's widget
  controls, added by the widgets change) -> waiting for review -> the chart
  -> Home exercises -> Session notes -> Documents -> Therapist access ->
  **Intake answers**, folded. The answers are the reference, not the first
  thing a reviewer needs; they are editable only after an explicit **Edit
  answers**, and Save shows exactly what will change (before -> after,
  `intakeAnswerDiff.ts`) and asks first. All nine reads (and the two
  specialty reads) carry their error: a failed read says "Couldn't load
  <thing> - reload the page to try again" and **never** draws the empty
  state, and editing is not offered on answers that did not load (it sends
  the whole set back and would save blanks over the record). A neurological
  patient whose condition-type read failed is not drawn as orthopaedic.
  Names come from `profiles`; a raw id is never a name.
- **People -> Patients lists each patient once.** The Health Profile state
  and condition type are a column and two filters on the directory
  (`AdminPeopleDirectory`: Waiting on review, Awaiting first record, Draft,
  Complete; condition type), not a second "Patient Conditions" list, which is
  gone along with its fold-out question editor. The question wording is
  Settings -> How the clinic runs -> Clinical questions; Master Admin sees a link to it from the
  directory.
- **Partner referrals filter by status, and a count opens what it
  counted.** Each referral row carries `group = status`, so the chips
  (Needs an answer, Therapist assigned, Link sent, Registered, Declined,
  Withdrawn) show. `PagedList` takes `viewPresets` (a `?view=` value ->
  chip) and `focusPrefix` (`?view=partner:<id>` shows that one item with a
  way back to the list); Home's "Hospital referrals to assign" links with
  `view=triage` and "New hospital enquiries" with `view=new_leads`. The
  screen opens on a three-figure strip (referrals to triage, new leads,
  partners).
- **The cancel dialog names the outcome and the amount.**
  `describeCancelOutcome` (`cancelOutcome.ts`) mirrors the branches of
  `cancelAppointmentAndRefund` -- the clinic's own online or home-visit
  refund window (`CancellationWindowProvider`, from site settings; never
  `CANCELLATION_FULL_REFUND_HOURS` in the copy), then card refund (the
  amount still refundable), programme session back, cash to hand back, or no
  refund -- so "₹1,200 goes back to the patient's card" or "No refund -
  within 48 h of the slot" is said before the admin confirms. It explains the
  rule; the route stays the rule.
- **The screens put work first.** Home reads: headline, To do, today's
  sessions, figures, latest activity, at every width. Money -> Who to pay opens on
  whoever is owed, those who asked first, with **Pay** on the row
  (`PayoutButton`, `money`). Global search opens the exact item:
  `view=session:<code>` filters All Sessions to it and opens its drawer,
  `view=partner:<id>` shows that partner alone, unfolded
  (`data-opens-on-focus`, which `PagedList` opens).
- **All Sessions has one search box.** A patient, a therapist, a session ID
  or a programme ID (new, old SP/HS, or pasted with progress) in the same
  type-to-search field; the patient filter lists patients only (the screen
  still receives everyone, to name rows); below `lg` each session is a card.
  The table is six columns, each answering one question (when, who, with
  whom, for what, what it costs and whether it is paid, where it stands),
  never one column per database field. Therapist, patient and payment
  filters sit behind *More filters*, which opens by itself while one is on:
  a filter that is on is never hidden.
- **Every screen opens on what needs somebody, and the rest is one line
  that says where it stands.** Hospitals is referrals to answer, then
  enquiries, then partners, with a partner's account actions behind
  *Manage*. Risk & safety is the open cases; messages caught, contact
  details shown, what is watched and closed cases are `Fold`s (a link to a
  case opens the closed list). A patient's or therapist's page is who they
  are, their sessions (the newest eight, then *Show all*), the money, then
  folds for ratings and attendance, agreements, who can see the record and
  change requests. A history of eight entries or fewer has no filters.
- **Setting names are said in words wherever activity is listed**
  (`activitySubject`, `src/lib/adminActivityLog.ts`), never as the column.
- **How a payment was made is read off its row** (`modeOfPayment`,
  `src/lib/paymentHistory.ts`): Razorpay only where there is a Razorpay
  payment ID, *Cash* for cash, *Recorded by the clinic* otherwise.
- **No internal terms on a back-office screen.** Health Profile, not Care
  Record / Patient Conditions / care intake / condition data; the person's
  name, not "Submitted by therapist"; no "People scope", "append-only",
  "Question set v2" or raw ids; "Tell your developer: ..." instead of
  "Apply supabase/schema.sql"; **Developer messages** (was Dev Reachouts)
  and **Hospital enquiries** (was B2B Leads) are the plain names.
- **Approving and declining a signup cannot both land.** Decline deletes the
  account, so it must not read "still pending?" and delete in two steps: an
  approval between them was erased. `decline_pending_account()` locks the
  profile row, checks it is a pending therapist or patient under the lock,
  records the decline (below) and deletes the auth user in the same
  transaction; the route answers 409
  when it was approved meanwhile and never falls back to the old two-step
  path. Approve flips only `approved = false` rows, reports a repeat as
  success, and a declined account as gone. `admin-multi-admin` H-021 races
  the pair in both orders.
- **A decline says why, and the person stays listed.** Decline used to be
  a bare confirm: a signup's account was deleted and a hospital inquiry's
  status flipped, and nothing said why or kept the person anywhere but one
  log line. Decline on a pending patient or therapist (Home -> Approvals)
  and on a B2B lead (People -> Hospitals) now opens
  `DeclineApplicationDialog`: a required reason from chips offered per kind
  of applicant, and a note -- required (ten characters) only for "Other".
  `decline_pending_account()` and `decline_b2b_lead()` write a snapshot of
  the applicant (contact details, credentials/specialisation or the
  inquiry, when they applied, the reason, who declined) to
  `declined_applications` in the same statement as the decline, so there is
  no decline without its record. **People -> Requests -> Declined** lists every row,
  filterable by Patients / Therapists / Hospitals. The account is still
  deleted, so the person can apply again -- and when the same email or phone
  turns up in Approvals or as a new lead, the row says "Declined before"
  with the date and reason (`findPriorDecline`). The table is append-only by
  trigger (the one update allowed is `declined_by` going null when an admin
  account is removed); service role only. The log records the reason code
  and the note's length, never the note. A declined lead shows its reason on
  its Partners card too. Rules: `src/lib/declineReasons.ts`; guard:
  `e2e/admin-decline-application.spec.ts`.
- **Approving a therapist sets their revenue share in the same step.**
  Approve on a therapist opens `ApproveTherapistDialog`: their credentials
  and specialisation to check, the session share (required), an optional
  separate home-visit share (only while home visits are on; "same rate"
  saves null, as the profile's form does), Show on /team, and an internal
  note for the log. `approve-account` writes the rates in the same update as
  `approved`, and refuses a therapist approval without a share (400
  `revenue_share_required`) from an admin who can manage `money`. An admin
  without `money` still approves - the people desk is not held up on
  finance - sends no share (one sent is a 403 `forbidden_money`, never
  silently dropped), and the readiness panel keeps saying it is missing.
  The rates are logged under the profile forms' own actions, so they reach
  Money's view of the log rather than People's. The dialog ends on "set
  working hours", the one readiness item too big to ask for there. Patients
  still approve in one tap. Rules: `src/lib/therapistApproval.ts`; guard:
  `e2e/admin-approve-therapist.spec.ts`.
- **People -> Patients finds a patient by a reference that is not on their
  card.** The directory search also matches a Razorpay payment id
  (`pay_...`), a Razorpay order id (`order_...`), a session code (`SS0004`)
  and a programme ID - the current `PED_PKG001`, pasted with or without its
  progress (`PED_PKG001-2/6` finds it after the count has moved), or the old
  `SP`/`HS` purchase code - and the matched card shows a chip saying
  which one put it there - the id an admin has in hand from a forwarded bank
  SMS or Razorpay's dashboard is not a name. Payment and order ids are read
  from the `payments` ledger (every checkout, whatever it paid for) plus the
  appointment and purchase rows' own ids for payments older than the ledger,
  and only for a scope that can open Money: the ids reach the browser with
  the directory whether or not anyone searches. A reference needs 4
  characters before it matches, so typing a name never shows a payment chip,
  and pasted whitespace is ignored. A failed payments read loses those
  matches only. Rules: `src/lib/paymentSearch.ts`; guard:
  `e2e/admin-payment-search.spec.ts`.
- **Admin-configurable behavior** (Meet on/off, join window, the Session
  Completed cutoff - minutes after slot time at which every "Tap to Join"
  control reads "Session Completed" instead, admin's own included, since a
  session an hour past its start reads the same way on every screen it
  appears on - the live check banner's minutes after a session's end time
  (`live_check_banner_after_minutes`, 0-60, default 10, on the same Booking
  screen; `liveCheckBanner.ts`, see `dashboards.md`) - idle timeout,
  booking languages, whether the booking steps offer Hindi (to visitors in
  India only, `booking_hindi_enabled`), the online booking lead time and cancellation refund
  window, the package-wide settings - default
  validity, therapist-lock switch, bulk-scheduler limit, expiry reminder
  window - the three recommendation settings on Settings → Programmes &
  Home Visits -
  whether the clinic approves one before the patient sees it
  (`care_plan_requires_approval`, on by default), how long an approved one
  holds, and the ceiling on sessions a week a clinician may ask for - the nine `home_visit_*` settings - master switch, cash on/off,
  lead time, cancellation refund window, default validity, bulk-scheduler
  limit, travel buffer minutes, and the public page's heading/subheading -
  and Clinic name and contact details - site name, tagline, description, contact
  email, WhatsApp number, contact phone, footer copyright text, and the five
  optional social links (`social_*_url`, see `src/lib/socialLinks.ts`, where
  blank means "no icon" rather than a default, and which are read in their
  own guarded call, never through `SITE_SETTINGS_SELECT`) - and the
  Home page walkthrough's per-step rotation seconds, where 0 means "don't
  rotate" - and the mission and vision lines on Settings -> Your website -> Public site, where
  blank means "use the wording in `src/lib/mission.ts`", and the promises and
  limits on that same screen, where an empty band means the same - and the
  opening splash's five settings - on/off, the name above
  the line (blank follows the site name), its one line, the hold in seconds,
  and the minutes a tab must be away to earn a second greeting, where 0
  means "first load only" - and the two contact controls,
  `contact_scan_mode` and `contact_masking_enabled`, on Settings → Team &
  Access, and `risk_signals_enabled` with the per-detector thresholds in
  `risk_rules`, on Home → Risk & safety - and `enabled_intake_specialties`, which
  condition types triage offers - and `enabled_licensed_measures`, which
  licensed outcome scales the clinic holds a licence for (read in its own
  call, failing closed - see the rule below) - and `six_minute_walk_equation`,
  the walk's predicted-distance formula (its own call; null is "not chosen
  yet") - and the four invite settings on Settings →
  Offers & Discounts (on/off, what the friend gets, what the inviter gets, and the
  ceiling on rewards one patient may earn) plus `promo_codes_enabled`, whose
  switch sits on Prices & areas → Offers & codes beside the campaigns it governs rather than in
  Settings, because an admin who has just written a code and cannot see why
  it does nothing is the failure that placement avoids) is read
  through `src/lib/adminSettings.ts` with defaults - don't hardcode these.
  Every dashboard page must select `SITE_SETTINGS_SELECT` from that module
  rather than its own column list, or a new setting silently reads as its
  default on whichever page forgot it. The root layout is the one place
  that reads those contact details (via a public/anon client, so
  ISR-cached pages under it aren't forced dynamic) and passes it into
  `Navbar`/`Footer` as props - those two components take the strings as
  props rather than hardcoding or fetching their own copy.
- **A licensed outcome scale is switched on by the clinic, on Settings ->
  Clinical Questions, and an unreadable switch enables nothing.**
  `site_settings.enabled_licensed_measures` is a jsonb array of measure keys,
  empty by default (every licensed scale in `src/lib/outcomeMeasures.ts`
  ships off - see `clinical.md`). jsonb, not `text[]`, because
  `update-setting`'s compare-and-swap compares the previous value as JSON
  text, which a `text[]` column answers with a malformed-literal error. The
  control (`LicensedMeasureSettings` -> `LicensedMeasureToggles`) renders
  only on Settings -> How the clinic runs -> Clinical questions - Master Admin only, the scope
  `/api/admin/update-setting` (`requireAdminScope("settings")`, the generic
  `setting.update` audit row with from and to) accepts - and deliberately
  **not** beside the question banks on Prices & areas -> Conditions & prices, which other
  scopes open. The route normalises the list against the registry
  (`normaliseLicensedMeasureSelection`, `src/lib/licensedMeasures.ts`): a key
  that is not a licensed scale is a 400, never a save that switches nothing
  on. It is read in its own call, never through `SITE_SETTINGS_SELECT`
  (`loadEnabledLicensedMeasures`, `src/lib/outcomeServer.ts`), and **fails
  closed**: an unreadable value enables nothing, a route asked to record a
  licensed scale then answers 503 "couldn't check" rather than "switched
  off", and the control shows "couldn't check" instead of a row of boxes
  reading off. A database without the column at all is the one honest empty
  list (nothing can have been switched on there). Switching a scale off stops
  new recordings; scores already recorded stay. The debug data reset leaves
  it alone, like every other setting.
- **The six-minute walk's predicted-distance equation is chosen on Settings
  -> Clinical Questions, and unchosen is the default.**
  `site_settings.six_minute_walk_equation` is nullable text; null means "not
  chosen yet", and the walk guide then says "formula not chosen yet" and
  shows no percentage rather than falling back to any population's formula.
  The control (`SixMinuteWalkEquationSettings` ->
  `SixMinuteWalkEquationPicker`) sits beside the licensed-scale switch, for
  the same scope reasons; `update-setting` validates the value against the
  equation table (`normaliseSixMinuteWalkEquationChoice`,
  `src/lib/sixMinuteWalkEquation.ts`): a key that predicts, or null - blank
  and the placeholder key are stored as null - and anything else is a 400.
  The generic `setting.update` audit row records from and to. Enright and
  Sherrill is selectable and labelled "US adults". Read in its own call
  (`loadSixMinuteWalkEquation`); an unreadable value shows "we couldn't
  check" in the control and the guide, never "not chosen". The debug data
  reset leaves it alone.
- **The guided check's tests, the home exercises and the sternal rule are
  switched on Settings -> Clinical Questions, and everything starts on.**
  `site_settings.check_tests_off` and `exercises_off` are jsonb arrays of
  the keys the clinic has switched *off* (empty is everything on);
  `sternal_precautions_rule` is `strict` (the default) or `tube`. The
  control (`CheckLibrarySettings` -> `CheckLibraryToggles`) sits beside the
  licensed-scale switch for the same scope reasons, and `update-setting`
  normalises each list against the library (`normaliseKeyList`,
  `src/lib/checkSettings.ts`): an unknown key is a 400, never a save. Read
  in its own call (`loadCheckSettings`); a database without the columns
  reads as the defaults, a failed read is "we couldn't check" - the control
  draws no boxes, the start panel runs the check's usual tests, and the
  publish route answers 503. Switching an exercise off never takes it out
  of a plan already in use, and switching a test off never changes a check
  already started. The debug data reset leaves them alone.
- **The back office sets a patient's phase, overrules their status pill or
  writes "Where things stand" through `/api/admin/care-status/set`, and
  edits no goal or milestone.** The written summary (`set_summary`, phase
  4a) is for when the physiotherapist cannot write it; the patient reads it
  as "Written by the clinic", and the audit row carries the text from and
  to.
  `requireAdminScope("people")` - a clinical-record capability, wherever its
  button ends up - with a `care_status.set` audit row (from and to); the
  change is an append-only `care_status_events` row with `set_by_role`
  admin (`clinical.md`). Goals and milestones stay therapist-authored by
  the owner's decision: no admin route edits one, and the only admin door
  on a milestone is reopening one marked reached by mistake.
- **A conditional intake question shows in the question bank with its
  condition.** The neurological tab lists the condition group and the five
  Parkinson's follow-ups from the code defaults (no template rows are
  seeded), each follow-up noted "Asked only when "Condition group" is
  "Parkinson's disease"" (`describeShowWhen`). Rewording or making one
  required is the usual per-row save; *Required* on a follow-up applies only
  while it is asked, and making the condition group itself required raises
  the "we've changed some of these questions" banner for every neurological
  record without it (`clinical.md`).
- **Strength and balance care and Heart and lung rehabilitation are
  switched on by an admin (phase 6a).** Settings -> How the clinic runs -> Clinical questions'
  *Condition types offered at triage* lists all five; **Geriatric** and
  **Cardiopulmonary** start unticked, because `enabled_intake_specialties`
  means "what triage offers" and its default - and what an unreadable read
  fails open to - is the three original types (`DEFAULT_ENABLED_INTAKE_SPECIALTIES`).
  Ticking one offers it in the therapist's triage, with its suggestion
  (`clinical.md`); unticking it later hides it from triage only, and a
  patient already recorded under it keeps their profile. The route
  normalises the list against `CONDITION_SPECIALTY_KEYS` and always keeps
  ortho. Manage Questions gains a **Geriatric** and a **Cardiopulmonary**
  tab (listed from the code; no template rows are seeded), editable while
  the type is off; the cardiopulmonary tab notes its three follow-ups
  ("Asked only when ..."), and the geriatric carer pair is an optional
  pre-step. Prices & areas -> Conditions & prices' *Condition type* picker offers both, so
  a programme can be grouped under them in the recommendation picker.
  Patients never see that tag. The public showcase is unchanged: it has no
  sample for either type, so switching one on does not change the public
  pages.
- **A patient's diary entries are read-only to the back office.** An admin
  reads them under `patient_diary_entries_select_admin`; there is no admin
  write or confirm door (the owner's decision: the physiotherapist confirms; the
  column allows an admin confirmation, but nothing offers it), and the
  scanner's Risk signals label their notes "Patient's diary note". The
  condition detail's neurological layout draws the diary read-only - neither
  *Log* nor *Confirm* is mounted - while its test, phase and status, summary and
  milestone-reopen controls need `scopeCanManage(scope, "people")`, as the
  orthopaedic layout's do.
- **The admin's condition detail shows Home exercises read only.** The same
  `HomeExercisesChart` as the therapist's chart (one shared read,
  `loadHomeExercisesChartRead`), on the new-layout specialties only, rendered
  only when `scopeCanOpen(scope, "people")` (absent otherwise, not empty). The
  page is server-rendered, so there is no client-fetched route and no write
  door: the plan is set in a guided assessment. Not set up, could not load
  and none yet are three different sentences.
- **Checkout speed is the one check that measures the product rather than
  a backlog.** The booking wizards time each Pay tap in the browser until the
  Razorpay sheet opens (`src/lib/checkoutTiming.ts`), report once,
  best-effort, to `/api/razorpay/checkout-timing` (signed-in only, its own
  `checkoutTiming` rate-limit scope, every figure re-checked, nothing about
  the caller stored), and `checkout_timings` holds one row per tap. System
  Health reads the last seven days of taps that opened a sheet
  (`readCheckoutSpeed`, isolated, null when unreadable): fewer than ten is
  *Not checked* rather than a verdict, a 90th percentile over six seconds is
  *Needs a look* with the median of each stage as evidence. **The clock
  stops at `razorpay.open()`**, so the patient's own time inside the sheet
  is never in it; it does include account creation on a first booking
  (`signup`), saving the booking (`create`, video flow only) and the order
  plus `checkout.js` (`order`). A sample is a sheet that opened, not a
  payment, and the card says both (QA F-12 asked). The table is not
  published to realtime on purpose -- a row per tap would refresh the
  dashboard for every patient paying.

- **Prices & areas -> Conditions & prices is the one catalogue, and there is no Packages
  screen.** The Session Packages and Home Visit Packages editors are gone,
  with their create/update/delete routes and validators: a recommendation is
  priced per session from the condition (`loadRecommendableRates`), so a
  session package was something nobody sold any more, and a home visit is
  one visit of a condition. The screen is titled **Conditions** with two
  sections, in this order: **Online sessions** (`TreatmentCategoryManager`,
  one video session each) and **Home visits** (`HomeVisitPriceList`: the
  clinic-wide price and visit length, then every active condition as
  "Clinic-wide (₹X)" with *Set own price*, or "₹Y own price" with *Edit* and
  *Use clinic-wide*; a banner when home visits are switched off; paged, with
  All / Own price / Clinic-wide chips). Its controls render only for a scope
  that can manage Catalog. It saves through
  `/api/admin/set-home-visit-price`, which re-reads the rows and picks the
  row itself (the browser sends a condition and paise, never a row id),
  answers a duplicate insert (23505) with a 409 and a sentence, logs it,
  and revalidates `/home-visit`. The rows the old editors made are kept --
  Programmes still names old purchases by them -- and the
  dashboard selects only the columns those two readers need. A stale
  `?tab=packages` link lands on Conditions through `findTab`. Deleting a
  condition removes its own home-visit price rows when nobody bought one,
  rather than refusing over rows no screen shows; a purchase against one
  still blocks, named as a home-visit purchase. Detail in `home-visit.md`.
  Each condition also carries its **Programme code** (`short_code`, 2-4
  capitals), the prefix of every programme ID for it; the form suggests one
  from the name and blank lets the database make it (`programmes.md`).

- **Countries & currency lives under Catalog, because it decides what a
  patient is charged.** `catalog` scope, logged as `catalog.update`. Three
  switches save on their own (local prices on/off, visitors may choose their
  country, home visits outside India); the country table saves as one
  "N countries changed" bar. Each row shows the whole sum the owner asked
  for - the Indian price after the increase, the converted figure, what they
  see (rounded up to .99) and what Razorpay charges - previewed against any
  active condition's price, with search and an On/Off filter.
  - **A rate only ever comes from a refresh** - Refresh rates
    (`/api/admin/country-pricing/refresh-rates`) or, once a day, the
    maintenance sweep (`refreshExchangeRatesIfDue`), both through
    `refreshExchangeRates` (`exchangeRateRefresh.ts`, open.er-api.com, INR
    base). Nothing typed on the screen can set the rate a charge is made
    with, and a failed refresh keeps the rates already in use and says so.
    Rates older than a week turn the bar amber. The daily refresh never runs
    for rates nobody has fetched yet.
  - **A new rate that moves a switched-on country's price by more than 10%
    waits for an admin** (`planRateRefresh`, `exchangeRatePlan.ts`, tested).
    It is stored as `pending_units_per_inr`, the country keeps charging the
    current rate, the screen shows "New rate waiting" with the before/after
    price, and **Use the new rate** / **Keep the current rate** decide it
    (`/api/admin/country-pricing/pending-rate`, guarded on the pending value
    it read, logged with before/after). A switched-off country's rate just
    updates. A database without the pending columns uses every rate, as
    before.
  - **Each country picks its rounding step** - up to .99 (the default), the
    next 0.10, the next 0.50 or a whole unit (`price_rounding`,
    `roundUpToStep`). Offered only where the currency has cents; the screen
    nudges the high-value currencies (KWD, BHD, OMR) towards 0.10, where .99
    can add almost a whole unit. Always up. Read in its own query
    (`readCountryExtras`), so a database without it prices on .99.
  - **Admin Home lists "Exchange rates to check"** (Money group, opens this
    tab) while local prices are on and a switched-on country has a rate
    waiting, or the stored rates are over a week old
    (`ratesNeedingAttention`).
  - A country cannot be switched on without a rate - the route names it, and
    the table's own check (`country_pricing_enabled_needs_rate`) agrees.
  - Visitor-chosen countries are a convenience, not a fence: with the picker
    on, a visitor abroad can choose India and pay the Indian price. Turning
    the picker off leaves location alone in charge.

- **An edit logs what it replaced, and money sits on the row.** A route that
  changes an existing value reads the row first and logs
  `auditChanges(before, after)` (`src/lib/auditChanges.ts`, tested): only the
  fields that changed, as `previousX` beside `x`, which the log's detail
  dialog shows as "What changed" (paise as rupees). The condition editor
  (a price change used to log no detail at all), FAQ and service-area edits,
  the ratings switch, the booking default, patient stories and Countries &
  currency all do; `update-setting` already logged `from`/`to`. A money
  action puts its amount in `amountPaise`, not only in `details` - the Logs
  screens' Amount column and export read that field, and confirming or
  rejecting a pay-later payment, and a goodwill discount, used to leave it
  blank.

- **Appearance (Settings -> Your website -> Public site) is three choices: Light, Dark, or
  Based on the visitor's device**, each a card with its own preview (Device
  is the page split light and dark). Saved through `update-setting`
  (`site_theme`), which revalidates the root layout because the decision is
  made by a script in `<head>`, and keeps the older `follow_device_theme`
  meaning the same thing (device -> true). Null `site_theme` (nobody has
  picked yet) falls back to that old switch, so the column changed nothing
  on its own. Guard: `dark-mode` DARK-001..005.
- **Home page (Settings -> Your website -> Public site) switches `/` between
  the current home page and the new one (My Mix), and previews before it
  switches.** Two controls. *Preview on this browser* sets an httpOnly
  `mr_home_preview` cookie through `POST /api/admin/home-preview` (settings
  scope, writes nothing to the database); the proxy then rewrites `/` to
  the dynamic `/home-preview`, which re-checks the admin session on every
  request, so a copied cookie shows anyone else the live page. *Make it
  live* saves `site_settings.home_variant` (`classic` | `mix`, null = the
  current page) through `update-setting`, asks first in both directions,
  and revalidates `/`. The new page could not be made live until its
  videos were in, and the gate stays for a clip taken out:
  `MIX_HOME_VIDEOS_READY` in `src/lib/homeVariant.ts` follows the clip list
  in `src/lib/homeClips.ts` (all three are in, so it is true); while it is
  false the route answers 409 for `mix` and the card says why instead of
  offering the button. Only `/` changes; every other page is the same under both.
  Guard: `home-variant` HOME-001..004.
- **FAQ (Settings -> Your website -> Public site) picks each question's
  heading on /faq.** The editor's Topic select offers the seven headings of
  `src/lib/faqTopics.ts` and "Automatic (<its guess>)", which stores null
  and lets the page place the question by its words; each row in the list
  says which heading it sits under and whether that was guessed. The topic is
  read in its own guarded call beside the dashboard's batch and written by
  `create-faq` / `update-faq` in a second write after the question (catalog
  scope, `parseJsonBody`, anything but a known key or blank is a 400), so on
  a database without `faqs.topic` the select is not drawn and a save that
  carried one still keeps the question and says the topic was not saved. The
  log's before/after includes the topic. Guard: `public-pages-sort` PPS-002.
- **Every Health Profile layout option explains itself.** Each row has
  "What is this? See a preview": what it is, why it helps, how its data gets
  in (who fills it and where), and a small preview with sample data drawn as
  the patient's page draws it, labelled as a sample (`WidgetGuidePanel`).
  The words live in `src/lib/profileWidgetGuide.ts`: one entry per section,
  and graph lines built from the measure registry (plain name, unit, which
  direction is better). `profileWidgetGuide.test.ts` fails if any option
  is left without one. Guard: `admin-dashboard-ui` K-HPL.
- **Settings -> Rarely used -> Health Profile layout chooses what every patient of a
  condition kind sees; one patient's own choice is made on their record or
  from the same screen.** The
  Settings screen (`ProfileWidgetSettings`, self-fetching) lists every
  section of each kind's profile with a switch and the live count ("12 of 15
  sections shown"); locked sections show a lock and why. It writes through
  `POST /api/admin/profile-widgets/kind` (`requireAdminScope("settings")`,
  audit `profile_widgets.set_kind`). On the admin's condition detail,
  **Sections for this patient** (`ProfileWidgetPatientPanel`) shows each
  section as inherited / on / off with an override switch and *Reset to
  condition default*, through `POST /api/admin/profile-widgets/patient`
  (`requireAdminScope("people")` -- a clinical-record capability, like
  care-status -- audit `profile_widgets.set_patient`, the patient's kind read
  on the server); its switches render only under `scopeCanManage(scope,
  "people")`. The same panel is also at the bottom of the Settings screen,
  **Sections for one patient** (`PatientLayoutFinder`): search by name or
  patient ID, open a patient, change their sections with an optional reason,
  and a list of the patients with their own layout. It reads through `GET
  /api/admin/profile-widgets/patient` (same `people` scope) and renders only
  when the viewer can manage People. Both routes refuse an unknown section
  and hiding a locked one (400), and an unreadable setting is "we couldn't
  check" on the screen, never a row of switches. Rules: `clinical.md`.
- **Announcements is a Settings screen, so only a Master Admin posts one.**
  Settings -> How the clinic runs -> Send a notification (`AnnouncementSettings`, self-fetching like the
  Health Profile layout; `AdminAnnouncementsManager`) lists what is live,
  scheduled, in draft and ended, and builds one with a live preview that
  opens the real pop-up component. Every route under
  `/api/admin/announcements` is `requireAdminScope("settings")`. Writes are
  logged as `setting.update` with the title as the target and what happened
  (`created`, `edited`, `ended`, `deleted`, `reordered`) in the details. A
  live announcement cannot be deleted -- End now first -- so there is always
  a row that says what was shown and when; an ended one is reused with
  **Use again**, which copies it into a new draft with its own picture
  folder. The screen is labelled **Notifications** (they live under the bell
  on every dashboard); its key and URL stay `announcements`. The form asks
  who (whole groups, or **specific people** -- only offered with `people`
  scope too, and `/api/admin/announcements` refuses a people notice without
  it; the picker is `/api/admin/announcements/people`, `requireAdminScope
  ("people")`, names and IDs only, active accounts only), how it arrives
  (pop-up then the bell, or the bell only), whether it is also the Home
  banner, and whether people may dismiss it. Each row shows its reach --
  pop-up seen by, read by, dismissed by -- from `announcement_reach()`, and
  says so when it could not be counted rather than printing zeroes. The
  dashboards' half of the rule is in `docs/rules/dashboards.md`.
- **The top search finds screens as well as people.** Every screen the
  viewer's scope can open is found by its label, section and description,
  and `ADMIN_SEARCH_TOPICS` (`src/lib/adminSearchTopics.ts`) lists the
  things people come looking for under the words they use -- "promo",
  "coupon" and "discount code" all find Prices & areas -> Offers & codes, where promo codes
  live. A new screen or a moved control updates that list;
  `adminSearchTopics.test.ts` fails on a topic pointing at a screen that
  does not exist. Guard: `e2e/admin-find-and-money.spec.ts` FIND-001.
- **Settings -> Rarely used -> Signed in as is the record of every session swap.** Each
  `admin_impersonation_sessions` window joined to the `impersonation.action`
  rows written inside it (`src/lib/impersonationLog.ts`): who, whose
  dashboard, the reason typed, when, how long, whether it was exited or
  timed out, and each change made inside -- filtered by admin, kind of
  account, words in the name or reason, day, and "only where something was
  changed". The reason was always saved; it was only ever readable as one
  line in All Activity.
- **Money -> Payments & refunds -> Refunds and the Payouts columns.** Refunds lists
  `razorpay_refunds` (`docs/rules/payments.md`), badged with the ones that
  need a person; "Mark as dealt with" (`/api/admin/refunds/review`,
  `requireAdminScope("money")`, logged as `refund.review`, which moves no
  money and is not a money action). Payouts shows each therapist's open
  request ("Asked to be paid", with a filter) and their last payout with how
  it was paid; the therapist's own Earnings rows show the date and the payout
  each paid session went out in (`describePayout`).
- **People -> Requests -> Signed up, didn't pay removes what it says it removes.** The
  list (`abandoned_checkout_accounts`) and the purge share one rule,
  `abandoned_checkout_kept_reason()`: money taken, something bought, a
  session paid, assigned or under way, or every payment try used. Anything
  else past its date is deleted, its failed-payment records first --
  `payment_failure_log.patient_id` has no ON DELETE action, and that foreign
  key is what silently kept nearly every abandoned account before (the purge
  caught the error and moved on). A kept account says why on its card
  instead of showing a removal date that would never come.

- **People -> Requests -> Data requests is the legal queue, with its deadlines on every
  case.** `DataRequestsTab` (self-fetching: `GET /api/admin/data-requests`,
  any desk that can open People; `POST /api/admin/data-requests/update`,
  `requireAdminScope("people")`) lists **account deletion requests** (due 30
  days from the ask) and **grievances** from the /grievances form (acknowledge
  within 48 hours, resolve within 30 days -- the E-Commerce Rules), each with
  a red or amber chip from `deletionDue` / `grievanceDue`, and the last 50
  "Download my data" exports. Moves only go forward
  (`allowedDataRequestMoves`, `allowedGrievanceMoves`) and are claimed on the
  status the screen showed, so two admins cannot both close a case (409).
  Declining a deletion or resolving a grievance needs a note (the CHECKs in
  schema.sql hold it too). The deletion itself is not a button here: it is the
  person's page's existing delete (Master Admin), after which the desk marks
  the request deleted. The log records `data_request.update` /
  `grievance.update` with the from/to and the note's length, never its text.
  A desk that can only read People sees the cases without buttons.
  **Each step emails the person, best effort.** `src/lib/legalEmails.ts`
  (pure templates, every typed value escaped) and `emailServer.ts` (Resend,
  switched on by `RESEND_API_KEY` + `EMAIL_FROM`, never throws, 8-second
  timeout): a receipt on filing plus an alert to the Grievance Officer
  (`LEGAL_FACTS.grievanceOfficerEmail`, else the site's contact email); an
  acknowledgement and a resolution email for a grievance; "deleted" or
  "declined, because..." for a deletion request. A deletion request keeps
  `contact_name` / `contact_email` only so the last email can still be sent
  after the account's own email is cleared; the update route nulls both the
  moment the case closes. The log records whether the email was `sent`,
  `skipped` or `failed`, never its text.

- **Every email goes through Settings -> Rarely used -> Emails, and a test address is never
  mailed.** `sendEmail(to, email, { kind })` (`emailServer.ts`) asks
  `decideDelivery()` (`src/lib/emailControls.ts`, pure and unit-tested)
  before every send, in this order: a test address (`example.test`,
  `example.com/.net/.org`, `.invalid`, `.localhost`...) is skipped whatever
  is set, because the QA accounts use them and bounces hurt the domain;
  "Send me a test email" ignores the switches but not that rule; a **legal**
  email (complaint and data-request receipts) is a duty with a deadline, so
  the master switch does not stop it -- only its own switch, which asks
  first; a kind switched off, or the master switch off, skips the rest; test
  mode sends everything to one inbox with the real recipient in the subject.
  An unreadable switch sends a legal email and skips anything else. Every
  attempt is a row in `email_log` (kind, a **masked** recipient, subject,
  sent/skipped/failed and why), shown as the last 100 on the screen. The
  switches are the single-row `email_controls` table, read on its own and
  never through `SITE_SETTINGS_SELECT`, so a database without it only
  affects email and falls back to "on, no test inbox". Routes:
  `POST /api/admin/email/settings` (one change per call) and
  `POST /api/admin/email/test` (to the test inbox when test mode is on,
  else the signed-in admin's own address from the session; never from the
  body), both `requireAdminScope("settings")`, audited as
  `email_controls.set` / `email.test_send`. A new kind of email joins
  `EMAIL_KINDS` with its own switch. Tests: `emailControls.test.ts`;
  `e2e/admin-email-controls.spec.ts`.

- **A patient is emailed about their booking once per event, after the
  response, and never about their health.** Kinds `booking` and
  `cancellation` (`src/lib/bookingEmails.ts`, pure templates;
  `appointmentEmailServer.ts` sends): *received* when a paid, free or
  pay-later booking is claimed with nobody assigned yet, *confirmed* when it
  is confirmed (at payment by `confirmPaidAppointment`, or by Razorpay's webhook when
  the browser callback never lands, or by a cash payment an admin records, or later by
  `/api/admin/assign-appointment`), *cancelled* from both cancel routes,
  saying who cancelled and what happens to the money as
  `cancelAppointmentAndRefund` wrote it (refunded, pending, not eligible, a
  programme session). An unpaid checkout that is cancelled gets nothing. The
  payment callback and the webhook can both claim one booking, so the guard
  is the `appointment_emails` row (appointment, event): the insert is the
  claim and only its winner sends; a skipped send keeps its row, so turning
  emails back on never mails old bookings. Sent with `after()`, so a slow
  provider never holds up a payment. The email carries the time, type,
  length, physiotherapist and price, a link to the dashboard, and **no
  condition, concern, note or Meet link**. Tests: `bookingEmails.test.ts`;
  `e2e/gateway-cancellation-refund.spec.ts` CR-001.

- **A confirmed session gets a day-before and an hour-before reminder, once
  each, from the maintenance sweep.** Kind `reminder` (its own switch).
  `sendDueBookingReminders` (`src/lib/bookingReminders.ts`) is the
  `bookingReminders` step of `runMaintenanceSweep`, so it runs every 30
  minutes (pg_cron's `maintenance-sweep`, with `.github/workflows/maintenance.yml` as backup) and after an admin dashboard
  load; `appointment_emails` (events `reminder_24h`, `reminder_1h`) makes a
  repeat run a no-op. The windows are wide because GitHub's schedule runs
  late: the day-before reminder between 25 and 18 hours ahead (skipped for a
  session booked inside that window, which just had its confirmation), the
  hour-before between 90 and 15 minutes ahead (later is noise). Only a
  session that is still `confirmed` is reminded; at most 100 a run, soonest
  first. The day-before reminder for a **video** session adds one line
  pointing to the get-ready list on the dashboard (`GET_READY_LINE`; never
  the list, which would say something about the condition). The hour-before
  reminder for a video session that is not held for payment carries a
  one-tap **Join your session** button instead of the dashboard pointer when
  `JOIN_LINK_SECRET` is set (home-visit.md, "joins in one tap"); WhatsApp
  uses `mr_reminder_join_v1` for it. Rules:
  `dueReminder()`, unit-tested in `bookingEmails.test.ts`;
  `e2e/admin-maintenance-sweep.spec.ts` MS-003.

- **A partner hospital hears about its referrals by email, from the sweep.**
  Kind `partner` ("Hospital partner updates", its own switch). Two steps of
  `runMaintenanceSweep`: `partnerReferralUpdates` (a referral taken on, sent
  its link, registered or declined, once per change) and `partnerStatements`
  (last month's counts, once per month, nothing for an empty month). Both
  claim before they send, so the schedule and a dashboard load racing cost
  nothing. No health detail, no money figure. Rules and wording:
  `programmes.md` ("A referral takes thirty seconds").

- **The stats page's weekly summary goes to chosen admins only, once a
  week, and names nobody.** Kind `summary` ("Weekly stats summary", its own
  switch). The `weeklyStatsSummary` step of `runMaintenanceSweep`
  (`src/lib/statsWeeklyServer.ts`; figures and wording pure in
  `statsWeekly.ts`): from 8 AM IST on Monday until Tuesday ends, last
  Monday-to-Sunday week's money in (captured plus cash at the door),
  completed sessions, new patients and the sessions booked for the week
  ahead, each against the week before, and the month's goals as the week
  ended. Recipients are chosen on Settings -> Sign-in & security -> "Stats
  page goals and weekly summary" (`POST /api/admin/stats-goals`,
  `requireAdminScope("settings")`, audit `stats_goals.set`); the route
  refuses any id that is not an active, undeleted admin, and the sender
  re-reads them before each send. The step reads the figures and the
  recipients first, then claims the week (`weekly_summary_last_week`, a
  conditional update), so a failed read retries 30 minutes later and two
  sweeps never send twice; one switched on mid-week waits for Monday rather
  than send a stale week. Tests: `statsWeekly.test.ts`,
  `statsGoals.test.ts`; `e2e/stats-door.spec.ts` SD-018.

- **WhatsApp is built and switched off; it messages only a patient who said
  yes, never a test account, and never about their health.** The same
  events as the booking emails (received, confirmed, cancelled, the two
  reminders) send a WhatsApp template beside the email, on the same
  `appointment_emails` claim (`appointmentEmailServer.ts` ->
  `deliverWhatsApp`, `src/lib/whatsappServer.ts`). `decideWhatsApp()`
  (`whatsappRules.ts`, pure and unit-tested): a test account (email is a test
  address) and an unreadable number are skipped first; then no consent
  (latest `whatsapp_consents` row, none is no, a failed read is no); then
  unreadable switches (skipped -- no legal WhatsApp); then the master switch,
  which **starts off** in `whatsapp_controls`, and each kind; test mode sends
  to one number. Nothing reaches Meta without `WHATSAPP_ACCESS_TOKEN` and
  `WHATSAPP_PHONE_NUMBER_ID` (else `not_configured`), and the template must be
  approved under the same name (`whatsappTemplates.ts`, `docs/whatsapp/
  TEMPLATES.md`, generated from it; a body never starts or ends with a
  variable, each parameter one line). The provider sits behind
  `WhatsAppProvider` (Meta Cloud API today). Consent: Profile -> WhatsApp
  messages (drawn only while the server is configured), `POST
  /api/patient/whatsapp-consent` (the signed-in patient only; yes needs a
  usable number), stored append-only by trigger; a STOP reply through `POST
  /api/whatsapp/webhook` (HMAC over the raw body with `WHATSAPP_APP_SECRET`;
  GET is Meta's verify-token check) records a withdrawn row for every patient
  with that number. Settings -> Rarely used -> WhatsApp (`POST /api/admin/whatsapp/settings`,
  `requireAdminScope("settings")`, audit `whatsapp_controls.set` with a test
  number kept to its last three digits) shows set-up status, the consent
  count, the templates to submit and the last 100 attempts (`whatsapp_log`,
  masked number). Tests: `whatsappRules.test.ts`;
  `e2e/whatsapp.spec.ts`.
- **A drawer's history reads again when the session changes.** The session
  drawer's `ActivityTimeline` fetched once on open, so Approve, a goodwill
  discount or a reassignment left its own line missing until the drawer was
  reopened. It takes a `refreshKey` built from the session's own fields,
  which every action changes through `router.refresh()`. Goodwill and Approve
  / Decline also say what they did in a toast.

- **Onboarding a hospital checks each field for what it is.**
  `/api/admin/onboard-hospital` used to test only truthiness and `Number(share)`,
  so `""` became a 0% share, `true` 1%, an object the organisation's name, and a
  malformed email reached GoTrue and came back as a 500. `parseHospitalOnboarding`
  (`src/lib/hospitalOnboarding.ts`, tested) takes the email trimmed and
  lower-cased with a real shape, names of 2 to 150 / 100 characters, and a share
  that is a number or a numeric string from 0 to 100 (the form posts FormData);
  anything else is a 400 naming the field, before any account exists. An address
  GoTrue refuses as taken or invalid is 409/400 (`onboardingCreateErrorStatus`),
  not 500. `e2e/getting-in-edge-cases.spec.ts` GI-007.
