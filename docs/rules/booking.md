# Booking a session

Lead time, the whole-hour rule, the one month grid, the service picker, and asking for a named therapist.

**Mostly lives in:** src/lib/bookingSlots.ts · src/components/booking/ · src/app/api/appointments/

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **A picker offers only hours a therapist can take -- every picker.** The
  same answer feeds all of them, through `useOpenSlots` and the shared
  calendar's `loading` state:

  | Picker | Asks about |
  | --- | --- |
  | Booking wizard, programme scheduler (`PackageBulkScheduler`), admin Book a session | anyone free |
  | Patient Reschedule (`RescheduleSessionButton`) | anyone free, `exclude` = the session being moved |
  | Suggest a session (`SuggestSessionControl`) | `therapistId=me` -- the therapist's own hours |
  | Admin edit booking (`EditBookingForm`), assign referral (`AssignReferralForm`) | the chosen therapist; edit also `exclude`s its session |
  | Home-visit wizard and home-visit scheduler | anyone free, `visitMode=home_visit` (travel buffer either side) |

  `therapistId` and `exclude` need a signed-in caller (401 otherwise); the
  clinic-wide answer stays public. The binding copy is on the server:
  `/api/appointments/create`, `reschedule`, `bookPackageSession` (every
  programme booking, checked **before** the session is claimed),
  `home-visit/book-visits` and `book-cash` refuse a closed hour
  (`isSlotClosed`, 409 `SLOT_NOT_OPEN_ERROR`); suggest-session, the admin
  edit and assign-referral already check the named therapist. A prepaid
  single home visit is not re-checked after payment (`verify`): money has
  moved, so its picker is the guard. The programme scheduler drops any
  proposed time nobody can take once the hours arrive and says how many.
- The patient's wizard
  and admin Book a session ask `GET /api/appointments/open-hours`
  (`?from=YYYY-MM-DD&days=&categoryId=`, public, rate-limited `openHours`,
  fails open) through `useOpenSlots`, which answers instants from
  `readOpenSlotStarts` (`openHoursServer.ts`): an hour is open when at least
  one approved, active therapist passes `assignabilityFromRoster` for it --
  the very rule Assign & Confirm applies (on leave, no schedule, not working
  that hour, already booked). The grid helpers in `bookingSlots.ts` take an
  optional `SlotOpenCheck`; absent or null is "not checked" and offers every
  hour that clears the lead time, which is how they behaved before.
  `/api/appointments/create` re-checks the chosen instant and refuses a
  closed one (409 `slot_not_open`); a roster it could not read lets the
  booking through, and so does a clinic where **no therapist has any weekly
  hours at all** -- a roster nobody has filled in cannot say who is free, so
  it is "not checked", never "nobody is free". `useOpenSlots` returns one
  function per answer (memoised): callers compare it to see whether the
  hours changed, and a fresh function per render was a render loop that
  took the wizard and the admin dashboard down. It also returns `loading`
  until the answer arrives: the wizard and the reschedule picker dim the
  calendar, say "Checking available times…" and hold the time list back,
  rather than drawing every hour and narrowing it a moment later (the
  staging review saw exactly that). After `OPEN_SLOT_WAIT_MS` (6 s) with no
  answer they stop waiting and offer every hour, as for an unreadable
  roster. The list is labelled "Available times" when the roster decided
  it, "Time" when it could not. Before this the picker offered 6 AM to midnight every
  day: a patient booked a Sunday, read "Booking Confirmed", and the clinic
  found out at Assign & Confirm that nobody works Sundays. The pay-later
  success heading now reads **Request received** -- the clinic still
  confirms the time. `openHours.test.ts` pins the rule.
- **Open hours are answered on the picker's own clock.** The patient's
  and therapist's pickers draw whole hours in the **browser's** zone
  (`slotStartMs`); the admin pickers draw the clinic's (or the booking's own
  zone). `useOpenSlots` sends that zone as `tz` (`gridTimeZone`; the admin
  pickers pass `CLINIC_TIMEZONE`, which sends nothing), and the route answers
  on that zone's whole hours (`zoneHourStarts`). Each start is judged by
  `openStartsAmong` in the **clinic hour it falls in** -- the therapist works
  that hour, is not on leave, and nothing of theirs overlaps the session
  itself -- the rule Assign & Confirm applies. `/api/appointments/create`,
  the reschedule route and `isSlotClosed` judge the one instant asked for
  (`starts: [slotMs]`) instead of looking it up in the clinic grid. Before
  this, the answer was clinic-hour starts only: India is UTC+5:30, so a
  browser in UTC, the Gulf, Europe or the Americas had whole hours on the
  clinic half hour, none matched, every date greyed out, and the routes
  would have refused every such booking. CI's browsers are UTC; its roster
  read "not checked", which is why no spec caught it. Guard: OH-004 and
  `openHours.test.ts`.
