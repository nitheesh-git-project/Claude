# Roles, security and operations

The two access flags and where they are enforced, rate limiting, impersonation, keeping the platform's conversations, risk signals, the data reset, and the gotchas.

**Mostly lives in:** src/proxy.ts · src/lib/supabase/requireAdmin.ts · rateLimit.ts · impersonation.ts · contactLeakScan.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

## Roles and access

`profiles.role` is one of `patient`, `therapist`, `hospital`, `admin`.
Patients and therapists self-register and wait for approval; hospitals are
provisioned by the admin; admins are promoted by hand in Supabase.

**Email confirmation is off, deliberately, and the app assumes it.** The
Supabase project keeps *Confirm email* disabled, so `signUp` returns a
session immediately and the admin's approval is the only gate a new account
waits on. Never add a "check your email" step back into a sign-up path: a
signup with no session is a misconfigured project, and the four sign-up
call sites (`PatientAuthCard`, `TherapistAuthCard`, `BookingWizard`,
`HomeVisitBookingWizard`) all report it as a failure rather than an
instruction. `e2e/patient-registration.spec.ts` is what catches the setting
being turned back on.

Two flags gate everything: `profiles.approved` and `profiles.active`.
They are enforced in **two** places and both must stay in place:

1. `src/proxy.ts` → `src/lib/supabase/proxy.ts` for dashboard navigation.
2. `src/lib/supabase/requireActiveProfile.ts` inside self-service API routes,
   because a valid session cookie can call the API directly around the UI.

An audit found eight routes with only the first - `acknowledge-payout-request`,
`withdraw-suggestion`, `hospital/withdraw-referral`, `home-visit/verify`,
`medical-documents/delete`, `dismiss-onboarding` (now `dashboard/tutorial-seen`), `log-payment-failure` and
`clear-temp-password`. All eight are ownership-scoped, so the reach was "a
suspended account keeps acting as itself" rather than anything cross-account,
but that is exactly what this rule exists to stop and the routes read as
though they had it. They call the helper now. Use the helper rather than an
inline `profile.active === false` even when the route already loads the row
(`reveal-contact` does, correctly, and is why the other eight were missed):
a grep for the helper name is how the next audit finds the gap.

A third layer now holds for the reads and writes a token can make
directly against PostgREST and Storage. **A suspended account's live token
reads and edits nothing of its own**: the patient's own-row select
policies (appointments, health profile, Pain Map, report metadata) require
the caller's `active` flag, read once per statement as an initplan, and
`profiles_update_own` plus the avatar bucket policies do the same for the
direct-save profile fields - so a suspended therapist or partner can no
longer rewrite the photo patients read (the bio goes through admin approval
now, so it cannot be rewritten directly at all). Approval is deliberately
*not* required there: an applicant must be able to finish their profile.
`scripts/authorization-checks.mjs` section 5 asserts the read half.
The helpers in `requireActiveProfile.ts` answer `null` when the read
itself failed; routes answer that with `profileCheckUnavailable()` (503,
retry), never with "suspended".

Admin routes go through `src/lib/supabase/requireAdmin.ts`. Never trust a
role, an id, or an amount sent from the client - re-derive it server-side.

**A body is parsed through `parseJsonBody`, never `await request.json()`.**
`request.json()` throws on a malformed or absent body and nothing catches it,
so the caller gets a 500 where the honest answer is a 400 -- the request was
theirs to get right. A sweep of every POST handler found 45 still parsing
directly, among them `/api/razorpay/create-order`, `/api/razorpay/verify` and
the one public door in the list, `/api/patient/register-via-referral`. The
helper also refuses a body that is valid JSON but not an object (`null`, an
array, a bare string), because every call site destructures the result and
those arrive as an uncaught TypeError further down instead. Type the generic
with the shape the route expects rather than leaving the fields implicitly
`any`: doing that is what showed the admin forms post `""` for a blank number
box, so `displayOrder` and `rating` are `number | string` and the routes were
right to compare against `""`. Where a route already narrows a value itself
(`Array.isArray`, a `typeof` check, a literal comparison), the field is
`unknown` -- typing it concretely would claim a guarantee the request does not
carry.

**A check that could not be run is not a check that came back negative.**
`getAdminUser` collapsed three different outcomes into `null`, and the routes
turned that into a flat 403: no session, a failed read, and genuinely not
allowed all said "Forbidden". Two of those are not refusals. The one admins
actually met is the **session refresh race** - this dashboard fires many
requests at once, Supabase rotates refresh tokens, and the request carrying
one another has just rotated comes back with no user - so a Master Admin was
intermittently told they were not allowed to use a control they use every
day. `getAdminContextResult()` keeps the reason: `unauthenticated` (401,
retryable), `unavailable` (the profile read errored - anything but
`PGRST116`, which is a real "no such row"; 503, retryable), `forbidden`
(403, and deliberately still opaque so a limited admin cannot map what
exists beyond their access). `getAdminUser` and `getAdminContext` keep their
`null` shape, so every route built on them is unchanged; a route that can
act on the difference takes the result version instead. A client may retry a
401 or a 503 **once** - both are answered before anything is written, so
there is nothing to duplicate - and must not retry anything else.

Admins additionally carry a scope (`profiles.admin_scope`: `full`,
`operations`, `finance`, `clinical` - see `src/lib/adminScope.ts`), which
decides which dashboard sections they can open **and at what level**. A
`(scope, section)` pair is `none`, `view` or `manage`, and the middle value
is the point: a desk often needs to read something it must never change.
There is deliberately no "write only" - a dashboard cannot let somebody
change a row they are not allowed to see, so the third box a permissions
matrix usually draws is one this product has no honest meaning for.
**`requireAdminScope(section)` asks for `manage`**, which is what makes
`view` real rather than a label: every route guarded by it is a POST that
changes something, so a section granted at `view` is read-only at all **119** of
them without one being edited (`grep -rl requireAdminScope src/app/api
--include=route.ts | wc -l` -- 119 of the 122 admin routes, the three
exceptions being reads: `export-pdf` and the two purchase-detail routes), and the level cannot be widened by a screen
forgetting to hide a button. `scopeCanOpen` (view or manage) decides what
renders; `scopeCanManage` decides what a control may do. One grant is
`view` today - **finance reads Sessions** - because the question finance
actually asks ("what was this ₹1,200 for?") was answerable only by asking
somebody else, while handing finance the section outright would let the
person reconciling the books cancel the sessions they are reconciling.
**Every** admin route guards
with `requireAdminScope(section)`, not `getAdminUser()`; the sidebar hiding a
section is presentation only, since a session cookie can call any route
directly. The section is chosen by the capability, not by where the button
happens to sit - a refund is `money` even though its button lives on a
Catalog screen. And a guarded route needs the UI to match: a control an
admin's scope cannot call must not render, or they get a 403 with nothing
to explain it. `ProfileSessionList`, `SessionDetailDrawer`, the two
purchase detail modals and the Partners screen's revenue-share editor and
its two share figures take `canSeeMoney` / `canManageSessions` for exactly
that reason -- Partners sits on People, which every scope opens, while
`update-hospital-revenue-share` is a money route.

**Every scope opens on its own dashboard, and one module decides all four.**
`src/lib/adminHome.ts` returns the headline, the figures and the access note
for a given scope, and the To-do list, and the dashboard page renders what it
returns. Two rules hold it together:
1. **The number is the list.** `todoTotal(buildTodo(...))` is the only count
   of waiting work, over the rows this desk is shown. A total of every queue
   once read 23 to a clinical admin over a list of four.
2. **A desk is told only what it can clear, and linked only where it can go.**
   A row counts by its `workSection`, every link is built through the scope
   table, and a money figure is not merely unlinked for a scope that cannot
   open Money: the page does not compute it. The dashboard's global search is
   filtered the same way.
Ordering is emphasis, never permission: a desk's own kind of work comes first
among equally urgent rows and **nothing is removed**, because what a scope may
work is the routes' decision.
**Activity is the one exception, and it is deliberate.** A queue is work
waiting on somebody, so hiding one would hide their job; a log is a record of
what other people did, and the clinic's decision is that a desk reads its own.
`src/lib/activityScope.ts` holds it: an entry is visible to a limited scope
only when the action's **domain** is a section that desk can work *and* the
**actor** sits at that desk. A Master Admin is unfiltered. The domain map is
taken from the `requireAdminScope("...")` each action's own route guards with,
so the feed cannot offer a row whose screen the reader is refused at, and
`activityScope.test.ts` fails when an action in the audit union has no entry.
The actor half has a cost worth knowing: in a small clinic the Master Admin
does most of the work, so these feeds run sparse -- which is why a scoped
reader is told the list is their desk's rather than being shown an empty
screen that reads as "nothing happened". What a queue
*count* reads, though, is `manage` and not merely open: a queue is a piece of
work, and finance reads Sessions without being able to assign one, so an
unassigned session is not waiting on them - counting it there would put a
figure on their Today screen that nothing they could do would ever bring
down. **Every dashboard names itself, once, at every width** -- `Master Admin`,
`Operations`, `Finance`, `Clinical`, from `ADMIN_SCOPE_LABELS`: at the top of
the side menu, over the page title while that menu shows icons only, and in
the bar on top of a phone. It used to say so twice on a laptop. Four dashboards that all
said "Admin Panel" and differed only in which sidebar entries were missing
made an admin infer which one they were on from an absence. That label set
is **one set, doing three jobs** -- the entries in User Access's Account
type picker, the access level on an existing admin's row, and the name on
the dashboard -- which is why `full` reads "Master Admin"
rather than "Full access": as a permission both work, but only one is the
name of a desk somebody sits at, and every user-facing string that used to
say "full-access admin" says Master Admin now (the QA plan quotes those
verbatim, so it moved in the same change). **Creating one of those admins is one dropdown.** User Access's Account
type picker lists all six in two groups -- Clinic (Patient, Therapist) and
Back office (the four scope labels) -- rather than an "Admin" entry that
reveals a second Access level select once chosen. Hiring somebody into
Operations meant picking a word nobody uses and then finding a control that
was not on screen a moment earlier, in the one place where the four desks
are otherwise named consistently. The option value carries both halves
(`admin:operations`) because the route still takes a role and a scope: one
control over two fields, never a new concept in the database, and the
full-only check in `create-account` is what actually stops a limited scope
minting an admin -- the group being absent from the picker is presentation.
A limited scope additionally gets
an access note (`AdminAccessCard`) naming which sections its name comes to
-- the sections are correctly hidden already, and this is the sentence
saying they were hidden on purpose. The note carries no scope name of its
own: the brand and the header are both on that screen already. Add a screen to a scope's landing by editing that
module, not the page; `src/lib/adminHome.test.ts` asserts the two invariants
above over all four scopes.

`getAdminUser()` and the proxy's admin branch both refuse a suspended admin
(`profiles.active`). They deliberately do **not** check `approved`: an admin
is promoted by hand rather than through the signup queue, so gating on it
would lock out the people it protects. Only a `full` admin can change
scopes or mint another admin, nobody can change their own, and the last
`full` admin cannot be narrowed - otherwise a single mis-click locks
everyone out permanently.

Every mutating admin route records what happened via
`recordAdminActivity()` (`src/lib/adminActivityLog.ts`), and every action in
the `AdminActivityAction` union has a caller - that used to be true of only
16 of them, which left the largest money move in the app (`payout.settle`)
unattributed. Adding an action without a caller, or a mutating route without
a call, puts the log back where it was. A QA sweep found a quarter of them writing nothing -
including the route that changes a patient's sign-in email - so the rule is
now checked by counting rather than trusted: every admin route that inserts,
updates or deletes has a call, and the three that do not (`export-pdf` and
the two purchase-detail routes) are reads. A generated password never goes in
`details`: the log is readable by every admin, so who reset what and when is
the part with audit value. The call goes **after** the route's CAS claim,
so the log cannot record a settlement or cancellation that lost its race. It is best-effort
and never throws: an audit write failing must not block the action it
describes, same posture as the Meet-sync rule below. `admin_activity_log`
has a select policy and deliberately no insert policy, so the service-role
client is the only writer and the log is append-only from any session.

