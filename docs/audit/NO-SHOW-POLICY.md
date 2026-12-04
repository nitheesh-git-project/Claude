# No-show policy (decision record)

Decided during the QA-Session-Scenarios pass; the owner delegated the call.
Everything below is built and tested (`e2e/no-show-policy.spec.ts`,
`e2e/qa-session-scenarios.spec.ts`, `src/lib/noShowPolicy.test.ts`).

## What a no-show is
The therapist marks it after the late-arrival grace has passed (default 15 min,
`join_window_after_minutes`) and gives a short reason (5-300 characters). The
reason is stored and shown to the admin.

## What it costs
| Case | Patient | Therapist |
| --- | --- | --- |
| Paid single session | Stays paid, no automatic refund | Ordinary rate x **no-show share** |
| Programme session | Credit is used | Ordinary rate x no-show share |
| Pay-later session | Owed after the session | Ordinary rate x no-show share |

The **no-show share** is a Settings number (Feature Control, `no_show_therapist_share_percent`,
0-100, default 100 = unchanged). It is applied by scaling the therapist's rate
at the moment the no-show is marked and **freezing the scaled percentage** in
`therapist_share_percent_at_completion` - the column every money screen already
reads - so no screen needed to learn about no-shows, and changing the setting
later never moves a past row. The therapist's ordinary rate is kept beside it
(`no_show_base_share_percent`) so an excuse re-derives from the real rate.

## Excusing a no-show (admin)
Sessions > the session > **Excuse this no-show**, with a reason (5-500 characters).
`POST /api/admin/excuse-no-show`. The patient is made whole in the way the
booking was paid, using the existing audited lanes (not a second copy):

| Booked as | Excuse does | Scope needed besides Sessions |
| --- | --- | --- |
| Programme (package or home-visit credit) | Credit returns once (idempotent) | Programmes |
| Paid directly (or a settled pay-later) | Full refund through the gateway | Money |
| Pay-later, still owed | Written off (a cost row) | Money |
| Nothing paid | Recorded only | - |

- **Once only.** The excuse is claimed first; a second is refused (409). If the
  money lane refuses, the claim is put back and the lane's words are shown.
- **The control only renders for an admin who can use it** (`/api/admin/no-show-state`
  returns `canExcuse`), and the route re-checks the lane's scope.
- **The therapist is re-priced** under `no_show_excused_therapist_share_percent`
  (default 100: an excuse is the patient's relief, not the therapist's loss).
  The old settlement row is superseded (never edited) and a new one written.
- **After a payout is settled (L14):** if the excused share would pay the
  therapist *less* than what has already gone out, the excuse is refused
  (409 `payoutSettled`) rather than left as a silent negative; if the share does
  not fall it goes ahead. No clawback is automated - settle with the therapist
  first, or raise the excused share.
- Written to the admin activity log as `session.no_show_excused`.

## Disputes (patient)
`no_show_dispute_hours` (default 48, 0 = off) after the no-show is marked, the
patient's card offers **This was a mistake** with a reason. One dispute per
no-show. It lands in **All Sessions > Disputed no-shows**; nothing is reversed
until an admin either excuses it or **keeps it as a no-show** with a reason
(`/api/admin/resolve-no-show-dispute`). The patient's card then says what
happened. A reopened session clears every one of these fields.

## What the patient sees
- Card: "Missed session" (neutral), with the note that it still counts.
- Booking Step 3, the confirmation screen and the booking emails (online only)
  carry one sentence, `noShowPolicyShort()`, built from the dispute window setting.

## Reminders
24 h and 1 h reminders go once each, to confirmed sessions only. When a session's
time changes (patient move, admin reschedule or reassign) a trigger clears the
two reminder claims so the new time is reminded too.

## Known limit
A therapist with no stored revenue share has nothing to scale, so a no-show
for them keeps the live fallback rate.
