# No-show policy (decision record)

Decided during the QA-Session-Scenarios pass; the owner delegated the call.

## What a no-show is
The therapist marks it after the late-arrival grace has passed (`G`, default 15 min) and gives a short reason (5-300 characters). Built and tested (QSS-L1/L2/L4).

## What it costs
| Case | Patient | Therapist |
| --- | --- | --- |
| Paid single session | Stays paid, no automatic refund | Share payable, as for a completed session |
| Programme session | Credit is used | Share payable |
| Pay-later session | Owed after the session | Share payable |

This is what the product already did; the decision is to keep it, and to make it visible and accountable rather than silent.

## What the patient sees
"Missed session" (neutral, not "No-show" and not "Not charged"), with the note that it still counts. Built (`patientSessionStatus`, `patientPaymentView`).

## Not built: needs owner sign-off, and a schema and payout change
- Admin "Excuse this no-show" (credit back or refund, audit row), its scope, idempotency, and the clawback after a payout is settled (L5-L7, L13, L14).
- An admin setting for the therapist's share of a no-show, frozen on the row like the split rates (L8).
- A patient dispute window and queue (L9).
- The policy sentence on Step 3, the confirmation page and the email, read from settings (L10).
- 24 h and 1 h reminders for sessions that are not confirmed-only (L11; confirmed reminders exist).

Until those exist an admin who wants to forgive a no-show uses the existing refund (Money) or credit tools by hand.