- **Two ways to a new password, and each asks for exactly what proves
  who you are.** *Change password* on every profile (`AccountSecuritySection`,
  all four roles) needs the **current** password: `/api/change-password`
  checks it with a throwaway sign-in that never touches the request's
  cookies, rate-limited per account (`passwordChange`, closed on failure),
  then sets the new one with the service role. *Forgot password* (the
  patient, therapist and hospital sign-in cards, and "Email me a reset link"
  on the profile) emails a link to `/reset-password`, which needs no current
  password because the inbox is the proof. **`/reset-password` shows its form
  only to somebody who arrived through a link** that was really exchanged
  in this tab (a code, a token hash, or a `type=recovery` fragment; a
  sessionStorage mark keeps it across a refresh). The browser Supabase
  client exchanges a `?code=` itself during init, so the page cannot judge
  by its own exchange: it reads the address at first render and counts the
  code as exchanged when the client has since stripped it
  (`src/lib/recoveryArrival.ts`). A code still in the address -- typed, or
  a link requested in another browser, which has no verifier here -- never
  opens the form for a session that was already signed in. The
  emailed link itself carries a token hash, not a PKCE code: each Supabase
  project's "Reset password" template is `supabase/templates/recovery.html`
  (`STAGING.md`), because a PKCE link only works in the browser that asked
  for it and a patient opening the email on their phone got "expired": typed in while signed in, it sent a person to set a
  new password without the current one. The admin sign-in has no
  pre-auth "Forgot password?" by decision (`AdminLoginCard`): another admin
  issues a set-password link. Supabase's own `updateUser({ password })`
  still accepts any live session from the browser; turning on **Secure
  password change** in the Supabase dashboard (Authentication -> Providers ->
  Email) closes that at the source. Guard: `e2e/password-flows.spec.ts`.

- **Phone sign-in is for patients, therapists and hospitals; an admin is
  never sent a code and a code-started session never opens the back
  office.** Built and switched off (`phone_login_controls`, Settings ->
  Sign-in & Security; `src/lib/phoneLogin.ts`). `/api/auth/phone/send` asks
  Supabase to text a code only when `phone_login_account()` (security
  definer, service role only) finds the number **verified** on an active
  patient, therapist or hospital account, with `shouldCreateUser: false`; an
  admin's number, an unknown one and an inactive account all get the same
  200 and the same `NEUTRAL_SENT` sentence and no code -- the reply never
  says who is registered. Rate-limited per caller and per number, closed on
  failure (`phoneCodeSend*`). `/api/auth/phone/verify` checks the code with
  the cookie-bound client, then signs straight back out anybody whose role
  may not use it (an admin above all), answering like a wrong code (401).
  And because Supabase's own API is reachable with the public key,
  **`getAdminContextResult` refuses any admin session whose JWT `amr` shows
  `otp`** (`sessionUsedOtp`; an unreadable claim counts as not, so a
  malformed token never locks out the clinic). A number is linked only
  through a verified phone change from the profile (`updateUser({ phone })`
  + `verifyOtp` `phone_change`), never set from a form field. Forgot
  password -> "Text me a code instead" signs in with the code and sets the
  same sessionStorage mark an emailed link does, so `/reset-password` shows
  its form. The sign-in pages read the switch at request time
  (`phoneLoginOffered`, `connection()`); a failed read is "not offered".
  Local stack only: `supabase/config.toml` answers three fictional numbers
  with a fixed code and sends nothing. Going live: `docs/auth/PHONE-SIGN-IN.md`.
  Tests: `phoneLogin.test.ts`; `e2e/phone-login.spec.ts`.
