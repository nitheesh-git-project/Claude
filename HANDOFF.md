# Handoff

**Branch:** `claude/notification-centre` (off `staging`) · **Task:** the
notification bell for patient, therapist and hospital dashboards, built on
the existing announcements (owner picked design "Iteration 1 · Bell +
dropdown" from the canvas). The pay-later fixes are separate: PR #171.

## Done

- **Schema** (end of `supabase/schema.sql`): `announcements.show_banner`
  (default off), `recipient_mode` (`roles` | `people`),
  `announcement_receipts.read_at`, new `announcement_recipients` (RLS: own +
  admin), live-audience policy re-declared to require a recipient row for a
  people notice, `announcement_reach(uuid[])` (invoker, service_role only),
  recipients added to the newest `debug_reset_all_data` truncate list.
  Applied twice on a scratch Postgres 16 and RLS behaviour checked by hand.
- **Lib** `announcements.ts`: recipient mode, banner opt-in, read state,
  scope label, inbox cap 30, `describeAge`, `readRecipientIds`; tests.
- **Server**: gate reads the person's recipient rows (fails closed), receipt
  route has `read` (one or many ids) and checks named people, admin save
  resolves named people from profiles (needs `people` scope), people search
  `/api/admin/announcements/people`, reach + recipients in the list
  (`announcementsServer.ts`).
- **UI**: `NotificationBell` (phone top bar + page header), shared
  `notificationStore`, `NotificationPopupHost` (pop-up once, then "Kept under
  the bell"), banner Home-only and opt-in, slim strip removed.
- **Admin**: Settings → How the clinic runs → **Notifications** (label only;
  key/URL still `announcements`): who (groups / specific people), how it
  arrives, banner opt-in, dismissing, reach per row, bell preview.
- Docs: dashboards, admin, data-schema, DATA-POLICY, PRODUCT-GUIDE, READMEs.
  e2e: ANN-002..006 updated, ANN-007 new; admin-settings-ia label.

## Verified

`npm run check:merge-ready` (static): verify, coverage, context budget green.
e2e NOT run here (no Docker daemon, no test Supabase credentials).

## Next step

Push; CI's gate is the first e2e run. Then the owner decides on a PR to
`staging` (run `npm run test:a11y` before merge; `git rm HANDOFF.md`).
Schema must be applied to staging after merge (twice).