- **The admin picker's clock offset is whole minutes.** `AdminSlotPicker`
  turns a grid slot (the clinic's date and hour read as the browser's local
  time) back into the real instant by subtracting the zone offset, then looks
  that instant up in the open hours **by exact value**. The offset was
  `wallClockMs(now) - now`, which carries the sub-second part of `now` that
  the zone conversion drops (-239 ms in a browser already on India time), so
  every lookup missed and every date on Book a session greyed out in every
  timezone -- only when the roster answered, so CI (empty roster, "not
  checked") never saw it. `wallClockShiftMs` (`bookingSlots.ts`) rounds to
  whole minutes. Guards: `wallClockShift.test.ts`, ABF-007 (a UTC browser on
  the real screen with weekly hours set).
- **A visitor outside India sees both clocks after the picker.** Step 1 draws
  the visitor's own hours and says so; the review row, the "your time moved"
  notice and the confirmation used to print the clinic's time alone, so a
  visitor who picked 10:00 UTC was shown 3:30 pm with no word why.
  `slotInZones` / `describeSlotForVisitor` (`src/lib/slotZones.ts`) say both
  ("28 Nov 2026, 10:00 am UTC (28 Nov 2026, 3:30 pm India time)"), and the
  confirmation adds "That's ... where you are." Nothing extra for a visitor
  on India's clock. Every other screen keeps to the clinic's zone.
- **A patient may move a video session themselves -- once, up to the
  cut-off.** `POST /api/appointments/reschedule` (owner's decisions:
  `patient_reschedule_cutoff_hours`, default 24, Settings -> Booking rules;
  one move per booking, `appointments.patient_reschedule_count`; any open
  hour). The rule is `patientRescheduleBlock` (`patientReschedule.ts`, tested),
  read by the card to show **Change time** and by the route to allow it; the
  route also re-checks the lead time, the whole hour in the booking's zone
  and open hours. The session goes back to `requested` with **no therapist**
  and its calendar event deleted, so the clinic confirms the new time from
  "Sessions with no therapist". Home visits are moved by the clinic only --
  the patient asks for a new time instead (`home-visit.md`, "Ask for a new
  time"). The write compare-and-sets on status, slot and count.

- **Cancel offers "Move it instead" first, whenever a move is open.** A move
  keeps the booking and the money; a cancel inside the refund window keeps
  neither (owner-approved UX change, Dec 2026). So on a session
  `patientRescheduleBlock` allows, *Cancel Session* first asks
  `moveInsteadMessage` (`patientReschedule.ts`, tested) in
  `MoveInsteadDialog` ("Move it instead?"), with three answers: **Pick a new
  time** opens that
  session's own picker (`PatientMoveOrCancel` holds both buttons so Cancel
  can open Reschedule's picker, focus moving to it), **No, cancel it** goes
  on to the usual cancel dialog, and **Keep my session as it is** -- also
  Escape and the backdrop -- changes nothing. A key press is never the
  thing that gives a booking up. A session the patient cannot move (moved
  once, inside the cut-off, a home visit, a rescue) goes straight to the
  cancel dialog, because offering a move the route would refuse is not a
  choice. `e2e/session-change-requests.spec.ts` SCR-001..003.

- **The cancel dialog says what happens to the money, in its title.**
  `patientCancelDialog` (`cancelOutcome.ts`, tested) gives the title, the
  money line and whether money is lost. A late cancel reads "Cancel and lose
  ₹1,999?" with **Keep my session** first; one in time says how much comes
  back. A patient who cannot move or cancel for free gets a **Message us**
  link (`clinicMessageLink`, `contactLinks.ts`: WhatsApp when the clinic has
  set a number, else email) instead of a sentence telling them to contact
  the clinic. SCR-003b.

- **Nobody pays twice without being told.** A patient with paid sessions
  left to book sees `PaidSessionsNotice` ("You already have 5 paid sessions
  left to book", **Use a paid one**) on Book, chat to book and both wizards,
  before any of them charges. The wizards sit on pages cached for everybody,
  so they ask `GET /api/patient/paid-sessions` once signed in; a check that
  could not run says nothing. It informs and never blocks: booking another
  on purpose is allowed. `paidSessions.ts` (tested),
  `e2e/programme-scheduling-timezone.spec.ts` PST-004.

- **The button that takes money says so.** The review step reads "Pay ₹1,999
  Now", never "Request Booking"; "Confirm booking" is only for a booking with
  nothing to pay. Times are "India time", not the browser's "Asia/Calcutta"
  (`zoneName`, `slotZones.ts`).

- **No physiotherapist close to the time: the patient gets a refund or a
  new time, and a past session is never "assign a therapist".** One rule
  module, `src/lib/sessionPatientActions.ts` (tested), read by the session
  card, Home, the routes and the admin queues. With under
  `site_settings.unassigned_rescue_hours` (default 4, Settings -> Booking
  rules; read on its own by `rescueHoursServer.ts`) to go -- from 3 h 59 min
  at the default -- and nobody on a live session, the card drops Pay, Change
  time and the ordinary Cancel and shows **Pick a new time** and **Cancel and
  refund** (or **Cancel session** when nothing was paid). The clinic missed
  its side, so neither counts against the patient: `/api/appointments/cancel`
  skips the patient cut-off, `cancelAppointmentAndRefund` skips the refund
  window for an unassigned session in that state (whoever cancels -- the
  admin's cancel of a missed session refunds in full too), and
  `/api/appointments/reschedule` skips the cut-off and the one-move limit,
  does not count the move, and accepts a home visit (with its lead time and
  travel buffer). Once the time passes with nobody assigned the same two
  options stay with the patient, and the session leaves "Sessions with no
  therapist" (`needsTherapist` now asks whether the slot is still ahead) for
  **Missed, because nobody was assigned** (`missedNeedsFollowUp`, admin Home and
  the All Sessions filter); the drawer no longer offers Assign & Confirm on a
  past session. An abandoned unpaid checkout whose time passed is in neither
  queue. **Every change tells people** (`sessionChangeNoticesServer.ts`,
  words in `sessionChangeEmails.ts`): a move emails and WhatsApps the patient
  (`mr_booking_moved_v1`, docs/whatsapp/TEMPLATES.md) and emails the
  physiotherapist who was on it; a cancel emails the physiotherapist who was
  on it (the patient has the booking "cancelled" email); and either way out of
  a no-physiotherapist session emails the clinic's contact address. Guard:
  `e2e/no-therapist-rescue.spec.ts`.
- **Pay is offered only where paying means something, and an unpaid
  session cannot be joined.** `patientPaymentView` decides the card's money
  pill: Pay for a live session whose time is ahead and that the clinic can
  still run, **and for a delivered (completed) online session still unpaid**
  (owner's decision after a production report of "completed, Payment due, no
  Pay button": an admin can close a session unpaid, and the patient must be
  able to settle it). A completed session pays **straight through the
  gateway sheet from its card** (`PayNowButton`), never the booking wizard,
  and never from Home's "keep your time" card (`needsPaymentOnHome` excludes
  it). `/api/razorpay/verify` records the payment against the finished
  session without confirming or assigning anything, and the webhook makes the
  same guarded write (`record_payment_capture` only marks live bookings), so
  `completed && paid` -- the pair that makes a therapist's share payable --
  holds either way. Still a follow-up, not a button: a completed no-show, a
  cash home visit, a programme session. Otherwise **Not paid** (time passed),
  **Payment due** (those follow-ups), **Not charged** (cancelled or
  no-show), **Pay at the visit** (a cash home visit) or **No payment taken**
  (no physiotherapist in time). `/api/razorpay/create-order` applies the same
  rule and refuses anything else (409 `not_payable`). `joinHeldForPayment`:
  an online session paid up front and still unpaid -- an admin booking
  marked unpaid included -- shows "Pay for this session to unlock the video
  link" instead of Tap to Join, on the card and on Home's hero, and the page
  leaves the Meet link out of what it sends. Pay later, programme sessions
  and home visits are not held; the therapist's card says the patient has
  not paid yet. Patient **Home** lists every session waiting for payment
  (`needsPaymentOnHome`, the same rule) with **Pay now** and **Cancel
  Session** (the confirm dialog says nothing is charged); cancelled, it leaves
  Home and shows as Cancelled in Your Sessions.
- **A patient holds one session at a time, and the database says so.**
  `/api/appointments/create` checks for an overlapping live session for
  immediate feedback, but a check and an insert two statements apart let two
  requests fired together both pass. `trg_appointments_patient_no_overlap`
  (insert only, per-patient advisory lock) is what binds, raising `23P01`;
  every inserting route maps that to a 409 in words. The same purchase at
  the same instant is exempt - that is a retried booking, and the unique
  indexes' `23505` already answers it as "that visit exists".
  **The patient's own unpaid draft does not count.** The wizard creates the
  booking on the first Pay tap; a patient who closed the sheet and then went
  Back, reloaded or reopened `/book` was refused their own slot by that
  abandoned row. `/api/appointments/create` now replaces it: an overlapping
  row that `isReplaceableDraft` (`src/lib/bookingDraft.ts`) accepts --
  `requested`, unpaid, prepaid, online, unassigned, no package / home-visit
  purchase / referral / pay-later outcome -- is cancelled through
  `cancelAppointmentAndRefund` ("Replaced by a new booking before it was
  paid") before the insert, as is the draft the wizard names in
  `replacesAppointmentId` after a Back. A draft with a Razorpay order is
  asked about first (`razorpayOrderIsPaid`): paid is a 409 saying so, and a
  lookup that fails is a 503, never "not paid". Anything else that overlaps
  still blocks. `e2e/booking-retry-after-cancel.spec.ts` holds it.
- **Paying for an unpaid booking later goes back to Step 3, not to a second
  checkout.** Pay on an unpaid online session (the patient's session card,
  and **Finish your booking**) opened Razorpay straight from the card, with
  no code field and no breakdown -- so a patient whose first try failed after
  applying a promo code was asked for the full price and could not apply it
  again. It is now a link to `/book?resume=<id>`: `/api/appointments/resume`
  (a read; the patient's own row) answers `ready`, `pick_new_time`, `paid`
  or `not_resumable`, and `decideResume` (`src/lib/resumeCheckout.ts`) is
  that rule. `ready` opens Step 3 for the same appointment with its time,
  concern, language and notes filled in, and the code the earlier attempt
  claimed handed to `PromoCodeField` as `initialCode`, which re-checks it --
  applied again, or "... from your last try can't be used now: <why>".
  `pick_new_time` (the slot has passed or is inside the lead time, and the
  row is still a replaceable draft) opens Step 1 with the service kept and
  says so; the next Pay replaces the draft as Back does. Home visits,
  programme sessions and sessions on terms keep their own paths
  (`canResumeInWizard`), and a paid, cancelled or otherwise unfinishable
  booking is said in words with a way forward. Tries are counted exactly as
  on the first attempt. `e2e/checkout-resume.spec.ts` holds it.
- **Booking lead time** is `site_settings.online_booking_lead_time_hours`,
  defaulting to the 12 hours `src/lib/bookingSlots.ts` still holds as
  `BOOKING_LEAD_TIME_HOURS`, and shared by the picker and the validator so
  they cannot drift apart.
  **The constant is the fallback, never the answer, and three surfaces had it
  the wrong way round.** `/api/appointments/create` has read the column since
  it became a setting; `/book`'s Step 1 filtered its calendar on the constant
  and printed the constant in *"at least N hours from now"*, `AssignReferralForm`
  validated against the constant, and `/api/admin/assign-referral` re-checked
  against the constant. So a clinic that widened its window was offered a slot
  by its own picker, and the patient met the refusal at the last step of
  checkout -- the "two answers to when can this be booked" failure this bullet
  is otherwise about, reintroduced one level up the moment the rule became
  configurable. All four read the setting now: `/book` loads it in its own
  isolated query beside the three settings already there, `BookingWizard` takes
  it as `bookingLeadTimeHours` and passes `leadTimeMsFromHours()` through to
  `bookableHoursForDate` / `BookingCalendar`, and `AdminSlotPicker`'s own hint
  reads the hours back off the value in force rather than printing the
  constant. `/book` is ISR-cached, so `update-setting` revalidates it for this
  key as it already did for `booking_languages`. A new surface that judges
  whether a slot is far enough ahead takes the hours as a prop or reads the
  column; there is no third source.
  **An admin screen that sets a session time reads that module too.**
  `AssignReferralForm` used `<input type="datetime-local">` with a
  five-minute floor, so an admin could promise a referred patient a slot the
  platform's own rule refuses - two answers to "when can this be booked", in
  the one flow where the person choosing is not the person who lives with
  it. `AdminSlotPicker` (`src/components/admin/`) is the patient's control,
  inline and compact: the same `BookingCalendar` in its `compact` mode (a
  mode, never a second calendar - forking it is how the two grow different
  ideas of which dates are bookable) plus hour chips from
  `bookableHoursForDate`, and `/api/admin/assign-referral` re-checks the
  lead time server-side rather than trusting the browser. It is deliberately
  **not** a dialog: the slot is chosen against the referral it sits inside.
  **Every screen that picks a session slot now renders that one control**,
  and `BookingCalendar` is the only month grid in the app: the two bulk
  schedulers kept private copies of it for one difference - a dot on days
  already holding a chosen slot - which is a `markedDateKeys` prop now;
  `AdminNewBookingTab` and `EditBookingForm` dropped their native
  date/time/datetime-local inputs; and the therapist's `SuggestSessionControl`
  dropped a date box beside an hour dropdown that could offer a time the
  patient's own screen would then refuse.
  **The lead time is a prop, and zero is the override lane.** `leadTimeMs` on
  `AdminSlotPicker` defaults to the patient's 12 hours; `EditBookingForm`
  passes 0 (moving a session that already exists is not a booking) and
  `AdminNewBookingTab` passes 0 only while its existing
  "book inside the window anyway" box is ticked, so the grid opens up exactly
  when the route would accept it. Zero still cannot reach into the past.
  **A staff picker works in the booking's zone, never the browser's.**
  `AdminSlotPicker` takes a `timeZone` (default `CLINIC_TIMEZONE`;
  `EditBookingForm` passes the appointment's own), labels its hours with it,
  and converts with `slotToMs` / `slotFromIso` / `earliestSlot`, which take
  the same zone (`zonedSlotMs`, `zonedSlotParts` and `wallClockMs` in
  `bookingSlots.ts`). The grid helpers stay local-time; the picker hands them
  a clock shifted to the zone's wall time. Built in local time, an admin on a
  UTC laptop chose "10:00", sent 15:30 IST, and every route refused it as
  "Sessions start on the hour". `bookingSlotsZoned.test.ts` pins it.
  A form that suggests a time suggests one somebody can take: the referral
  form moves its suggestion to the chosen therapist's first free hour once
  the hours are in (`earliestSlot` with `isOpen`), and clears an hour the
  admin picked that they cannot take. It opened on 10 PM and was refused.
  **The service is chosen before the slot, from one picker.** Both public
  wizards used a native `<select>` of one line per option -- `/book` in Step
  2, so a patient picked a date and an hour while the header still read
  *"pricing shown once you pick a concern"*, and the session length that
  decides whether that slot clashes with anything was not on screen either;
  `/book-home-visit` in Step 3, where `sellablePackages.length > 1` gated it,
  so with one package it never rendered and the patient reached the payment
  screen never having seen what they bought. `ServicePicker`
  (`src/components/booking/ServicePicker.tsx`) is the replacement and it is
  the first block of Step 1 on both. Five rules:
  1. **One dialog, two views, never two dialogs.** *View details* swaps the
     dialog's contents and offers `← Back to all services`. The public
     `src/components/Modal.tsx` is not portalled and sets `backdrop-blur-sm`,
     so a nested `fixed` overlay is measured against that panel's scrolling
     box rather than the viewport -- the failure `OverlayPortal` exists to fix
     elsewhere. It is also the better reading: two stacked sheets leave
     somebody unsure which Escape closes what.
  2. **The cards are `CatalogCard`**, in its select mode (`onSelect`,
     `selected`, `selectLabel`, typed as a union with link mode so a card
     with neither a destination nor a handler cannot compile). A second card
     is how two screens grow two ideas of what the clinic sells. Choosing is
     a **button**, never a link: the patient is inside a wizard holding a
     date, an hour and a language in React state, and navigating throws all
     of it away.
  3. **`src/lib/serviceOptions.ts` maps the rows**, dependency-free and
     unit-tested, because which chips, which price unit and which figures a
     patient reads is a judgement rather than markup. It never defaults a
     focal point to a number: `clampFocal` answers an absent one with dead
     centre, and a `0` handed to it is the top-left corner.
  4. **With exactly one option there is no picker.** It is stated as chosen,
     with its photograph, its price and a way to read the detail -- a dialog
     that opens to show a single card asks somebody to tap twice to confirm
     the only thing on offer. Both wizards open on the service an admin
     switched on as **Default on booking** (Prices & areas -> Conditions & prices;
     `treatment_categories.is_default`, `defaultCategoryId`; the switch
     **asks first**, naming the service it replaces, because one tap moves
     every patient's booking page - SP-013), or on the only
     condition when there is one. **One at a time is the database's rule**:
     a partial unique index refuses a second default and
     `set_default_treatment_category()` moves it in one transaction, so the
     route never clears-then-sets in two writes. Off everywhere opens the
     picker unanswered; a setting that cannot be read (no column yet) falls
     back to the seeded general consultation -- "couldn't check" is not
     "none". Deactivating a service clears its default (trigger).
  5. **Continue appears once a service is chosen**, which is `serviceChosen`
     in `BookingStepOne`'s `ready`. Step 1 has always revealed it only when
     the screen is complete; a disabled control would be a new pattern there.
     Steps 2 and 3 keep the choice as one read-only line with a Change link,
     never a second control over the same value.
  Only what `isDirectlyPurchasable` allows is ever offered, so a programme
  still reaches a patient through a recommendation alone.
  `e2e/service-picker.spec.ts` is the guard, driven as screens because no
  route, no request body and no row changed.
  **Both pickers list conditions, and a home visit is one visit of one.**
  `/book-home-visit` used to list `home_visit_packages` rows -- a "Single
  visit", a "4 visits" -- so a patient chose a package rather than saying
  what was wrong. It lists the same conditions `/book` does now, each priced
  at its home-visit rate (`src/lib/homeVisitRates.ts`: the condition's own
  price, else the clinic-wide one; `homeVisitConditionOption` maps it, with
  no count, no "each", no validity and no days). Cards on `/home-visit` and
  the booking hub link `?category=<slug>` (the condition's permanent
  readable slug, or its id until it has one; both forms resolve, and an id
  link shows the slug in the address bar once the wizard opens -- see
  `data-schema.md`). An old `?package=<id>` link is
  resolved by the page: a condition's own price opens that condition, the
  clinic-wide row the general consultation, and a course of visits gets the
  programme answer rather than one visit. The browser sends a condition;
  `create-order` and `book-cash` resolve the price row on the server
  (`resolveHomeVisitSaleOnServer`), honour a legacy `packageId` only while it
  is a current price row, and put the condition on the appointment
  (`category_id`, and `concern` when the patient wrote none).

  **A slot starts on the hour, and the routes say so.** `isWholeHourSlot()` in
  `bookingSlots.ts` refuses anything else at all ten doors that write a slot
  time - `/api/appointments/create`, `book-package-sessions`,
  `book-with-package` (the single-session door, which was the gap),
  `/api/admin/create-booking`, `update-appointment`, `assign-referral`,
  `/api/therapist/suggest-session`, `/api/home-visit/book-visits`,
  `book-cash` and `verify` - with one shared message
  (`NOT_WHOLE_HOUR_ERROR`). Two admin screens used to reach `6:52` through a
  raw `type="time"` / `datetime-local`; they share the picker now, and this
  is the same rule where a request cannot get round it. **It is checked in
  the booking's own timezone, never the server's**: India is UTC+05:30, so 6
  PM IST is 12:30 UTC and reading the minute off the instant would refuse
  every correct booking in the clinic while passing one half an hour out.
  The wizard builds slots in the *patient's* local time and records which
  zone that was, so that column is the one to judge against - `update-
  appointment` reads it off the appointment row, which is why its check sits
  below the fetch rather than beside the other argument validation. An
  unknown IANA zone falls back to `CLINIC_TIMEZONE` rather than passing.
  The rule is enforced where a human *picks* a time, never where one is
  *consumed*: `/api/patient/respond-suggestion` and `register-via-referral`
  book a slot somebody already agreed to, so a legacy row carrying minutes
  is still honoured rather than stranded.
  **A date that is not a session slot picks from the same grid, through
  `DateField`.** Those twenty-eight -- a report's date, a leave range, a promo
  campaign's window, a document's date, the roster's own exceptions, and every
  from/to filter (Metrics, Costs, Activity Log, All Sessions, Payment History,
  Business Health, Earnings, the Finance inputs, the Calendar tab's day) -- used
  to keep `<input type="date">` on the reasoning that they have no hours and no
  lead time, so a control whose disabled state means "too soon to book" would be
  lying on all of them. That reasoning was right about the *rule* and wrong about
  the *control*: the browser's own panel is unstyled, worded differently and
  placed differently on every browser and every phone, and it is the one piece of
  UI in this product nobody designed -- the same objection
  `FormValidationChrome` answers for a blank `required` box one control over.
  `src/components/system/DateField.tsx` is the replacement, and four things hold
  it:
  1. **It extends the one month grid rather than forking it.**
     `buildCalendarMonth` / `isMonthEntirelyUnbookable` take an optional
     `bounds` (`DateBounds` in `bookingSlots.ts`) so the same component can offer
     a past date, which `isDateBookable` cannot express and never should --
     `BookingCalendar` passes no bounds and books exactly as it did. A second
     month grid is how two screens grow two ideas of which dates are pickable.
  2. **`src/lib/dateFieldValue.ts` is the value layer**, dependency-free and
     unit-tested, and it emits **exactly** what the native inputs emitted
     (`YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with `withTime`). Every one of those
     twenty-eight call sites reads its value straight into a query, an ISO parse
     or a route body, so a control that emitted anything else would be a
     behaviour change dressed as a restyle.
  3. **A clock is read on open, never during render.** `react-hooks/purity`
     refuses `Date.now()` in a render, and a caller that has no "today" of its
     own passes `maxToday` rather than reading one itself.
  4. **It is portalled and uses `useDialogChrome`**, per the nested-overlay rule
     -- every dialog in this app carries `backdrop-blur-sm`, so a `fixed` popover
     opened inside one is measured against that modal's box.
  `src/components/DebugNav.tsx` is the single exemption: the pre-launch bar is
  deleted before launch, is read by no patient and no admin, and is the one place
  somebody genuinely wants to type an instant.
  `src/lib/nativeDateInput.test.ts` walks every `.ts`/`.tsx` in `src/` and fails
  on a native date, time, month or week input -- the same shape and the same
  reasoning as `formatDateTime.test.ts`'s walk for unzoned dates, because this is
  a mistake that produces no error, no failed request and no wrong row. A
  `<select>` is deliberately **not** in scope: eighty-odd of them are this app's
  norm for a bounded choice and they are ordinary form controls rather than an
  OS-drawn panel.
- **A therapist chosen on `/team` is a request, not an assignment.**
  `/book?therapist=<id>` resolves the id against `public_therapist_profiles`
  (client-side, since `/book` is ISR-cached) and writes
  `appointments.preferred_therapist_id` - the same field the wizard's
  "continue with the same therapist" dropdown has always written, read by
  `AssignTherapistForm`. Only the admin can see whether that therapist is
  actually free for the slot, so never word this as a confirmed booking. A
  therapist the public view hides (suspended, unapproved, `visible_on_team`
  off) resolves to nothing and the request is dropped silently rather than
  failing the booking.
- **The way to the payment sheet is kept short, and the exit link is withheld
  until paying has failed.** Three things used to stack on the first tap of Pay.
  `checkout.js` was only downloaded on that tap, then the order was created,
  one after the other -- so both wizards now call `preloadRazorpayScript()`
  (`src/lib/razorpay.ts`) on mount, and `payForAppointment` / `payForHomeVisit`
  start the order request *before* awaiting the script, so a cold load costs the
  slower of the two rather than their sum. `BookingWizard` also no longer runs
  its own overlap query or `auth.getUser()` before `/api/appointments/create`:
  the route (and `trg_appointments_patient_no_overlap`) already answer a clash,
  and `getSession()` reads the stored session without a round trip. Separately,
  the page-level `BookingExitLink` sits outside the wizard, so it showed
  "Back to Dashboard" beside the Pay button of a patient who had not yet tried
  to pay. `src/lib/bookingPaymentTrouble.ts` carries the two facts across
  (`onPaymentStep`, `escapeOpen`); `exitLinkHidden()` hides the link on the
  payment step until the wizard's own dashboard escape appears, which
  `escapeOffered()` (`src/lib/paymentTries.ts`) decides: only for an account
  that can open its dashboard, and only on the try that unlocked it or after
  `site_settings.payment_tries_before_access` failures in this visit. Keep
  both on that one function.
  **The first tap is now two round trips for a signed-in patient** (create,
  then create-order), down from five. `/api/appointments/create` takes
  `withQuote` + `quotePromoCode` and returns the new booking's quote in its own
  response, built by `buildCheckoutQuoteBody` (`src/lib/checkoutQuoteServer.ts`)
  -- the same builder `/api/appointments/quote` uses, so the two cannot
  disagree. The wizard falls back to the quote route only when that field is
  missing, and no longer waits on the anonymous quote still in flight before
  creating the booking (`quoteGeneration` stops a late one painting over the
  newer figures). Server-side, `readPatientCheckoutStanding` answers active +
  patient in one query on both routes, the create route's settings, category,
  overlap and therapist reads go out together, and create-order reads the
  appointment alongside the standing check and schedules
  `approvePatientForGenuinePaymentAttempt` with `after()`.
  **And now one round trip, with the account made a step early.**
  `/api/appointments/create` takes `startPayment` beside `withQuote`; when the
  quote says the gateway is how the booking settles (or a patient on terms
  chose `pay_now`), it mints the Razorpay order in the same request through
  `mintAppointmentOrder` (`src/lib/appointmentOrderServer.ts`) -- the body of
  create-order, extracted rather than copied, so prior-order re-attachment,
  the claim under the row lock, `free`, and what is written back are one
  code path behind two doors. The response's `order` is create-order's own
  body plus its `status`, and `payForAppointment({ preMintedOrder })` handles
  it exactly as it handles that route's answer; a missing `order` falls back
  to create-order. A self-signup patient's account is created by
  `beginSignup()` the moment they leave Step 2, while they read Step 3; the
  Pay tap awaits the same promise. The Step 2 fields are locked in a disabled
  `<fieldset>` while it runs (an edit would otherwise make a second account),
  a success signs the wizard in and re-quotes for the real account, and a
  failure -- an email already registered -- returns the patient to Step 2
  with that field revealed. **The details stay editable until payment**
  (owner's decision, Dec 2026): a signed-in account the wizard made
  (`signup_source: 'booking'`, `approved = false`) gets the same name, email
  and phone fields on Step 2 -- not "Booking as" -- and a change is saved by
  `/api/patient/booking-account` (`action: "update"`) on Continue. The route
  re-derives that the account is still only an unpaid booking with
  `abandoned_checkout_kept_reason()`, and answers 403 otherwise. **Start
  over** clears the fields and, for such an account, deletes it
  (`action: "discard"`, the same deletion as the nightly purge) so the email
  can be used again; the chosen service and time stay. Signed out, what was
  typed (never the password) is kept for the tab in sessionStorage
  (`bookingDetailsMemory.ts`), so a refresh does not wipe it. The
  consequence to know: an account now exists
  for somebody who reached Step 3 and left without paying. **It is locked**
  (`approved = false`, marked `signup_source: 'booking'` in the signup
  metadata) until a payment is captured or the patient has failed
  `payment_tries_before_access` times (Settings -> How the clinic runs -> Booking rules, default 3,
  1-10). Every try that ends without a payment counts -- the sheet closed,
  a payment failed, or our own route answered 5xx -- and is reported to
  `/api/patient/payment-try`, which counts it in `checkout_payment_tries`
  and unlocks the account on the limit; a refusal the patient can fix (a
  slot, a lead time) is not a try. Until then the wizard never offers the
  dashboard and its copy never promises one ("your slot is still held");
  the try that unlocks it says "Your account is ready" with Go to
  Dashboard. Both wizards follow this; the home-visit wizard still signs up
  on the tap. A locked account that does neither is deleted after
  `abandoned_booking_account_days` -- see `admin.md`. **Signing in while
  locked shows "Finish your booking", not "Approval Pending"**:
  `/pending-approval` reads the signup marker and renders
  `FinishBookingCard` -- the newest future unpaid online draft with **Pay
  now** (the wizard's own Step 3 via `/book?resume=`, see below) and
  **Pick another time** (`/book?replaces=<draft id>`, which seeds the
  wizard's `replacesAppointmentId`), plus the date the account is removed
  if it stays unpaid. Nobody is reviewing such an account, so a review
  screen would never end. And a patient who comes back signed out and
  types the same email and password into Step 2 is signed in with them
  (`beginSignup`), rather than told the address is taken. `CheckoutProgress`
  (`src/components/booking/`) covers the card from the tap until the sheet
  opens, naming each stage (account, slot, payment); it is a status, not a
  dialog. Both wizards report the tap's timing -- see the Checkout speed
  bullet in `docs/rules/admin.md`.
- **A patient can't cancel an online session in its last N minutes.**
  `site_settings.patient_cancel_cutoff_minutes` (default 15, 0-1440,
  Settings → How the clinic runs → Booking rules) decides it through
  `src/lib/patientCancelCutoff.ts`: `CancelSessionButton` hides itself at the
  cut-off (one timer, first render on the page's request clock so hydration
  agrees), and `/api/appointments/cancel` refuses 409 `cancel_cutoff`. The
  route is the guarantee, the hidden button is the courtesy. Home visits are
  exempt - they keep their own refund window. An unreadable setting is a 503,
  not a pass. `e2e/patient-cancel-cutoff.spec.ts` holds it.
- **A slot time without a zone is read in the booking's zone, never the
  server's.** Every route that takes a `slotDateTime` (book-package-sessions,
  book-with-package, home-visit book-visits / book-cash / verify) passes it
  through `resolveSlotInstant()` (`src/lib/bookingSlots.ts`) before any
  check: an instant with `Z` or an offset is kept, a bare wall time
  ("2026-10-07T18:00") is read in the slot's `timezone`, falling back to
  the clinic's. Both bulk schedulers now send an ISO instant plus the
  browser's zone, like the booking wizard. They used to send the bare wall
  time, which `new Date()` read in the host's zone: on a UTC server 18:00
  became 23:30 in India and every programme slot a patient tapped was
  refused as "Sessions start on the hour." The suite did not see it because
  `playwright.config.ts` runs the app with `TZ=Asia/Kolkata` -
  `e2e/programme-scheduling-timezone.spec.ts` is the one to run against a
  server started on UTC.

- **On a phone the wizard's Back / Review / Pay row is pinned to the bottom
  of the screen** (steps 2 and 3), so the way forward and the amount are in
  view while the form or summary above is read. The card uses
  `overflow-clip` rather than `overflow-hidden` for exactly this: a hidden
  overflow makes the card a scroll container and the row would stick to the
  card, not the screen. From `sm` the row sits in the flow as before.

- **A patient can read what they consent to, and it names their service.**
  Step 2's required checkbox links its terms: the underlined title in the
  label is a button that opens `ConsentTermsDialog` (the shared `Modal`), and
  activating it does not tick the box. The checkbox sentence and the dialog
  both come from `src/lib/consentTerms.ts`, which names the service chosen
  on Step 1 and makes no specialty claim - it used to say "musculoskeletal
  care" to somebody booking a neurological or paediatric session, beside
  terms there was no way to open. That wording is a **draft for the owner
  and legal to review**; edit it there and nowhere else. The home-visit
  wizard's checkbox is a different consent (this address, a visit at this
  time) and has no terms behind it. `e2e/service-picker.spec.ts` SP-013.

- **Step 1 leaves the hour for the patient, and says why Continue is
  disabled.** The date opens preselected (a starting point on a calendar the
  patient can see); the **hour is never preselected**, and the language only
  when the clinic offers exactly one (`initialLanguage`). A lit Continue before
  a time was chosen let patients move on without reading it. Continue
  ("Continue to your details") is **always on screen**; while something is
  unanswered it is disabled and `stepOneBlocker` (`src/lib/bookingStepOne.ts`)
  prints the first missing thing beside it (*Pick a time to continue*).
  Changing the date keeps the chosen hour only if the new date still offers
  it, never swaps in the day's earliest. The chips are a radiogroup whose
  first chip is the tab stop while nothing is chosen. Labels are **Date**,
  **Time**, **Language** (not "Preferred ...").
- **The time is said to be a request, with both honest endings.** Step 1 and
  Step 3 carry `requestedTimeNotice` (`src/lib/clinicPromises.ts`): *"The time
  you pick is a request. We confirm within N hours. If we can't meet it, we
  offer you another time or refund you in full."* N is the clinic's promise and
  there is **no `site_settings` column for it yet** - a column is a schema
  change, which is the owner's to apply - so `DEFAULT_BOOKING_CONFIRMATION_HOURS`
  (4) is the answer and `/book` passes it as the `confirmationHours` prop.
  When the column exists: add it, add it to `/book`'s isolated select, pass it
  through `bookingConfirmationHours()`. Never select a column that is not
  there; one unknown column fails the query. The fake "Session confirmed"
  chip on the public pages must not sit near the picker if it implies a
  guarantee (that chip belongs to the public site).
- **Step 2 is name, email, password, an optional phone - and a real sign-in
  button first.** "I already have an account - sign in" is a 44px button at
  the top, not a sentence under the form. There is no retype-password box:
  `PasswordInput` already has the show/hide eye, which is what prevents a
  mistyped password. The placeholder name is local (Priya Sharma). The phone
  is **optional and last** (owner's decision, Dec 2026: fewer boxes before
  Pay); a number that is typed must still be valid. A new patient who left it
  is asked once on the confirmation (`AddPhoneAfterBooking`, saved to their
  own profile row, `booking-add-phone`); the link and reminders go by email
  either way. A home visit still asks its address before booking: the
  service area and travel fee depend on it.
- **"Who is this for?" is stored without a schema change.** *Me* or *Someone in
  my family* (name, age, relationship, *Will someone be with them on the
  call?*). The browser sends a small `bookingFor` object; `/api/appointments/create`
  validates it with `validateBookingFor` (`src/lib/bookingFor.ts`: required
  fields, whole-number age 0-120, name <= 80 and relationship <= 40
  characters, control characters and the `|` delimiter stripped, 400 in words
  on anything else) and **builds the line itself**, `composeBookingNotes`,
  into the booking's existing `notes` above the patient's own words:
  `Booked for a family member: Asha Rao | age 62 | my mother | someone with them on the call: yes`.
  Notes are capped at `BOOKING_NOTES_MAX` (2000) and the check runs before
  any draft is replaced. A resumed booking splits the line back out
  (`splitBookingNotes`) so a second save does not stack a second one. The
  booking, payment and video link stay on the booker's account; the family
  member has no account and no health profile of their own - a senior
  physiotherapist should decide whether that is acceptable or whether a
  family booking needs a patient record of its own (needs schema).
- **The confirmation restates the time and says what happens next.** In the
  clinic's zone and in words (`formatSessionWhen`, `src/lib/sessionWhenLabel.ts`:
  *Wed 28 Oct, 6-7 pm, with a physiotherapist*), three numbered steps (the
  clinic confirms within N hours / the link appears on Home
  `join_window_minutes` before / tap *Join your video call*) and **Add to
  calendar**, which opens a calendar rather than downloading a file
  (owner's decision, Dec 2026; `src/lib/calendarLinks.ts`,
  `AddToCalendarLink`). One tap opens the calendar the device already uses:
  on an iPhone, iPad or Mac, `/api/calendar/session` answers the event
  inline as `text/calendar`, which Safari hands to Calendar's Add sheet; on
  Android and everything else, Google Calendar's event template, which
  Android opens in the Calendar app. Google, Apple and Outlook are one tap
  away underneath. The route is public and stateless and reads only numbers
  (start, minutes, uid, confirm hours, join minutes), so the title - a
  requested time - and the words are always the server's
  (`src/lib/icsEvent.ts`, UTC times). The clinic's own calendar invite still
  arrives by itself once the time is confirmed (`patientInviteLine`).
  `e2e/booking-wizard-clarity.spec.ts` BWC-008.
- **Patient text floor on the wizard:** 16px body and inputs, 14px secondary,
  nothing under 13px (Step 3's summary labels are 14px, values 16px; every
  summary row, the email included, is label left and value right at every
  width, and a long email breaks at the "@" - BWC-005), 48px
  chips and buttons. `e2e/booking-wizard-clarity.spec.ts` holds Step 1, Step 2
  and the server's side of "Who is this for?".
- **A clash with the patient's own session is caught on Step 1.** Continue
  asks `/api/appointments/check-slot`, which applies `ownSlotConflict`
  (`src/lib/bookingDraft.ts`) -- the same rule `/api/appointments/create`
  binds with, and the database trigger after it. Not signed in is
  `{ checked: false }` (no bookings to clash with); a check that could not
  run lets the patient on, since create checks again. A patient who signs in
  on Step 2 is checked again on Review Booking and sent back to Step 1 with
  the message. Guard: `e2e/booking-wizard-clarity.spec.ts` BWC-004.
- **Every step of a multi-step flow starts at its top.** `useStepScroll`
  (`src/lib/`) scrolls the flow's root just under whatever is pinned to the
  top of the screen (measured, not assumed) on each step change, or a
  pop-up's own scroll box back to its start, and focuses the element marked
  `data-step-heading`. Without it a shorter next step left a phone at the
  footer. Used by both booking wizards and the health intake pop-up; a new
  stepped flow calls it too. Guard: BWC-005.

## Admin "Book a session": nothing half-made, and no wait on the clinic

- With a physiotherapist chosen, the calendar offers only the hours **that
  person** is free (`useOpenSlots` with `therapistId`), and
  `admin/create-booking` asks `checkTherapistAssignable` **before** it inserts.
  A clash is found while picking, not on submit.
- If the atomic claim still loses a race, the just-created row is **deleted**
  (still `requested`, still nobody on it) -- a failed booking must not leave a
  paid, unassigned session that inflates Total Paid and shows on Admin Home.
- The route's reads run together and the audit row is written alongside the
  Meet invite; the success message still waits for the invite outcome.
- The activity log credits a clinic-made booking to the admin who made it
  (`bookedByAdminMap`), never to the patient.

- **A booking stores a real timezone, or the clinic's.** The patient's create,
  the patient's reschedule and the admin's create-booking used to store
  whatever `timezone` the request carried, at any length. Every reader already
  fell back to the clinic's zone on an unknown name (`formatSlotTime`, the
  Calendar sync), so nothing displayed wrong, but the row kept the junk. They
  now store `requestTimeZoneOr(body.timezone, fallback)`
  (`src/lib/timeZone.ts`): a real IANA name up to 64 characters, else the
  clinic's zone (a reschedule keeps the booking's own). The whole-hour check
  reads the same value the row stores. `e2e/video-session-edge-cases.spec.ts`
  VS-003.

- **Cancel checks the session's state before its cut-off.** A session already
  completed or cancelled reached the cut-off check first and was told it
  "starts too soon to cancel online", which is true of its start time and the
  wrong reason. `/api/appointments/cancel` now answers "Only upcoming sessions
  can be cancelled." (400) first, the same words `cancelAppointmentAndRefund`
  uses. VS-005.

- **A patient books and moves only inside the booking window (owner's
  decision, Dec 2026).** `site_settings.booking_horizon_days`, default 15,
  1-365, Settings -> Booking rules -> Booking window. Counted in the clinic's
  calendar days (`src/lib/bookingHorizon.ts`): on 3 December with 15, the last
  day a patient can choose is 18 December. The pickers grey later days out and
  stop paging forward (`useOpenSlots({ horizonDays })` folds it into
  `isSlotOpen`, so `BookingCalendar` needs no extra prop), and
  `appointments/create`, `appointments/reschedule`, `home-visit/book-cash` and
  `home-visit-time-request` refuse a later slot with 409
  `beyond_booking_window` and the same sentence. `home-visit/verify` does not
  re-check it: it runs after the money is taken, and its picker already
  enforced it. Not bound by it: the admin's own bookings
  (`admin/create-booking`), and sessions booked against a programme credit,
  whose own expiry governs and whose sessions normally run past two weeks.
  Booking used to have no forward limit; edge-case testing moved a session to
  2099. `e2e/video-session-edge-cases.spec.ts` VS-007.

- **Telehealth consent is remembered per service, until the terms change
  (owner's decision, Dec 2026).** A patient who has agreed to the telehealth
  consent on an earlier booking of the same service, at the current terms
  version (`currentTermsVersion()`, the legal page's effective date), is not
  asked again. `GET /api/appointments/consent-on-file?categoryId=` (signed in,
  401 / 400 / 503 for no session, no category, an unreadable record) answers
  `{ onFile }` from `policy_acceptances` joined to the booking's category
  (`readConsentOnFile`, `consentOnFile` in `src/lib/policyAcceptance.ts`). The
  wizard then shows "You agreed to ... on an earlier booking. Nothing has
  changed since." (`bw-consent-on-file`) in place of the checkbox. The server
  never takes the browser's word for it: `appointments/create` re-reads the
  record, and **every booking still gets its own consent row** - ticked now is
  context `booking`, carried is `booking_on_file` (a CHECK value added at the
  end of `schema.sql`). A new terms date, or a different service, asks again.
- **A returning patient goes from Home to Pay in one tap.** Home's "Same day
  and time" links `/book?...&again=<last slot>[&lang=<its language>]&go=pay`.
  The wizard fills the date and hour from `sameAgainSlot`, and the language
  while the clinic still offers it; when the patient is signed in, the
  service's consent is on file, the booking is for themselves, the hour is
  open and a language is set, it skips Step 2 and opens Step 3, the review
  and pay screen. Anything unanswered stops on the step that asks it, never
  guesses. Card, Pay, UPI: three taps. Step 3 says "Session for: You", and
  Back opens Step 2 for a family booking or a note.
  `e2e/dashboard-home-shortcuts.spec.ts` HS-008.
- **A chosen time is held for ten minutes, and the hold is real.** Before this,
  an unassigned request did not count against the roster, so two patients
  could request the last free hour and the clinic found out at Assign &
  Confirm. `readOpenSlotStarts` now reads unassigned `requested` bookings in
  the window (`readHeldClaims`) and an hour is open only while free therapists
  outnumber the requests waiting on it (`claimsAt`, `openHours.ts`). A real
  request always counts; a wizard draft (`isReplaceableDraft`) counts for
  `BOOKING_HOLD_MINUTES` (10) from its creation, then lets go. A patient's own
  requests never block them: `create` and `reschedule` pass
  `excludeClaimsOfPatientId`, and `open-hours` leaves out a signed-in
  caller's own requests too (read only when a session cookie is sent, so the
  anonymous answer costs no auth call) - after a reload the wizard no longer
  knows its draft's id, and the patient's own held hour had vanished from
  the picker (RETRY-001). The hold starts when the first tap on Step 3 makes the draft,
  and from then Step 3 shows the countdown (`HoldCountdown`, `bookingHold.ts`,
  `booking-hold`): "We're keeping this time for you for 9:05." No countdown
  before the server holds anything. When it runs out the line says so;
  paying still re-checks the hour on the server.

- **The wizard speaks English or Hindi; legal text stays English (owner's
  decision, Dec 2026).** A switch in the wizard's header ("हिन्दी में देखें" /
  "View in English", `booking-locale-switch`) swaps the wizard's own words:
  step headings, labels, buttons, the request notice, the hold countdown, the
  summary and the confirmation. All of them live in `src/lib/bookingCopy.ts`,
  English and Hindi side by side; English is exactly the words used before,
  and `bookingCopy.test.ts` checks both sets are complete and that Hindi
  blocks Continue exactly when English does. The choice is remembered on the
  device (`useBookingLocale`, localStorage), English until switched, and the
  wizard marks its content `lang="hi"`. Not translated: the telehealth consent
  and the Terms (a lawyer-reviewed Hindi version first; the Hindi screen says
  they are in English), service names the admin types, and server messages.
  The Hindi is plain everyday wording, a **draft for a native speaker at the
  clinic to read**; change it in `bookingCopy.ts` and nowhere else. The
  session's own language is still the Language chip on Step 1.
  `e2e/booking-wizard-clarity.spec.ts` BWC-006.

- **Hindi is offered only in India, and only while the admin switch is on
  (owner's decision, Dec 2026).** Settings -> Booking rules -> "Hindi in the
  booking steps" (`site_settings.booking_hindi_enabled`, on by default,
  a `SettingSwitch`) is the master switch. Even when it is on, the switch
  in the wizard's header shows only to a visitor whose country is India -
  the same country the site prices for (`usePricing().country`), so the debug
  bar's country picker tests it - and not before that country is known, so it
  never appears and then vanishes. A Hindi choice the device remembered reads
  English wherever Hindi is not offered (`hindiOffered`,
  `effectiveBookingLocale` in `bookingCopy.ts`). `/book` reads the column in
  its own query and an unreadable answer is **off**: English is always a
  safe answer, a broken page is not. The admin screen reads it the same way
  (`bookingHindiServer.ts`) and says when it could not be read instead of
  showing a guess. Saving revalidates `/book`. A country the site does not
  list falls back to India, as prices do. `e2e/booking-wizard-clarity.spec.ts`
  BWC-007.