- **The stats page door checks a hashed identity on the server, counts
  every try, and says "we couldn't check" rather than "wrong".** `/stats`
  (stats.moverestorephysio.com once the domain points at it) shows one
  field, "Type in your identity"; behind it is the stats page (the Bento
  board, below) with a "Close the door" button. Everything is one row, `stats_door_controls`, read on
  its own and never through `SITE_SETTINGS_SELECT`, because `site_settings`
  is readable by anybody and this row holds a secret: Settings -> Who gets
  in -> Sign-in & security -> Stats page door (`/api/admin/stats-door`,
  `requireAdminScope("settings")`, audit row `stats_door.set` naming what
  changed and never the identity). The rules are `src/lib/statsDoor.ts`
  (runs in the browser too, so nothing secret in it) and
  `src/lib/statsDoorSecret.ts` (scrypt with a per-row salt, compared in
  constant time; the HMAC-signed pass).
  - **The default identity is `123456`, in code, until an admin sets their
    own -- except on the live site.** A row with no hash accepts it, and the
    admin screen says "Default · 123456 · change it before you share the
    page". On a production deploy (`VERCEL_ENV=production`, the signal
    `razorpayApiBase.ts` uses) the placeholder is refused instead
    (`statsDoorNotSetUp`): the route answers 503 `not_set_up` without
    counting a try, the page shows "This door isn't set up yet." and honours
    no pass, and the admin screen says "Not set · the live door opens for
    nobody until you set one". Staging and previews keep `123456`. A new
    identity must be 6+ characters and may not be the placeholder; it is
    hashed in the route and never stored or logged as typed.
  - **A new identity closes every door it opened.** The pass cookie
    (`mr_stats_door`, httpOnly, 12 hours) is signed with `cookie_key`, which
    the route replaces whenever the identity changes. Nothing else has to
    be revoked.
  - **Every try is written before it is answered, and the pause is counted
    from that log.** `stats_door_attempts` (append-only by trigger; the
    caller's address only as a SHA-256) holds every try; the configured
    number of wrong tries from one address inside the configured minutes
    pauses that address (429 with `Retry-After`), right identity included.
    A try that cannot be written is refused with a 503 rather than let
    through uncounted. Above that sits the coarse `statsDoor` rate limit,
    closed on failure.
  - **A check that could not run is not a wrong identity.** An unreadable
    row shows the door with "We couldn't open the door just now", never the
    page and never "No such identity."
  - **"Also ask for an admin sign-in" makes the door a 404 to everyone
    else.** When on, only a signed-in admin who can open Money sees the
    door at all; the page and the route say nothing about who it is for.
    Off by default; recommended once the page shows real figures.
  - **Behind the door is the Bento board, and every figure is one the back
    office already holds.** The sections stand in
    groups, by what somebody came to find out (`BENTO_SECTION_GROUPS`, `?s=`): *Now*
    (Today, Live View), *People* (Visitors, Registrations), *Analytics*
    (Dashboard, Reports), *Clinic* (Sessions, Money, Prices & areas),
    *Checks* (Safety & privacy, Messages & system, Settings in use). An
    address from before the groups opens the section that took its place. A section's small count is how many
    wait for somebody (`bentoBadges`) and is not drawn at zero or when it
    could not be read. One set of filters for every widget
    (a time range, `?mode=online|home`, `?country=india|abroad`; India is
    `pricing_country` null or `IN`) and a widget's own override
    (`?f_<widget>=mode.country`). The time range is one button
    (`RangePicker.tsx`, its rules pure in `statsRangePicker.ts`): quick
    ranges in a rail -- Last 15 minutes, hour, 6 hours, 24 hours
    (`?range=15m|1h|6h|24h`, back from now, against as long before),
    Today, Yesterday (`?range=yesterday`), Last 7, 30, 90 days, All time
    (`?range=today|7d|30d|90d|all`) -- which apply in one click, and a
    custom range picked on two months (one in a narrow panel, a sheet from
    the bottom on a phone) or typed as days and times, then applied:
    `?range=custom&from=&to=`, each end a day (`YYYY-MM-DD`, its midnight or
    the end of it) or an IST minute (`YYYY-MM-DDTHH:MM`), and `to=now` for
    "Until now". Presets run in whole IST days ending with today; "Today"
    and "Yesterday" compare with the same weekday the week before, anything
    else with as long just before. A custom range must start inside the
    last 90 days (`CUSTOM_RANGE_MAX_DAYS`, the logs' read window), end by
    the end of today and start before it ends; anything else, unreadable
    or hand-edited, falls back to Last 30 days, the range the page opens on
    (`DEFAULT_BENTO_RANGE`, `parseBentoFilters`), and the
    picker refuses it with the same check before Apply. Google Analytics
    and Search Console reports are kept per whole-day preset only
    (`bentoDayPreset`), so on a window of hours, Yesterday or a custom
    range their widgets say which ranges they need rather than show
    another range's figures, and the picker says so as it is chosen. The
    **That button is the page's only date control:** a card whose figures are
    about a stretch of time follows it (`bounds`, or `logBounds` for the logs,
    which say so when they reach back less far) and never has Today / 7D /
    30D buttons of its own. A figure that is a state rather than a stretch
    (what is owed, who is waiting, still to refund) ignores it. The
    mode and country sit behind one "Filters" button and show as removable
    tags; "Copy link" copies the address, which
    already holds every filter (the link still asks for the identity).
    A headline figure says how it moved against the period before
    (`compareFigures` in `statsCompare.ts`: ▲/▼ with a percentage, "Up from 0", "No change", read aloud as "Up 12% vs ..."), coloured by whether up is
    good for that figure, and some carry a small trend line. Every chart is drawn by one component (`Chart.tsx`) and needs the words for
    what its height counts and what its bottom is (`unitLabel`,
    `axisLabel`, required by the type): it names the picked bar's value and
    time on hover, tap or the arrow keys, its highest point, its total,
    average and best (`chartFacts`), and lists every value under "See every
    day as a list". No chart goes on the page without them.
    Each widget's ⋯ menu holds Expand (a dialog), its own filter, "Download as CSV" and, on Today, "Remove from Today" with Undo. "This month's goals"
    (`statsBentoGoals.ts`, maths in `statsGoals.ts`) sets the IST calendar
    month's money in (captured plus cash at the door) and completed sessions
    against the goals on the door's row (`goal_money_paise`,
    `goal_sessions`, set on Settings -> Sign-in & security -> "Stats page
    goals and weekly summary"), with a line where an even pace would be by
    today and the words "On pace", "Behind" (and what each day left needs)
    or "Goal reached"; it ignores the page's range and filters. With no goal
    set it says so, and never says where goals are set. The page reads only
    the goal columns of that row, never its secrets. On a phone, Home as
    shipped stacks its essentials most urgent first (`BENTO_HOME_COMPACT`,
    `bentoPhoneStack`): the elements move, not CSS `order`, so the keyboard
    meets them as seen. Above the sections a phone shows the site's name, a
    refresh and one "More for this page" menu holding everything else
    (filters, report, edit, copy link, names, dark mode, close the door);
    a bar
    at the bottom holds Today, Visitors, Registered, Dashboard and More,
    which opens every section in its groups. Only a section's first few cards stand
    open (`phoneOpenCount`), the rest are closed lines a tap opens.  Chart colours come
    from one palette checked for colour-blind separation in both themes
    (`--c-*` in `stats-bento.css`), and every mark is named in text. "Your cards", under Today, ships five (`BENTO_HOME`): sessions today,
    no therapist yet, the month's goals, what you owe and what patients owe. Everything else is `BENTO_NOT_HOME`: one click away
    in its section, or added with "Edit". "Edit" (Today only)
    arranges it on a copy -- drag or arrow buttons to move, S/M/L/Full,
    remove, "Add cards" from any section, "Reset to default" -- and Done
    keeps it in that browser's `localStorage` (`mr-stats-home`; the older
    pins in `mr-stats-pins` are folded in once), as is the dark theme. The
    layout rules are pure (`HomeLayout` in `statsBento.ts`); a stored layout
    is read defensively. A Home as shipped keeps the phone's shorter list;
    an edited one shows exactly what was chosen on every device.
  - **"Create report" as a PDF is the admin data export's document, built
    on the server.** `POST /api/stats-report` takes only the filters and the
    sections, checks the door exactly as the page does
    (`checkStatsDoorPass`: 503 unreadable or not set up, 404 when the door
    also asks for an admin sign-in the viewer lacks, 401 without a valid
    pass), re-reads every source and typesets the figures with
    `buildTablePdf` (`tablePdf.ts`: the same letterhead, table and footer
    as every admin export), one row per figure (`statsReportRows`, a chart
    as its total and highest point). It always prints initials: a document
    leaves the page, and full names are a logged, 15-minute, on-screen
    reveal. Bounded by the `statsReport` rate limit. The CSV is still built
    in the browser from the figures on screen, with a formula guard on
    every cell.
  - **The page says when it is loading, and when it couldn't load.** A
    browser with a valid pass gets a grey skeleton of the board while the
    sources are read: a `Suspense` fallback inside `page.tsx`, after every
    check that can answer 404, because a route `loading.tsx` would start the
    stream first and turn that 404 into a 200 for everyone. A filter, a
    refresh or a retry runs a thin bar across the top. The header's refresh
    button reads again and, when nothing new came back (offline, a failed
    render, 20 seconds), says "Couldn't refresh · figures from <time>"
    rather than leaving old figures looking new. A widget with nothing to
    show says which of three things it is -- no rows yet, a failed read
    (with "Try again"), or a source not connected -- by icon and words. The
    Google Analytics widgets say how fresh their kept reports are ("as of
    <time> IST"), and every screen says the dates
    it covers, the time it is up to and "IST" (`periodText`).
  - **Today, Visitors and Registrations are lists of people, and every row
    says when, from where and how it ended.** `statsPeople.ts` (pure) builds
    them from the site's own visit record (`docs/rules/public-site.md`, "The
    visit record") joined to registrations, bookings and payments made
    during the visit; a booking is told under one visit only. Today's
    figures are today's whatever range the page is on; Visitors opens on
    today, Registrations on the page's range, and neither follows the mode
    or country filter. Somebody not signed in is "Visitor 4831"
    (`visitorNumber`, from a hash): the browser's id never reaches the page.
    A visitor who refused analytics is in the count and never in the list,
    and the screen says how many. The newest 200 are sent (`PEOPLE_ROWS`).
    The lists and Settings in use are on screen only: never in the PDF or
    the CSV.
  - **A visit is counted one way, on every screen** (`statsVisits.ts`): a
    row of the site's own record, refused ones included. Days before the
    record began come from Google's daily report where it is connected, the
    day it began is the larger of the two and never the sum, and the card
    says from which day the count is the site's own. Live View, Today, the
    Dashboard and the Reports all call it, so no two can differ.
  - **Reports are cards of the page under the words of a question**
    (`statsReports.ts`, `?s=reports&r=<card>`): the same card as on the
    Dashboard, full width. A card that lives only there must be in the list
    (`statsReports.test.ts`), or nothing opens it.
  - **Settings in use says what each setting is now and what it changes**
    (`statsSettings.ts`). It reads through `parseAdminSettings` and is
    "couldn't read" when that failed, never the defaults passed off as the
    clinic's. It shows no secret, says only whether a service is connected,
    and never says where a setting is changed.
  - **Analytics counts one way, and every card on it covers the same
    stretch.** `statsBentoAnalytics.ts` (its line charts' points and scale
    pure in `statsSeries.ts`) reads the page's range, filters and
    comparison like any section. Sales are money that arrived, by when it
    arrived: captured online payments plus cash taken at the door. *Sales before discounts* add back what a promo code took off (`discount_paise`, once per
    session however many payments it took); *total* is that less
    discounts less processed refunds, so a point of the chart may go below
    zero and is drawn there; a figure below zero compares as "Higher" or
    "Lower", with no percentage. The average is what was received per payment. *Returning* is a patient's second payment
    or later, within the filters that are on; *completed* leaves out
    no-shows, as the goals do. *How many finish paying* is checkouts paid over checkouts opened; a point with none is a gap, never 0%. A rate or
    an average takes five to seven days to a point from 14 days up,
    because one payment a day is only ever 0% or 100%. Visits come from the one shared count (below). "All time" means the last
    90 days for them and says so, and nothing is compared with days nobody
    counted. A first page is named
    from an allow-list of public pages; anything else is "Other". Patients
    who came back always covers the last six months. The bars are this stretch and the short marks the stretch before, both named
    with their dates; every point reads by pointer, finger or arrow keys, and the CSV
    carries them all.
  - **Live View is always today, everyone, and reads itself.** `?s=liveview`
    (`LiveView.tsx`, `LiveGlobe.tsx`, loaded only when opened) asks
    `GET /api/stats-live` every ten seconds while the tab is in sight. That
    route checks the door pass on every call exactly as the page does (401,
    or 404 where the door also asks for an admin) and reads today's rows
    only (`statsLiveServer.ts`); the figures are pure in `statsLive.ts`, and
    sales come from the same `salesOf` as Analytics so the two agree.
    *Right now* is the last five minutes everywhere on the page
    (`seenSince`): followed visits, cookie answers and signed-in activity,
    each person once; someone who declines analytics and does not sign in
    is counted as a visit but cannot be seen as here now. *What people are doing* covers ten minutes, counts people from the
    site's own bookings and payments (Google's realtime report fails for a
    question by event), and each step is part of the one before it. A source that failed is "couldn't read",
    never a smaller figure; after 35 seconds without an answer the screen
    says its figures are delayed. A dot is a town or a country and how many,
    never a person: an order sits in its home visit's city, else the middle
    of the country it was priced in. **Land is drawn as dots and no country
    border may be added**: the open map data draws India's boundary
    differently from the Survey of India. The dots and place names are
    generated by `scripts/build-globe-data.mjs` (Natural Earth; GeoNames,
    CC BY 4.0, whose credit on the globe must stay). Anything that turns by
    itself has a stop button and stays still under reduced motion.
  - **How it is built.** `src/lib/statsBentoServer.ts` reads every source
    in parallel with the service role, each one on its own: a failed or
    cut-short read is `null`, and only the widgets that need it say "We
    couldn't read this one just now" -- never a smaller total, and never
    the whole page. Logs are read for the last 90 days, message logs for 8.
    The widgets are pure builders over those rows (`statsBentoMoney.ts`,
    `statsBentoSessions.ts`, `statsBentoLive.ts`,
    `statsBentoAnalytics.ts`, assembled in
    `statsBentoWidgets.ts`, which turns a builder that throws into that
    widget's "couldn't read"), drawn by one renderer
    (`src/app/stats/BentoBlocks.tsx`). Profit & loss reuses
    `buildStatsSnapshot` (`src/lib/statsOverview.ts`) over
    `src/lib/statsDataServer.ts`, given the page's own range as its span, so
    it matches Admin -> Money -> This month
    for the same days to the paisa.
  - **A balance here is the admin's balance, from the same sum.** *You owe*
    is therapists net of the cash they hold plus hospitals' shares
    (`statsOwed.ts`, over the payout and settlement maths the admin uses), so
    it equals Admin Home's *You owe*; *Patients owe* is
    `computeClinicReceivable`. Neither follows the page's range. *Money out*
    is therapists and hospitals paid, expenses, and every refund that reached
    a patient (`everyRefund`). One that cannot be worked out says so, never
    ₹0. *Online payments* counts each time somebody went to pay, by how it
    ended; cash at the door is money in and is not one of them. Every column
    the page selects must be in `schema.sql` (`statsBentoColumns.test.ts`):
    one that is not fails the whole read, which is how two money cards once
    went blank.
  - **A section closes its rows, and quiet cards go last.** `SECTION_ROWS`
    sets which cards share a row, `bentoFillRows` widens the last so none is
    left short, `bentoTabletSpans` does the same two across.
  - **A card with little to show is one line, and a row of zeros is a
    sentence** (`statsBentoCards.ts`). `tidyBlocks` drops figures, bars and
    charts that are all nought, so a card left with only words is a plain
    line ("Nobody is waiting", `isQuietWidget`). A small card, or one much
    shorter than the card beside it (`closeHoles`), is closed to its title
    and one sentence and opens with a press (`cardShape`, `widgetSummary`; a
    builder's `brief` is that sentence when the first figure reads badly
    alone). Closed ones come after the full ones, urgent first, then
    waiting. Home's own cards, the headline figures and one that could not
    be read are never closed. On a page of nothing but small cards they
    stand open.
  - **A colour on the stats page says something.** Rose is urgent, amber is
    waiting, green is checked and fine; every other tile, dot and bar is
    plain, or a chart's own palette colour telling series apart. Nothing to
    check is grey, never green.
  - Sources not connected are named once, on one "Not
    connected yet" card, not on a card each. A Home somebody arranged keeps
    their order and widths. No text under 13px, nothing to press under 44px.
  - **Names are initials, built on the server, unless an admin shows them --
    and every reveal is logged first.** A person reaches the page only
    through `person` / `therapist` (`src/lib/statsBentoCommon.ts`), which
    mask ("A••• R•••", "Dr. K••• S•••") unless the render was asked for names.
    It is asked only for a signed-in admin who can manage People
    (`scopeCanManage(scope, "people")`), and only that admin sees "Show
    names" on the page and in the ⋯ menu of each widget with names. Showing them is
    `POST /api/admin/stats-names` (`requireAdminScope("people")`, a valid
    door pass required): it writes `stats.names_revealed` to
    `admin_activity_log` (append-only by trigger) and gives the pass only
    if that write succeeded -- otherwise 503 and names stay hidden. The pass
    (`mr_stats_names`, httpOnly, 15 minutes) names that admin and is signed
    with the door's `cookie_key`, so a new door identity ends it, and the
    page honours it only while the same admin is still signed in: copied to
    another browser it shows initials. `DELETE` hides names again, and so
    does closing the door. The Admin activity widget counts the reveals.
    No
    email, phone, message, note, Meet link (reduced to "has one") or trusted
    code value is read for the page. Partner hospitals show their
    organisation's name and sessions their session code. A profile change
    request shows which fields, never the new values. Until the site has followed
    visits of its own for the range, visitor locations and traffic sources come from Google Analytics through read-only access (a service account, or an OAuth refresh token for a person who can see the property)
    (`googleAnalyticsServer.ts`; `GA4_*`, server-only) and are aggregates
    only -- cities, countries, channels, counts; no user or client id is
    requested. Unset, the GA widgets say it is not connected; a failed
    read says so, never a zero. Google search performance (clicks,
    impressions, click rate, position, top queries, pages, countries,
    devices) comes from Google Search Console the same way, read-only and
    aggregate (`searchConsoleServer.ts`; `GSC_*`, server-only, signing in
    with the `GA4_SERVICE_ACCOUNT_*` pair, or with the GA OAuth client and
    Search Console's own `GSC_OAUTH_REFRESH_TOKEN`, when no `GSC_*` one is
    set; Analytics' refresh token is never reused). Its
    four reports follow the last 7, 30, 90 days and All time only
    (Search Console runs two to three days behind and has no "today");
    Today, a window of hours, Yesterday and a custom range say so. A page under `/admin` or `/stats` is never listed. A fifth widget,
    "Pages Google has indexed", asks Google's URL Inspection API about each
    sitemap page (one call a page, 2,000 a day allowed) once a day per
    server, after the page is sent (`after`), so the page never waits on
    it: until the first answer lands it says it is checking, a page whose
    check failed is "couldn't check" and is left out of the count, never
    counted as not indexed, and not one page checked is a failed read.  The page names no back-office screen or path and links
    into none for a door holder: whoever holds the identity may not be an
    admin. Only a signed-in admin gets links from a figure to the admin list
    it counts (`STATS_DRILL` in `statsDrill.ts`: the headline figure, the
    widget's menu and the expanded view, opening in a new tab), and only to
    screens that admin's scope opens (`statsDrillLinks`, through
    `visibleScreenKeys`); everyone else's render carries none.
  - **Where it is.** The header names only the site the figures come from,
    one label, never a switch between the two: "Staging · test data" in
    amber on staging, "Production" in green on the live site (from
    `NEXT_PUBLIC_SHOW_DEBUG_NAV`, the debug bar's own signal); each
    deployment reads its own database. Today and Visitors re-read once a
    minute while the tab is visible.
  - The page stands alone (`isStatsRoute`: no Navbar, no Footer) but keeps
    the debug bar, and is `noindex`.
  Tests: `statsDoor.test.ts` (the names pass too), `statsOverview.test.ts`, `statsBento.test.ts` (picked dates and the time range too), `statsBentoColumns.test.ts`, `statsBentoCards.test.ts`, `statsOwed.test.ts`, `statsRangePicker.test.ts`, `statsCompare.test.ts`, `statsDrill.test.ts`, `statsGoals.test.ts`, `statsWeekly.test.ts`, `statsPeople.test.ts`, `statsVisits.test.ts`, `statsReports.test.ts`, `statsSettings.test.ts`; `e2e/stats-door.spec.ts`; `/stats` is in the
  accessibility scan's `PAGES`.
- **The phone widget reads a private sheet, never this site.** A phone
  widget has nowhere safe to keep a password, so the site is not opened up
  for one. Every 5 minutes (pg_cron `stats-widget` -> `/api/cron/stats-widget`,
  the same `CRON_SECRET` door as the sweep, `src/lib/cronAuth.ts`)
  `statsWidgetServer.ts` writes today's totals to one private Google Sheet,
  and the owner's widget reads that through their own Google sign-in.
  - **Totals and times only.** No name, contact, condition, address, id or
    session code is read for it or written; the one thing about a single
    session is when the next one starts. Anything more needs the owner's yes
    first: whoever the sheet is shared with can read it.
  - The figures are pure in `statsWidget.ts`. Sales come from `salesOf`, so
    they match `/stats`. The comparison does not: the widget sets today
    against yesterday by this time, `/stats` against the same day last week.
    Google runs behind on today, so its "yesterday" stops at the last hour
    it has reported.
  - An unreadable figure is an empty cell, never a zero, and the whole range
    is rewritten each time, so nothing old can pass for today's. The widget
    finds a row by its name: rename one only together with the widget.
  - The account has settings of its own (`STATS_WIDGET_*`), set on production
    only. In `GA4_SERVICE_ACCOUNT_*` it would take over Google Analytics'
    sign-in, which does not know it. Unset, the job answers "not-set-up".
  - Tests: `statsWidget.test.ts`, `e2e/admin-maintenance-sweep.spec.ts`
    MS-001 and MS-004.
- **Rate limiting is Postgres, not Redis, and it fails open.** 173 route
  handlers had nothing throttled. `src/lib/rateLimit.ts` holds the named
  limits and the pure judgements (which caller a request counts against, how
  long they are held off, what they are told); `rateLimitServer.ts` is the
  one enforcement call; `check_rate_limit()` in `schema.sql` is the counter.
  Five things decide the shape:
  1. **The database is the store**, because this deployment has no worker and
     no Redis, and an in-memory counter resets on every cold start and
     disagrees between concurrent serverless instances -- which is the same as
     not having one. Adding Upstash would mean a dependency, an account and
     two more secrets before a single request could be refused.
  2. **A fixed window derived from the clock, with no expiry column.** Same
     reason a pending session suggestion writes no "expired" status: a row
     recording the passage of time needs a sweep. A counter for a window that
     has passed is never read again, and is deleted by the next call for its
     own bucket -- that per-bucket delete is the whole of the cleanup and is
     what keeps the table at one row per *active* bucket.
  2b. **It is counted AFTER the request's shape is checked, not before.**
     This reverses where a limiter usually goes, and the reason is that the
     limiter is the expensive half: it costs a database round trip where the
     validation above it is a trim and a regex. Counting first meant every
     malformed request bought a write -- so the app absorbed junk *worse*
     than validating first does -- and it meant a person correcting a phone
     number spent an allowance meant for abuse, then met a refusal worded for
     somebody who had already succeeded. Nothing is read or written before the
     count either way, so a refusal still costs the caller nothing.
  3. **The count is an insert-on-conflict, not a read then a write.** The
     unique index serialises two simultaneous calls, so a cap of 5 means 5
     while five requests are in flight -- the same reasoning as
     `claim_promo_code` taking a row lock. It counts the hit even when it
     refuses it, or a caller who keeps trying holds their own window open.
  4. **It fails open.** A limiter whose own query fails and then refuses the
     request has turned a blip into a checkout outage, which is worse than
     the burst it would have stopped -- the direction `contact_scan_mode`
     fails, and the opposite of `contact_masking_enabled`, because the safe
     answer differs by what is at stake. Logged, never silent. The limits
     marked `onCheckFailure: "closed"` (the enumerable lookups) refuse
     instead, and a **thrown** failure takes the same direction as a
     returned error - it used to allow the request unconditionally, so a
     dropped connection opened exactly the limits meant to stay shut. **No
     identifier is the same case**: with neither `x-real-ip` nor
     `x-forwarded-for` (local dev, or any host that does not set them) the
     request is allowed rather than filed under an invented key, which would
     put every visitor in one bucket and let the first thirty lock out the
     thirty-first.
  5. **Keyed on the account where there is one.** An IP can be rotated and a
     user id cannot, so the checkout limit sits *below* `auth.getUser()` and
     passes `user.id`, falling back to the IP for the anonymous quote and
     promo preview that `checkoutQuote` deliberately answers. `x-real-ip` is
     preferred over `x-forwarded-for` **only where a trusted hop writes it**:
     on Vercel, on a dev server, or with `RATE_LIMIT_TRUST_X_REAL_IP=true`
     (`trustRealIp()` in `rateLimitServer.ts`). Elsewhere a caller sends their
     own on every request and would get a fresh bucket each time, so it is
     ignored. On Cloudflare Workers `cf-connecting-ip` comes first, and only with
     `RATE_LIMIT_TRUST_CF_CONNECTING_IP=true` (wrangler.jsonc sets it):
     Cloudflare overwrites that header, but off Cloudflare the caller picks
     it, so the same rule holds. Where it falls back to the
     forwarded header it reads the list from the **right**. A proxy
     *appends* the address it saw, so the leftmost entry is whatever the
     original caller claimed and the rightmost is the only one a trusted hop
     actually observed. This used to take the leftmost -- its own comment
     said why that was unsafe and then did it anyway as the fallback -- so
     on a host that does not set `x-real-ip`, which is precisely the case
     the Public doors check exists to detect, every request was keyed on a
     value the caller chose, each one got a fresh allowance, and every
     public cap was off while appearing to work. How many entries from the
     right to trust is the one thing only the operator knows, so
     `RATE_LIMIT_TRUSTED_PROXY_HOPS` is that number, defaulting to 0 ("the
     last hop is the one I trust") and read **per call** rather than at
     module load -- this module is bundled per entry in the App Router, the
     same reason the identifier stats hang off `globalThis`, so a value
     captured at load in one copy is not the value another copy saw. Wrong
     upward puts several visitors in one bucket, which Public doors reports;
     wrong downward is what this removed, and no setting can reintroduce it,
     since the value is clamped so it cannot walk past the start of the list
     into caller-supplied territory.
  6. **A 429 is not a "no".** This is the rule in `CLAUDE.md` --
     *a check that could not be run is not a check that came back negative* --
     and adding the limiter reintroduced it one layer up, in the two callers
     whose success payload is a negative-capable boolean. `InviteRegisterCard`
     read `valid` off a 429 and told a referred patient holding a good
     registration link that it had **expired**, sending them to ring the
     hospital; `CarePlanOfferCard` read `serviceable` off one and told a
     patient the clinic does **not visit their address**, disabling the pay
     button on a programme their own clinician had recommended. Both now
     resolve three or four outcomes rather than a boolean, gate on `res.ok`
     before reading a field, and on "we could not ask" say exactly that. A
     route whose 200 body carries a boolean cannot be consumed without
     checking the status first -- and the honest state is a third value, not
     a falsy one.
  A new limit is an entry in `RATE_LIMITS` with its own scope -- never a
  number inlined at a route, and never a per-route limit, since the question
  is what is being protected rather than what one handler can take. **One
  scope per flow**, too: `areaLookup` and `referralCodeLookup` were a single
  `publicLookup`, which let a partner hospital checking codes spend the
  allowance a patient needed to find out whether we visit their street.
  Its message carries **no numbers** (the cap and window are configuration,
  and `rateLimit.test.ts` fails a digit) and **no blame** -- a limit is
  reached by a shared office address, a connection retrying or somebody
  correcting a form far more often than by anybody doing anything wrong, and
  "Too many attempts" reads as an accusation to all three. It also says only
  *what happened*: the concrete wait is composed by the caller from
  `retryAfterSeconds` through `rateLimitNotice()`, which is the half that can
  be specific because it is measured. A message that also said "please wait
  and try again" produced "…and try again. You can try again in about 9
  minutes."
  **A public write needs a route to put a limit in.** The Hospitals page
  inserted straight into `b2b_leads` from the browser under
  `for insert with check (true)`, so it had no server-side door to limit, no
  validation beyond its own JavaScript, and nothing bounding a table nothing
  sweeps. `/api/hospitals/inquiry` is that door and the policy and grant are
  dropped at the end of `schema.sql` -- the same move
  `appointments_insert_own` got. Sign-up and sign-in are **not** covered here:
  both call Supabase Auth directly from the browser rather than a route of
  ours, so their limits are the ones set in the Supabase dashboard.
  **The developer's "Say hello" form is the second public write door of this
  kind.** `/api/developer/reachout` inserts into `dev_reachouts`, which has no
  insert policy and no insert grant for `anon` or `authenticated` -- the
  service-role client behind the route is the only writer, which is what makes
  it limitable at all. It runs `parseJsonBody` -> `validateDevReachout`
  (`src/lib/devReachout.ts`) -> `enforceRateLimit(request, "devReachout")` ->
  the `dev_contact_enabled` read -> insert, in that order. Its scope
  (`dev-reachout`, five an hour) is its own, for the one-scope-per-flow rule:
  folded into `publicWrite` it would let somebody saying hello spend the
  allowance a stranger needs to ask the clinic about a partnership, and its
  message has no digits and no blame. The **honeypot** (`website`) is an
  off-screen, `aria-hidden`, `tabIndex={-1}`, `autoComplete="off"` input; a
  filled one is answered exactly like a success and writes nothing, so a script
  learns nothing about what to change. A switch that is off answers **404**, but
  a switch that could not be *read* falls back to the default (on) -- "we could
  not check" is not "an admin turned it off".
- **The guided video assessment has three limits of its own** (phases 7a and
  7b, `src/lib/rateLimit.ts`): `assessmentDisplay` for the companion screen's
  display route and `assessmentRun` for start, the step events and end, both
  keyed on the therapist's account and failing open, and
  `assessmentDisplayRead` (1,500 an hour, keyed on the patient's account, fails
  open) for the companion's three-second polling fallback at
  `/api/patient/assessment-display`, which reads only the patient's own
  display row through their own row-level-scoped client. The display route is
  called on every step and phase change but never once a second - the
  patient's screen runs the clock from a stored start time - so a whole
  assessment is a few dozen calls and the ceiling only bounds a runaway
  client. It has its own scope so a busy session never spends the allowance
  the run's saves need; refusing it mid-test would cost the patient their
  screen, which is why it fails open.
- **Publishing home exercises has its own limit** (phase 7d,
  `exercisePlan`: 60 an hour, keyed on the therapist's account, failing
  open). A session publishes one or two versions and a correction is a new
  version, so the ceiling only bounds a runaway client filling a patient's
  history. The teach route shares the run's limits - `assessmentDisplay` for
  a demo or the patient's turn, `assessmentRun` for a mark.
- **A flag is never an accusation, and never carries a penalty.** The
  detectors (`src/lib/riskDetectors.ts`, vocabulary in
  `src/lib/riskSignals.ts`) run as a bounded lazy sweep after the admin
  Today render - `after()`, a wall-clock budget checked between rules, and a
  five-minute minimum interval, because realtime refreshes that page on
  every booking. Nothing they produce suspends an account, holds a payout or
  hides a therapist: acting on a finding means going to the screen that owns
  that action and doing it deliberately, with its own audit row. That
  separation is what makes a heuristic over clinical data safe to run at
  all, and the Risk tab deliberately carries no action buttons.
  **It carries links instead: a signal is a case that says what happened and
  where to fix it.** `src/lib/riskCases.ts` (pure, tested) groups a subject's
  signals into one case (`groupIntoCases` - a session that broke two rules is
  one thing to look at), explains each in plain words from the session's own
  columns (`explainSignal`: who, when in clinic time, what is missing, why it
  matters, the usual causes) and offers **links to the screens that own each
  fix** - the session drawer (`view=session:<code>`), the patient's page for
  Paid by cash and Pay later, the therapist's page - each with a line saying
  what to do there. The link never performs the action, so the founding rule
  above holds. Evidence shows as label/value lines (`evidenceLines`: names for
  ids, clinic time, rupees), with Copy details for a developer; never raw JSON
  on the card. `view=case:<subjectId>` (`caseHref`) opens one case, and System
  Health's "Delivered sessions with nothing behind them" links to it only where
  an open case exists.
  **A case whose cause is fixed closes itself.** The sweep's first step,
  `resolveFixedSignals` (`src/lib/riskAutoResolve.ts`, its own module so the
  e2e spec can drive it), re-reads each open `completion_without_payment` and
  `early_completion` signal's **own session** - never "the detector didn't
  find it this time", since detectors read a lookback window and an ageing
  session would read as fixed - and `resolutionFor` decides with the rule's
  own threshold. A fixed one moves to `resolved` (compare-and-set, so an
  admin's close at the same moment wins) and gets a `risk_reviews` row with
  `reviewer_id` null and "Resolved automatically: <what fixed it>"; if that
  row cannot be written the status is put back, because a closed case with no
  reason reads as tampering. `resolved` is kept apart from `actioned` so a
  reader can tell a case the data closed from one a person closed. A person
  closes the rest with a reason (`CASE_CLOSE_CHOICES`: I fixed it, Test or
  setup data, Paid outside the app, A known correction, Something else, I'm
  looking into it), sent as `reason` to `/api/admin/review-risk-signal`, which
  derives the outcome from it and stores the note as "<reason>: <note>"; the
  ten-character minimum is measured on what was typed. Labels: Urgent / Check
  soon / Low; Open / Being looked at / Closed - fixed / Closed - explained /
  Resolved.
  **The pattern rules explain themselves too.** `explainPatternRule` covers
  every rule that is not about one session (contact leak and payment-detail
  leak, contact-reveal volume, manual adjustments, plan conversion,
  post-consultation drop-off, pay-later aged / balance high / declaration
  rejected): a headline, the numbers the detector saw with the person's name,
  why it matters, usual causes, and links to the screen that owns the next
  step (the flagged-messages and contact-reveal lists further down the Risk
  tab by `#risk-flagged-messages` / `#risk-contact-reveals`, the activity log,
  Programmes to review, Ratings, Money -> Patients owe, the patient or
  therapist page). A rule with no wording yet falls back to the detector's
  own summary, so a new detector still renders. These close by a person only;
  `AUTO_RESOLVING_RULES` stays the two session rules.
  **"Nothing waiting" is said only after a complete sweep.** The sweep used
  to swallow everything: a detector whose read failed returned "no
  findings", rules the time budget did not reach were skipped, and a read
  that hit its row cap looked complete. Every detector read now goes through
  `checkRead()` (a failed read throws, so the rule counts as failed; a read
  at its cap marks the rule truncated), and each sweep stores its outcome in
  the one-row `risk_sweep_runs` (admin-readable, written by the service role)
  -- failed, unreached and truncated rules and findings that could not be
  written. The Risk tab reads it through `summariseRiskSweep()` and shows
  the all-clear only when it was complete; otherwise it names the rules.
  The budget is 8 seconds: the sweep runs in `after()` and the scheduled
  job, not in the render, and at 2.5s a real sweep with every rule on left
  three unreached. Open signals are read in full; only the closed history
  and the two evidence trails show a newest-200 window, and say so.
  `risk_signals.evidence` stores the ids of the rows that fired a rule
  rather than a score, because an admin who can only see a verdict cannot
  disagree with it. A partial unique index gives at most one **open or
  reviewing** signal per `(rule, subject)` - closing one frees the slot, so
  a repeat after a dismissal is raised fresh, which is correct: it is new
  information. `risk_reviews` is append-only by trigger with a ten-character
  minimum note, since "dismissed" with no reason reads the same as "not
  read". Thresholds live in `risk_rules` and are edited on the tab itself.
  Ten rules are seeded, and the three that need a clinic baseline
  (`plan_conversion_low`, `post_consultation_dropout`,
  `pay_later_balance_high`) ship **disabled** - a threshold invented
  before anyone knows the normal rate fires on everyone or on nobody, and
  the first of those is how a queue stops being read.
  **The findings are scoped by desk; the evidence trails are not.**
  `RISK_RULE_DOMAIN` gives each rule the section that can act on it -- a cash
  variance and a session completed with no payment are money questions, a
  contact leak and an early completion are sessions questions -- and a
  limited desk reads its own. Closing one stays with the Master Admin: the
  review route takes `full` scope only, so the close form renders only for
  it (`canReview`). The reasoning the whole queue used
  to be closed for still holds for the two panels it was really about: the
  flagged messages quote what a colleague wrote and the reveal log names
  every patient contact they opened, so those, and the thresholds deciding
  what fires at all, stay Master-Admin-only (`canSeeTrails`). A desk with no
  rule of its own fetches nothing and is told so, rather than being shown a
  locked screen for a queue holding nothing for them.
  `appointments.completed_at` was added for the `early_completion` detector
  and is stamped only by `complete-session` and cleared only by
  `/api/admin/reopen-session`, which also claims the row on
  `status = 'completed'` rather than writing unconditionally -- reopening
  destroys both sides' ratings, so two admins passing the status check
  together must not both do it. Before that a reopened session kept the
  time of the completion that had just been undone, which is a row reading
  `confirmed` with a completion on it and exactly the evidence the detector
  should no longer see. A row closed before that column
  existed carries null and is skipped rather than guessed at.

- **The platform keeps its own conversations, and leaves evidence when it
  doesn't.** Treatment is paid for through this app, so a patient must never
  be asked to pay another way - and a therapist and a patient who have met
  can agree to carry on privately at a lower price, costing the clinic the
  patient, the revenue and any record that the care happened. Two controls,
  both admin switches, neither of them a policy nobody can check:
  1. **Every cross-role free-text write is scanned**
     (`src/lib/contactLeakScan.ts`, applied through
     `src/lib/communicationFlags.ts`): the suggestion note, a care plan's
     `clinical_rationale` and `instructions`, Pain Map exam answers (which
     reach the patient through the export PDF even though the dashboard
     does not render them), and the patient's own booking notes. Two tiers,
     because this text is **clinical** and a scanner that treats digits as
     suspicious fires on every dose and every exercise prescription: a
     `block` hit (UPI handle, payment link, payment app) refuses the write,
     a `flag` hit (phone, email, social handle, bare URL) is delivered and
     recorded. Phone matching is the Indian mobile shape specifically - ten
     digits starting 6-9, optional `0`/`91` - not a loose digit run, which
     flagged order references. The patient direction is `record_only`: a
     patient is not who this exists to catch, and a 400 at the last step of
     checkout costs a real booking. `site_settings.contact_scan_mode`
     (`off` / `flag_only` / `flag_and_block`) is read in its own call and
     fails **open**.
  2. **A patient's phone is masked on therapist surfaces and their email is
     not loaded at all** (`src/lib/contactMasking.ts`, masked once in
     `therapistDashboardData.ts` where the rows are loaded, so the
     plaintext number is never in the page). The full number comes one
     session at a time from `/api/therapist/reveal-contact`, allowed inside
     a video session's join window or any time on a home visit's own day,
     never for a cancelled session, and every reveal writes
     `contact_reveal_log`. That log write is **not** best-effort: a reveal
     that could not be recorded is refused, unlike the audit log's posture,
     because a reveal with no trace is the one outcome this route must not
     produce. `site_settings.contact_masking_enabled` is read in its own
     call and fails **closed** - the safe answer to "I don't know" is
     opposite for the two settings, and deliberately so.
  `communication_flags` and `contact_reveal_log` are admin-select-only and
  append-only **by trigger**, not only by RLS: every route here writes with
  the service-role client, which bypasses RLS entirely, so an evidence
  record the evidenced party could edit is not evidence. Adding a new
  free-text field that one role writes and another reads means adding a
  `surface` value and a `guardCommunication` call - the CHECK on that column
  is what stops a new field quietly skipping the scan.

- **Only a patient account can book; one account carries one role.**
  `profiles.id` *is* the auth user's id and `role` is a single column, so a
  therapist/hospital/admin session can never also be the patient a booking is
  for. It used to succeed and produce a session that account could never see
  again (each dashboard lists by its own role's column, and `src/proxy.ts`
  bounces a non-patient off `/patient/dashboard`) after money had moved. Both
  wizards render `src/components/booking/WrongAccountForBooking.tsx` instead
  of the form, routing each role to what is theirs: hospitals refer, admins
  use `/api/admin/create-booking`, and a clinician wanting therapy signs out
  and uses a separate patient account. Enforced in three places, all of which
  must stay: the wizards, `isPatientProfile()` in the four purchase routes,
  and `isPatientProfile()` in `/api/appointments/create`. That last one used
  to be a `role = 'patient'` clause on `appointments_insert_own`, back when
  the wizard inserted the row itself; the policy is dropped now and the
  check moved with the insert. Don't add a fifth booking entry point without
  all three.
  **The rule is wider than booking: a patient-dashboard route answers a
  patient.** An audit found three that did not check --
  `/api/patient/dismiss-onboarding` (since replaced by `/api/dashboard/tutorial-seen`, which checks the role itself), `previous-therapists` and
  `condition-profile/export` -- each answering a therapist or hospital
  session with a 200. All three act on the caller's **own** row, so nothing
  cross-account leaked, and that is exactly why it survived: the reach was
  "the wrong role got an empty answer" rather than anything alarming. The
  export was the sharpest, handing a non-patient a typeset PDF of an empty
  health record named after them. They call `isPatientProfile` now.
  `previous-therapists` had no `active` check either, which is the same gap
  the eight-route sweep closed elsewhere -- a grep for the helper name is how
  the next audit finds the next one.

- **An admin can sign in as somebody, and that is a session swap rather than
  a preview.** A Master Admin opens a patient's, therapist's or partner hospital's
  dashboard -- the first two from their profile page, a hospital from its card
  on People -> Hospitals, which is where a hospital's record lives -- and the
  browser genuinely becomes that account: same
  routes, same data, same controls, every write real. It exists because "the
  app is broken for me" is unanswerable from the back office, which shows an
  admin's view of a patient rather than the patient's own.
  It is the most dangerous capability in this codebase, so the rules live in
  `src/lib/impersonation.ts` -- dependency-free and unit-tested rather than
  only clicked -- and there are five:
  1. **`full` scope only, checked directly.** Not
     `requireAdminScope("people")`: a section scope would hand this to
     whoever can edit a phone number. Never another admin (that is one admin
     using another's authority, and an admin in trouble can be asked what
     they see), never a suspended account, never yourself.
  2. **A real reason, ten characters** -- the floor an admin credit
     adjustment uses -- stored on `admin_impersonation_sessions`, which is
     append-only by trigger apart from being closed once, so the admin it
     names cannot rewrite it. **The row is written before the swap**, so a
     session with no record behind it cannot exist; a failed insert refuses
     the whole thing, the same posture as `/api/therapist/reveal-contact`.
  3. **Everything done during the window is written as that user - and
     recorded under the admin.** No column on `appointments` can say an
     admin was at the keyboard, so the proxy now matches `/api/:path*` for
     one purpose: a non-GET API call carrying the marker cookie is written
     to `admin_activity_log` as `impersonation.action` under the **admin's**
     id, with the method, path and session id (`src/lib/impersonationAudit.ts`,
     off the response path via `waitUntil`, and only after checking the
     cookie against the open `admin_impersonation_sessions` row). With no
     marker an API request passes straight through. The swap itself is
     still accepted deliberately: a read-only mirror cannot reproduce a bug
     that only appears on submit.
  4. **It expires, and the proxy is what ends it.** The marker cookie and the
     Supabase session cookies are separate things, so letting the marker
     lapse on its own max-age would drop the banner while the swap ran on
     underneath it. `updateSession` checks the window on every dashboard
     request and signs out past it -- a forgotten tab is an open window into
     a health record, and the safe direction for one is closed. That check
     only fires while the marker is present, so the marker's cookie lifetime
     is `IMPERSONATION_MARKER_MAX_AGE_SECONDS` (30 days), never the window:
     a marker set to die with the window took the check with it and left the
     swap running with no banner and no audit.
  5. **The banner is the only thing that differs from what they see**, so it
     sits above every dashboard screen (`ImpersonationGate`, a layout on each
     of the three trees -- never the root layout, which is shared with the
     ISR-cached public pages and would be forced dynamic by reading a
     cookie). It names the account, says the actions are real, counts the
     window down and carries Exit.
  The admin's own session is parked in a second httpOnly cookie so Exit puts
  them back; losing it costs a re-login and nothing else, which is the right
  direction for a failure here. `/api/admin/stop-impersonation` is authorized
  by the marker cookie rather than an admin check, deliberately: the caller
  is signed in as the patient at that point, so `getAdminContext()` would
  refuse the one person entitled to call it.

- **The CSP stays report-only until real reports say enforcing it breaks
  nothing.** `next.config.ts` sends `Content-Security-Policy-Report-Only`,
  never the enforcing header, because Razorpay's checkout injects its own
  script and frame and a policy written blind would take a payment down.
  Violations go to `/api/csp-report` (`report-uri` and
  `Reporting-Endpoints`), which stores nothing and writes one
  `csp-violation` line per new violation to the server log, at most once
  per ten minutes per violation and sixty lines a minute per instance. It
  keeps **no query string or fragment** of any URL it logs
  (`src/lib/cspReport.ts`): a page address here can carry a reset token, a
  referral token or an appointment id. To promote the policy, read those
  lines from production and staging covering a real checkout, a video
  session and each dashboard; fix the policy for every legitimate one; then
  rename the header. `img-src` allows any `https:` host on purpose --
  catalog covers and testimonial photos are URLs an admin pastes from
  anywhere, drawn as plain `<img>` -- and `script-src`, `connect-src` and
  `frame-src` are where the policy holds. A dry run of the 25 public pages
  and sign-in doors (2026-12-13) reported nothing.
- **The image optimizer fetches only from this site's Supabase projects.**
  `remotePatterns` lists staging, production and the build's own
  `NEXT_PUBLIC_SUPABASE_URL`, public Storage paths only. It was
  `*.supabase.co`, which let anyone use this site's optimizer on any
  project's images. An admin-pasted image is a plain `<img>` and never goes
  through the optimizer, so it is unaffected.
- **`/.well-known/security.txt` is generated, never a static file.**
  `src/lib/securityTxt.ts` names the clinic's contact email (only when one is
  set) and `/contact`, with an `Expires` 180 days from serving, so it can
  never lapse into an expired file nobody remembered. Tests:
  `cspReport.test.ts`, `securityTxt.test.ts`, `e2e/security-headers.spec.ts`.
- **Error monitoring sends errors, never health data.** Sentry
  (`@sentry/nextjs`) is on only while `NEXT_PUBLIC_SENTRY_DSN` is set, and
  captures errors only: `tracesSampleRate` is 0 and there is no session
  replay, because a replay of these screens is a recording of a patient's
  health record. Every event and breadcrumb passes `src/lib/sentryScrub.ts`
  before it leaves (`beforeSend`, `beforeBreadcrumb` in
  `src/lib/sentryOptions.ts`): the user, `extra` and request body, cookies
  and headers are deleted; URLs lose their query and fragment (a reset or
  referral token lives there); emails and runs of seven or more digits in a
  message become `[email]` and `[number]`; console and form-input
  breadcrumbs are dropped. `sendDefaultPii` stays false. A new field that
  could carry a name, a note or a Pain Map entry is scrubbed in that module,
  not trusted to stay out of an error message. Browser events go through
  `/api/monitoring` on this site (the SDK's tunnel), so the CSP needs no
  Sentry host and ad blockers do not drop them; the tunnel forwards only to
  the DSN's own project and answers 403 for any other. `RouteError` and
  `global-error.tsx` report what they catch; the server reports through
  `onRequestError` in `src/instrumentation.ts`. Source maps upload only when
  `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are all set at build
  time. Tests: `sentryScrub.test.ts`, `sentryOptions.test.ts`.
- **A failure nobody is watching still reaches the owner.** Two failures
  never throw out of their route, so Sentry's automatic capture misses them:
  a Razorpay webhook the app could not apply (it answers 500 and Razorpay
  retries, then gives up quietly) and a maintenance sweep step that failed
  (pg_cron records the HTTP call as sent, whatever the route answered). Both
  report through `src/lib/opsAlert.ts`: `reportOpsFailure(area, step)` sends
  a fixed area and step name and nothing else, never an id, amount, email or
  database error text, grouped by fingerprint so a webhook failing on every
  retry is one issue with a count. Every sweep also checks in with Sentry
  Crons (`maintenance-sweep`, every 30 minutes, 15 minutes' grace), so a
  timer that stopped is an email, not a silence. `/api/health` is what an
  uptime monitor pings: 200 `{status: "ok"}` when the app can read its
  database, 503 `{status: "degraded"}` when it cannot, uncached and with
  nothing else in it. The alert rules and the uptime monitor themselves live
  in Sentry, set by a person. Tests: `opsAlert.test.ts`, SEC-006.

- **Signing in returns to the dashboard page that was asked for, and only
  into the door's own dashboard.** A signed-out request for a page under
  one of the four dashboards is sent to that door's sign-in page with the
  page in `?next=` (`signInRedirect`, `src/lib/returnTo.ts`); the dashboard's
  own front page keeps the plain address. The login page passes `next`
  through `safeReturnPath` before the card sees it, and the card goes there
  instead of the front page -- for a phone-code sign-in too. `next` is in a
  URL anyone can write, so the check is narrow on purpose: it resolves the
  value as a URL (so `..`, `//`, a backslash or `%2e%2e` are judged by where
  they lead) and accepts it only when it lands inside **this door's**
  dashboard. Another site, another role's dashboard and every public page
  are ignored, and the card falls back to the front page as before. Don't
  widen it to "any same-site path": that is what turns a sign-in page into
  a link someone can use to land a patient on a page of their choosing.
  Tests: `returnTo.test.ts`; `e2e/return-after-sign-in.spec.ts`.

- **Don't name the back office to anyone outside it.** Non-admin roles are
  already locked out (`src/proxy.ts`, `requireAdmin`, `requireAdminScope`);
  keep it out of what they can *see* too. A signed-in non-admin reaching
  `/admin/dashboard` is redirected to `/get-started`, never to
  `/admin/login`, which would confirm the back office exists and name its
  door. `/admin/login` is `robots: noindex`. And no client component maps
  role to dashboard path: `src/app/dashboard/page.tsx` resolves that
  server-side, so `Navbar` and `WrongAccountForBooking` link to `/dashboard`
  and the admin path never reaches a public bundle. A `hash` param on that
  route becomes a real fragment (the anchor-based shells need it) and is
  pattern-checked, since it is the one input that could otherwise smuggle a
  host into the redirect. A signed-in caller with a dashboard is handed on
  from the browser (`DashboardHop`, `router.replace`) rather than with a
  server `redirect()`: the server redirect ended `/dashboard`'s loading
  screen and made the browser fetch the dashboard's own, which left the
  page blank for about half a second. The hop keeps the same skeleton up
  throughout, and `/dashboard` counts as a dashboard route for hiding the
  public Navbar and Footer. The path still goes only to the person it
  belongs to; a signed-out caller is still a server redirect.
  Link new "go to my dashboard" affordances at
  `/dashboard` rather than adding a fifth role map. The debug bar is the
  deliberate exception -- it still lists the admin routes, and is switched
  off before release.
  **A response body names the back office too.**
  `/api/admin/stop-impersonation` answered `{"redirectTo":
  "/admin/dashboard"}` to an **anonymous** caller: it runs no admin check by
  design (the caller is signed in as the patient at that point, so
  `getAdminContext()` would refuse the one person entitled to call it), so
  the no-marker branch was reachable by anybody and told them where the back
  office is. Its other exit did the same with `/admin/login` for anyone who
  sent a forged marker, which is trivial since the marker is unsigned JSON.
  Both answer `/dashboard` now unless the caller has been **shown** to be the
  admin -- a restore token that actually exchanged, or a marker matching its
  own `admin_impersonation_sessions` row, which is a row the admin it names
  cannot write. `/dashboard` resolves the role server-side and sends a
  stranger to `/get-started`, which is the whole reason that route exists.
  Check what a route *says* as well as what it lets you do.

## Pre-launch data reset

The debug bar carries a **Reset data** button (`DebugResetButton` ->
`/api/admin/debug-reset` -> `debug_reset_all_data()` in `schema.sql`). It
empties every table and deletes every non-admin account, keeping only admin
logins, and puts `site_settings` back to its defaults. It exists because
testing the app means filling it with throwaway patients and bookings.

Four gates, all of which must pass:

1. `ALLOW_DEBUG_DATA_RESET=true` in the **server** environment. Deliberately
   not `NEXT_PUBLIC_SHOW_DEBUG_NAV` -- that one is public and already true
   on the deployed site, so reusing it would arm a data wipe for anyone who
   can reach the page. Anything but exactly `true` answers 404, not 403.
   Vercel holds it as `false` on production and `true` on staging, by the
   owner's choice (`STAGING.md`): the production variable existing is
   settled, not a finding.
2. A signed-in admin.
3. ...with `full` scope.
4. The exact phrase `RESET ALL DATA`, typed by hand in the UI.

The wipe is one `TRUNCATE` inside a database function, not a list of deletes
from the route: it is atomic (a half-emptied database is worse than none),
it is one round trip, and three of the tables have no `id` column for a
filtered delete. The function refuses to run if it would leave no admin
behind. `EXECUTE` is revoked from `anon` and `authenticated`, so only the
service-role key can call it.

**`treatment_categories` and `treatment_category_packages` are kept.** They
are the one part of that list an admin builds by hand rather than generates
by testing -- the conditions the public pages show and the programmes a
therapist may recommend under each -- so emptying them meant retyping the
catalogue after every reset, and the public site came back with nothing on
it, which reads as the clinic having shut rather than as test data being
cleared. Keeping them is safe alongside the rest going, because
`TRUNCATE ... CASCADE` reaches tables that *reference* the truncated ones
and never the reverse: appointments, care plan versions and purchases all
point **at** a category or a package. A purchase reads its frozen
`package_snapshot` rather than the live row, so a surviving package cannot
rewrite what somebody already bought. Home-visit packages, service areas,
FAQs, testimonials and the question templates are still cleared; take one
out of the list the same way, one at a time with its own reason, rather
than exempting "the catalogue" as a category nobody can check.

**The route reports what the function returned.** It read
`accounts_deleted` where the function returns `deleted_accounts`, and asked
for an `admins_kept` it never returned, so a wipe that had just emptied
every table answered "0 accounts deleted, 0 admins kept" -- indistinguishable
from a reset that did nothing, on the one control whose result cannot be
checked by looking at the screen behind it.

**Every UPDATE and DELETE in that function needs a WHERE clause, even the
ones meant to hit every row.** Supabase preloads pg-safeupdate for the
`authenticator` role -- the one PostgREST connects as -- so a bare
`update risk_rules set ...` is refused with `UPDATE requires a WHERE clause`,
and the reset had never once worked from the app. Three things make this
easy to reintroduce. `security definer` does not get round it: the library is
preloaded into the *session*, so the hook runs whoever the statement ends up
executing as. It is invisible to every other way of running the file --
`scripts/run-schema.mjs` and the schema-apply workflow both connect as
`postgres`, which has no such preload, so the function installs cleanly and
only the one caller that matters cannot run it. And it covers UPDATE and
DELETE only, which is why the `TRUNCATE` at the heart of the wipe was always
fine. Write the predicate so it still means "every row" and still reads as a
real one -- `where rule_key is not null` on a NOT NULL key, or `where id` on
the boolean-keyed `site_settings` singleton, rather than a `where true` that
reads as a token added to silence a check.

**A data reset resets data, not configuration -- so `site_settings` and
`risk_rules` are not touched at all.** The function used to put every one of
~60 settings columns back to its default, on the reading that a reset restores
a clean baseline. That reading is wrong in the one direction that costs an
owner something: **none of that is data.** Every column there is something a
person chose -- the clinic's name, its tagline and description, the email and
phone patients contact it on, the footer, the mission and vision, the splash
wording, and every window, lead time and switch an admin set deliberately.
Testing generates none of it, and a reset that cleared it handed back a site
calling itself something else with somebody else's contact details on it,
every time somebody cleared a few test patients.

The asymmetry decides it: keeping them costs a tester who wanted a clean config
baseline a few fields, each with its own control on its own screen; clearing
them costs an owner their clinic's identity, and the mission and vision have no
"what was it before" anywhere. `risk_rules` goes the same way -- the thresholds
are an admin's tuning on Home -> Risk & safety, while the signals they produced are
rows and are still truncated.

**`dev_reachouts` is kept too, and so are `dev_contact_enabled` and
`dev_contact_email`.** They are the developer's own leads from the footer
credit's Say hello form, and the two switches that publish it. Testing produces
none of them -- the e2e spec deletes what it writes -- so a reset has nothing
here to clear and a real message to lose. CASCADE cannot reach the table: its
one foreign key, `contacted_by`, points at `profiles`, which is never truncated
(and is `on delete set null` regardless). **Do not add it to the `TRUNCATE`
list**; `src/lib/devReachoutResetGuard.test.ts` reads the *last*
`debug_reset_all_data` body and fails if its list names `dev_reachouts` or any
statement touches `dev_contact_`. **`dev_reachout_notes` is kept for the same
reason**, and CASCADE cannot reach it either: its foreign keys point at
`dev_reachouts` and `profiles`, neither truncated; the same test fails if the
body names it or the `TRUNCATE` list gains `profiles`.

**`faqs`, `testimonials` and `mission_principles` are kept for the same
reason**, one table at a time with its own reason, as
`treatment_categories` already was. They are the website's own content, written
on Settings -> Your website -> Public site. `mission_principles` used to be cleared on the
argument that the pages then fall back to the shipped wording in
`src/lib/mission.ts` -- true, and exactly the argument an owner rejects the
first time a reset replaces their promises with ours.

**Adding a table means adding it to that `TRUNCATE` list**, or a reset
silently leaves its rows behind -- and `create or replace` means the **last**
declaration in the file wins, so edit that one. There are ten; editing an
earlier one changes nothing and reads as though it did.
`scripts/debug-reset-sql-checks.sql` asserts both halves -- the test data that
must go and the clinic's own writing that must survive -- and **must never be
run against a database anything else is using**: a ROLLBACK undoes the rows and
not the locks, and TRUNCATE takes an AccessExclusiveLock on every table. It
took an e2e case down with a deadlock the first time it was run, which is a red
line describing nothing but carelessness. Production keeps the function and
holds `ALLOW_DEBUG_DATA_RESET=false`, so the route stays disarmed there;
staging holds `true` (`STAGING.md`).

## Test accounts from the debug bar

The debug bar's **Test accounts** button (`DebugTestAccountsPanel` ->
`/api/admin/debug-test-accounts`) makes one of every role a test needs -- a
patient (with a home address in a served pincode), a therapist approved with
Full day hours Monday to Saturday, a hospital partner, and an Operations,
Finance and Clinical admin -- and lists each login's email and password with
copy buttons -- all six at once, or one role per tap (`{"action":"create","key":"patient"}`). **Never a Master Admin**: a test login with full scope could
reset the database.

- **It follows the debug bar, by the owner's choice.** The route works
  wherever `isDebugNavVisible()` is true (404 otherwise) and only for a
  signed-in Master Admin. Unlike the reset it has no switch of its own: one
  setting is simpler, and the worst it can do is make or remove its own test
  accounts. That makes `NEXT_PUBLIC_SHOW_DEBUG_NAV=false` on the live site the
  thing that keeps test accounts off the production database.
- **Removal only reaches its own accounts.** `debug_purge_test_account()`
  refuses any id not in `debug_test_accounts`, then collects every row that
  points at the account (following owner columns such as
  `payments.patient_id` even where the key would only SET NULL), nulls the
  mentions on rows that stay, never deletes another profile (it nulls the
  column, or refuses when it cannot), disables the guard triggers on those
  tables by name (`ALTER TABLE ... DISABLE TRIGGER`, inside its transaction,
  as `clean-e2e-residue.mjs` does) and deletes the rows in passes so each
  goes after whatever points at it, with foreign keys still enforced. The
  triggers are re-enabled and the auth user goes last.
  `session_replication_role = replica` was the first version and is refused
  to this role on a stock Supabase stack (CI), so it must not come back.
- **Passwords are stored in plain text, on purpose.** They are throwaway and
  exist to be copied; the table has RLS on and no policy.
- **The test card is copy-and-paste, not autofill.** Razorpay's card form is
  an iframe on Razorpay's origin and cannot be typed into from the page, so the
  panel lists the test card with copy buttons and `DebugTestCardOverlay` floats
  the same box over the checkout while `.razorpay-container` is showing -- only
  with a `rzp_test_` key.

## Gotchas

- **The debug bar is on in every environment, on purpose.** The app is
  pre-launch with no real patients, so `isDebugNavVisible()`
  (`src/lib/debugNavVisible.ts`) returns true unless
  `NEXT_PUBLIC_SHOW_DEBUG_NAV` is exactly `"false"` - local dev,
  `next build` + `next start`, and the deployed site alike. It used to
  default off whenever `NODE_ENV === "production"`, which hid it in the one
  environment worth checking a published change in. Don't gate it back
  behind `NODE_ENV`, and don't reintroduce the ten copies of that
  expression: the root layout, three dashboard shells and six pages that
  hide the shared Navbar all call the one helper. At real launch, **delete**
  the bar rather than flipping the flag - it is a public flag, and the bar
  names every route including `/admin/login` and `/admin/dashboard`.
- **The simulated clock moves three server gates, and only behind a server
  flag.** The debug bar's clock is a browser-side offset (`debugNow.ts`), so
  on its own it only moved what the UI offered: a therapist simulated "an
  hour after the session", saw Done, tapped it, and was told the session had
  not started, because `complete-session` judged the join window against the
  real clock. The two completion buttons now send the offset as
  `x-debug-now-offset-ms` (`debugNowHeaders()`), and the route reads "now"
  through `serverNowMs()` (`src/lib/debugClock.ts`), which honours it
  **whenever the debug bar is on** (`isDebugNavVisible()`) - there is no
  separate setting, because a bar that offers to simulate time has to do it
  end to end. The cost is knowing what that means: completion is what makes a
  therapist's share payable, the bar is on in every environment, and so while
  it is on any signed-in therapist can send the header and complete a session
  early. That is acceptable only where there are no real patients, and it
  goes away with the bar: production runs with
  `NEXT_PUBLIC_SHOW_DEBUG_NAV=false` (set in Vercel), so the header is
  ignored there. The bar itself stays in the code for staging -- the owner's
  standing instruction (`CLAUDE.md`, "Environments") -- so never remove it;
  keep the production variable `false`. The offset is bounded to a year either way. The same header
  moves two therapist gates the card already judges on the simulated
  clock, because one session judged by two clocks reads as broken: the
  session note's "has it started" check (`session-notes/submit`, which
  Done opens) and "Show number" (`reveal-contact`). Neither moves money;
  the note's 24-hour edit lock stays on the real clock. **The Pain Map exam
  Done requires moves with it too**, for the same reason: on staging a
  tester simulated past a session's end, the completion dialog let them on,
  and the exam it asked for was refused because
  `hasStartedSessionWithPatient` defaulted `nowMs` to `Date.now()`. That
  argument is now required and `pain-assessments/submit` passes
  `serverNowMs(request)` (`PainExamDialog` sends the header). The "exam
  recorded during this session" window that complete-session and the
  dialog check compares a *real* `created_at`, so it is shifted by the
  offset rather than read against a simulated "now"
  (`sessionExamWindowStartMs`, `serverNowOffsetMs`) -- which, while the bar
  is on, also means a forged header can count an older exam as this
  session's: the same pre-launch trade-off as early completion, gone with
  the bar. A clinical gate never takes a `Date.now()` default for "now".
  Every other server-side time check stays on the real clock
  (`e2e/debug-clock.spec.ts`).
- **No `.env` file that arms the reset is committed, and two have been.**
  `.env.production` armed both the public debug nav and the whole-database
  reset on the live site. `.env.development` then did the same thing one
  file over: tracked in git despite `.gitignore`'s own `.env*` rule, and
  setting `ALLOW_DEBUG_DATA_RESET=true` for every `next dev` on every
  machine that cloned the repo -- against whatever `NEXT_PUBLIC_SUPABASE_URL`
  happened to point at, which on a developer's machine is often the real
  project. Its own header said to delete it before real patients existed,
  and CLAUDE.md says the flag "stays unset"; a committed file setting it to
  true is that rule being false in the one direction that costs a database.
  Both are gone. The flag is documented in `.env.example` and belongs in a
  server environment somebody set on purpose, never in a file a clone
  brings with it.
- **`.env.production` stays deleted.** It armed both the public debug nav
  and the whole-database reset on the live site. The nav no longer needs it
  (the default above covers it), and the reset must never be armed from a
  committed file - `ALLOW_DEBUG_DATA_RESET` belongs in a server environment,
  set deliberately: `true` only against a project whose data is throwaway
  (staging), `false` on production (`STAGING.md`). Check the hosting
  dashboard's own env vars too, since a file cannot clear those.
- **An intercepted overlay route guards itself, and so does its content.**
  `@modal/(.)patients|therapists|conditions/[id]` render instead of the full
  page on a soft navigation, so the full page's `getAdminContext()` check never
  runs for them, and the proxy's role check can come from a cached cookie or a
  session `getAdminContext` refuses. Each overlay page calls
  `getAdminContext()` and answers `notFound()` (never the login, which would
  name the back office), and `PatientDetailContent`, `TherapistDetailContent`
  and `ConditionDetailContent` refuse a null viewer before any service-role
  read. A null viewer means "not allowed", never "hide the controls".
- **Links in outgoing email come from `emailOrigin()`** (`src/lib/emailOrigin.ts`),
  never straight from the request's `Host` / `X-Forwarded-Host`: the sender
  chooses that header, and the email goes from the clinic's sender to someone
  else. Only the clinic's own domains and a local dev server are kept; anything
  else falls back to the deployment's fixed domain.
- **The page behind an intercepted overlay is the dashboard, not a frame
  that looks like it.** The admin's patient, therapist and condition details
  are normally an overlay -- the dashboard intercepts the route
  (`@modal/(.)patients/[id]`) and draws the detail over the screen you were
  on. Interception applies to **client-side navigation only**, so a reload, a
  shared link, a new tab and any refresh that misses the router's own state
  land on the real page underneath.
  That page went through two wrong answers before this one. First a bare
  `<section>` with a "← Back to Dashboard" link and no chrome at all. Then
  `AdminDetailFrame`, which reproduced the rail and the section list and was
  **deliberately reduced** -- no badges, no search, no tab state -- on the
  reasoning that a leaf page does not need them. That reduction *is* the
  bug: a second shell missing three things the first one has does not read
  as a leaf page, it reads as a different, plainer site, and it was reported
  as exactly that from the one flow that refreshes (reassigning a session
  from a therapist's profile).
  `AdminDetailDashboard` renders **the dashboard page itself** with the same
  `DetailOverlayModal` on top, so the two ways in are pixel-identical. Three
  rules:
  1. **It renders the real page, never a copy of its chrome.** A second
     implementation of the shell is a second thing to drift, and the last
     two attempts both drifted in the same direction.
  2. **The cost is on the rare path only.** Tapped from inside the dashboard
     the detail costs its own queries and nothing more -- the dashboard
     behind it is already rendered. A direct load pays the dashboard's ~49
     queries as well, which is what that URL would have cost had they
     reached it the usual way.
  3. **Closing is a URL change and nothing else.** `router.push` would
     re-run those ~49 queries to paint what is already on screen, so
     `DetailOverlayModal` takes a `closeHref` and uses
     `history.replaceState` plus a local flag -- the same History-API rule
     `AdminShell`'s own tab state follows. `replaceState` rather than
     `pushState`, since a direct load has no entry of ours behind it and
     Back would otherwise reopen the overlay just shut. Without a
     `closeHref` (the intercepted case) it is still `router.back()`, which
     returns to the exact screen, filters and scroll the admin left.
  **And the shell honours the screen the server chose when the URL names
  none.** `applyFromLocation` read `?section=`/`?tab=` alone, so on a detail
  route -- which carries no query at all -- it threw the server's answer
  away on mount and reset the dashboard behind the overlay to Today.
  Closing then revealed a screen nobody had asked for. The URL still wins
  whenever it names a screen, which is what keeps a deep link, a pushState
  and the Back button landing where they say; `initialSection`/`initialTab`
  are the fallback, not the override. `e2e/admin-detail-overlay.spec.ts` is
  the guard, driven as screens because the routes and the data are
  unchanged and all of this is what a person sees.
- **A full-screen overlay opened from inside another one must be portalled.**
  `position: fixed` is relative to the viewport *until* an ancestor carries
  `transform`, `filter`, `backdrop-filter`, `perspective`, `contain` or
  `will-change` -- that ancestor then becomes the containing block, and the
  overlay is measured against its box instead. Every modal in this app sets
  `backdrop-blur-sm`, which is a `backdrop-filter`, so **any modal is one of
  those ancestors**. Mark Done on a patient's profile was the case that
  showed it: the confirmation renders inside `DetailOverlayModal`, so its
  dark sheet covered only that modal's scrolling panel, the prompt sat at
  the top of the scrolled content rather than in front of the reader, and it
  slid away as they scrolled. Nothing was wrong with the dialog.
  `OverlayPortal` (`src/components/system/OverlayPortal.tsx`) renders into
  `document.body`, which has no such ancestor, so `fixed` means the viewport
  again. Two rules:
  1. **Portal the ones that can be nested**, which is every dialog opened by
     a tap -- `ConfirmDialog`, `admin/Modal`, `SessionDetailDrawer`,
     `PainExamDialog`, `ConditionTriageDialog`. React portals bubble along
     the **React** tree rather than the DOM one, so a dialog inside a panel
     that stops propagation behaves exactly as it did: this moves pixels,
     not clicks.
  2. **Never portal a server-rendered overlay.** The admin's `@modal` detail
     routes (`DetailOverlayModal`) are in the initial HTML; portalling them
     renders nothing on the server and pops the modal in after hydration.
     They are also always outermost, so they have nothing to escape.
  The five `motion.div` overlays inside an `AnimatePresence` are left alone
  deliberately -- a portal between the two stops `AnimatePresence` seeing its
  child and kills the exit animation, and all five are outermost, with every
  dialog that can open inside them portalled from the child side, which is
  the side that matters.
- **Every route tree has an error boundary, and a thrown message never
  reaches the screen.** `RouteError` (`src/components/system/`) backs
  `error.tsx` in each dashboard, with `global-error.tsx` for a root-layout throw (it inlines its
  styles and supplies its own `<html>`, because at that point nothing else
  has rendered). An Error's message can carry a column name or a row id and
  patients see these screens, so only Next's `digest` is shown. Each
  dashboard's `loading.tsx` is `DashboardLoading`, the dashboard's frame
  with the loader in it, not a bare loader -- every dashboard renders its
  sidebar per page rather than in a layout, so a plain loading boundary
  blanks the chrome (`frontend.md`).
- **A display code outlives the role that generated it.** `handle_new_user`
  inserts every self-signup as a patient, so an account promoted to admin or
  hospital later keeps its `PT####`. The unique indexes are scoped to the
  column (`where patient_code is not null`), not the role - so anything that
  resyncs `patient_code_seq` must take its max the same way, over **every**
  non-null code regardless of role. Scoping the max by role set the sequence
  back below codes held by promoted accounts, and signup then failed
  intermittently with a duplicate key, surfacing as a 500 from
  `auth.signUp` with an empty body. `assign_profile_code` /
  `assign_session_code` now also loop past a taken code rather than trusting
  the sequence, so a drift from any other cause (a restore, a manual insert)
  cannot break signup again.
- **A fallback that is silent is half a fix.** `findTab` landing somewhere
  valid is correct -- a stale bookmark must not produce a blank page -- but
  on its own the tap just goes somewhere else and looks like it worked.
  `AdminShell` now compares the screen the URL *asked for* against the one it
  resolved, and when an admin's scope is why they differ it says so in one
  amber line with a Dismiss. It names only a tab that exists in the nav: an
  unknown key is a stale link, and telling somebody they lack access to a
  screen that was never there is worse than the silence it replaces. The case
  that produced it: Finance following **Book for a patient** from `/book`
  reads Sessions and cannot change one, so New Booking is not theirs and they
  arrived at the Schedule calendar with nothing saying why.
  Two related bugs came out of the same path and are worth not
  reintroducing. `WrongAccountForBooking` linked to `?section=sessions` with
  **no tab**, so every admin scope -- Master Admin included -- landed on the
  month grid from the one button in the product named "Book for a patient";
  a `?section=` with no `?tab=` is a link to a section's first screen, not to
  the screen you meant. And `AdminShell`'s own popstate handler called
  `findTab` **without `limitedScope`**, so a limited desk deep-linking to
  Home -> Your desk's activity, or pressing Back to it, resolved the URL differently
  from the server that had just rendered it. Both arguments are easy to omit
  and neither failure announces itself.
- **A hardcoded `?section=&tab=` link is a dead link waiting to happen.**
  `findTab` falls back to a section's first screen when the tab key is
  unknown, so a stale link looks like it works - it just quietly lands
  somewhere else. Two feed items pointed at `today&tab=requests` and
  `today&tab=sync`, tabs that never existed. Build these with
  `adminScreenHref(section, tab)`, which is typed against `adminNav.ts`.
- `graphify-out/` is CI-generated (`.github/workflows/graphify.yml`); only
  `graph.json`, `GRAPH_REPORT.md` and `manifest.json` are committed. Don't
  hand-edit them. `manifest.json` is the per-file hash record `--update`
  diffs against, and it is committed for a reason: without it every CI run
  re-extracts the whole corpus, and the semantic pass then spends the Gemini
  free tier's 20 requests per day on files nothing touched, which is what
  made the workflow fail with a wall of 429s. That failure is now soft --
  the run retries with the key unset and commits a structural graph rather
  than leaving the committed one stale.
  **It arrives as a pull request, not as a commit on the branch it was
  triggered by.** The workflow used to push straight to that branch, which
  the ruleset rejects (`GH013`), so it failed on every merge and threw away
  the graph it had just built. It triggers on `staging` now rather than
  `main` -- the graph should be rebuilt where code lands, and `staging` is
  the default branch; its PR is based on `github.ref_name`, so the trigger
  is the only thing deciding the target. It force-pushes one long-lived `chore/graphify-refresh`
  branch and opens a PR from it instead -- deliberately not a commit onto the
  branch that was merged, since sessions here push to their own `claude/*`
  branches constantly and a CI commit landing underneath one turns their next
  push into a rejected non-fast-forward. Merging that PR is what keeps
  `manifest.json` current, so leaving it open has the exact cost the
  paragraph above describes. Opening the PR is itself refusable, by
  **Settings -> Actions -> General -> Allow GitHub Actions to create and
  approve pull requests** (off by default, and off here): that refusal is
  soft too -- the branch still carries the graph and the job summary links
  the "open a PR" page -- because failing on it would put the workflow back
  to red on every merge for a reason the red X could not explain.
- Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, Google
  credentials) are server-only. Never add a `NEXT_PUBLIC_` prefix to them and
  never commit real values.

---

## The proxy's profile cookie

`src/proxy.ts` guards four dashboard route trees, and it runs on **every**
request under them — every client-side navigation, not just every page load.
It used to make two network calls to Supabase in sequence: `auth.getUser()`,
then a `profiles` select for `role`, `approved` and `active`.

`getUser()` stays. It refreshes the access token, and the cookies it writes
through the `setAll` callback are load-bearing — the comment above
`redirectTo` in `src/lib/supabase/proxy.ts` describes the sign-in loop that
happens when a redirect loses them.

The second call is now a signed cookie, `src/lib/proxyProfileCache.ts`:

- The three fields are written with the user id they belong to and an
  expiry, HMAC-signed (Web Crypto, because the proxy runs on the Edge
  runtime where `node:crypto` is unavailable) with
  `PROXY_PROFILE_CACHE_SECRET`.
- **The signature is the whole guarantee.** Without it the cookie is a
  sentence the browser gets to write, and the sentence is "this user is an
  admin". Never give that variable a `NEXT_PUBLIC_` prefix.
- **The user id in the payload is the second guarantee.** Without it, a
  cookie minted for one account would verify for another after a sign-out
  and sign-in on the same browser. Verification is constant-time, so a wrong
  signature leaks nothing through timing.
- **Only a successful read is cached.** A failed `profiles` read is "we could
  not check", and caching that would turn one transient error into a minute
  of them — the same rule as everywhere else here.
- **No secret configured means no caching**, and the proxy falls through to
  the read it always did. A missing environment variable makes the app
  slower, never wrong and never open.

**The trade-off, which is real and was chosen deliberately:** for up to 60
seconds a session that is *already open* keeps the role and flags it had when
the cookie was written. Suspending an account, demoting an admin or revoking
an approval therefore takes up to a minute to lock out a tab already sitting
on a dashboard. New sign-ins are unaffected. Sixty seconds is the longest
window that is still shorter than a person noticing and acting.

`PROXY_PROFILE_CACHE_TTL_SECONDS` sizes that window, and it is **clamped to
5-300**. Treat it as a security setting rather than a tuning knob: it is the
length of time a revoked admin keeps working, and a mistyped `86400` would
make that a day with nothing on screen looking wrong. The clamp is what makes
it safe to expose as an environment variable at all. Anything unusable --
blank, non-numeric, zero, negative -- falls back to 60 rather than being
coerced, because `Number("")` is `0` and a variable someone left empty must
not read as "expire immediately".

Wanting longer than five minutes means changing
`MAX_PROFILE_CACHE_TTL_SECONDS` in `src/lib/proxyProfileCache.ts` -- a
reviewed commit, which is the right amount of friction for that decision.

**Not an admin setting, deliberately.** Everything admin-configurable in this
app goes through `src/lib/adminSettings.ts`, and this one does not: reading
it would mean a database call on every request, which is precisely the call
this feature exists to remove.

The cookie is `httpOnly`, so the client-side sign-out buttons cannot clear
it — and do not need to. A signed-out browser has no user for the id to
match, and a different user signing in fails the id check and re-reads.
`stop-impersonation` clears it explicitly anyway, at the one moment the
server already knows it is stale.
- **An admin signed in as somebody cannot open their notebook, and does not
  spend their announcements.** The session swap is real, so every route
  would otherwise answer the admin as the owner. `readDashboardViewer()`
  (`src/lib/dashboardViewer.ts`) reads the impersonation marker beside the
  session; `/api/notebook` refuses with a 403 while it is set and the button
  is not rendered, and `/api/announcements/receipt` answers success without
  writing, so an admin's visit neither closes the person's banner nor uses
  up a pop-up that opens once. A new per-person private surface must make
  the same check -- "the session is theirs" is not "they are at the keyboard".
- **The notebook and the announcement receipt each have their own limit**
  (`notebook`, `announcementReceipt` in `RATE_LIMITS`), keyed on the account
  and failing open: the notebook saves itself every few seconds while
  somebody types, and a limiter that cannot be asked must not cost them what
  they wrote.
- **Where the app runs should be near where the database is.** Staging's
  database is in `ap-south-1` (Mumbai) and the Vercel functions answered from
  `iad1` (Washington DC), so every database round trip crossed the world: a
  therapist's note save (note, summary, completion, plan -- four routes, each
  several queries) took about ten seconds. Independent reads in a route are
  sent together (`Promise.all`), and the note dialog names the step it is on,
  but the large lever is Vercel -> Project Settings -> Functions -> Function
  Region -> Mumbai (`bom1`). It is a project setting shared by staging and
  production, so it is the owner's to change.

- **An admin route answers a malformed id with 400, never 500.** A body id
  that is not a uuid, passed to `.eq("id", ...)`, makes Postgres raise; seven
  account routes (approve/decline account, set patient/therapist/hospital
  active, approve profile change, set therapist on leave) answered that with a
  500, and `set-therapist-on-leave` sent the raw "invalid input syntax for type
  uuid" back. Each now checks `isUuid` (`src/lib/uuid.ts`) right after its
  presence check. A new route that takes an id from a body does the same.
  `e2e/getting-in-edge-cases.spec.ts` GI-008 walks all eleven account routes.

- **A body field a route reads as text is checked to be text first.** Routes
  type their bodies as `{ appointmentId?: string }`, but that annotation is a
  promise about the caller, not a check: `{ "appointmentId": 42 }` reached
  `.trim()` as a number and answered an empty 500. Nine Flow B routes did this
  (create, quote, confirm-free, confirm-pay-later, resume, promo preview,
  patient cancel's `reason`, admin create-booking and admin cancel's
  `reason`). Each now calls `firstNonTextField` (`src/lib/requestFields.ts`)
  after parsing and answers `UNREADABLE_REQUEST_ERROR` with 400. A yes/no flag
  is read with `optionalBoolean`, never `!!` - `!!"false"` is true. A route
  that reads a session id from the body checks `isUuid` before the read, so a
  malformed id is a 400 rather than the read failing and the patient being
  told "try again" (503) for a request no retry fixes.
  `e2e/video-session-edge-cases.spec.ts` VS-001, VS-002 and VS-006.
  The home-visit routes got the same two checks (cash booking and verify,
  saved addresses, the admin's cash correction and address edit, the area
  and waitlist routes, the time request and the therapist's cash
  collection): `e2e/home-visit-edge-cases.spec.ts` HV-001.
