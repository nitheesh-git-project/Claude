import type { SupabaseClient } from "@supabase/supabase-js";

// Who did what, from the admin dashboard. Before this, the only two audit
// trails in the whole schema were appointment_reassignment_log and
// condition_access_grants.decided_by -- which meant a refund, a payout
// settlement or a cash-remittance confirmation was unattributable the moment
// more than one person had admin access.
//
// Deliberately append-only and best-effort: `record` never throws and never
// blocks the action it describes. An audit write failing is worth knowing
// about in the server log, but refusing to refund a patient because the
// logging table is unhappy is the worse outcome. Same posture as the
// Google Calendar sync rule in AGENTS.md.

export type AdminActivityAction =
  // approvals / accounts
  | "account.approve"
  | "account.decline"
  | "account.create"
  | "account.set_active"
  // Removing an account outright. Only ever possible for one with no history
  // at all -- anything else is refused -- and recorded before the delete
  // runs, since afterwards there is no row left to name.
  | "account.delete"
  // Deleting a person whose account has money behind it: the login goes, the
  // profile and its records stay, marked deleted with the reason given.
  | "account.delete_keep_records"
  // Test accounts made and removed from the debug bar's panel.
  | "debug.test_accounts.create"
  | "debug.test_accounts.delete"
  // Signing in as somebody, and signing back out. The deepest capability in
  // the app: everything done during the window is written as that user, so
  // these two rows plus admin_impersonation_sessions are the only record
  // that an admin was at the keyboard at all.
  | "impersonation.start"
  | "impersonation.end"
  // A change made while signed in as somebody else. Written by the proxy for
  // every non-GET API call during the window, under the ADMIN's id -- the
  // route itself records it (if at all) as the person being impersonated,
  // so without this the trail showed the patient doing what the admin did.
  | "impersonation.action"
  | "account.reset_password"
  | "profile_change.approve"
  | "profile_change.decline"
  // sessions
  | "session.create"
  | "session.assign"
  | "session.update"
  | "session.cancel"
  | "session.reopen"
  // A recommendation is the only route to a programme, so withdrawing one
  // stops a purchase from happening -- worth the same trail as cancelling
  // a session.
  | "payment.goodwill_discount"
  | "care_plan.approve"
  | "care_plan.reject"
  | "care_plan.edit_and_approve"
  | "care_plan.withdraw"
  // Typed by an admin, attributed to the clinician whose judgement it is.
  | "care_plan.author_on_behalf"
  | "session.restore"
  | "session.mark_paid_cash"
  // purchases (a programme, not one session)
  // The admin override lane -- putting credits into an account, taking a
  // wrongly-spent one back, reopening a lapsed package. Each one moves what
  // a patient can book, so isMoneyAction counts all three.
  | "credits.grant"
  | "credits.reverse"
  | "credits.revive"
  | "package.extend_expiry"
  | "package.reassign_therapist"
  // money
  | "payout.settle"
  | "payout.settle_hospital"
  | "payout_request.start_review"
  | "payout_request.complete"
  | "refund.issue"
  | "refund.partial"
  // A refund Razorpay reported that needed a person, marked dealt with.
  // Moves no money (not counted by isMoneyAction).
  | "refund.review"
  // The therapist's own route no longer accepts an amount, so this is the
  // only way a collected figure ever changes after the fact -- and it is a
  // money move in its own right, since what a therapist owes the clinic is
  // computed from it.
  | "cash.correct_amount"
  | "cash.mark_remitted"
  | "cash.mark_refund_returned"
  | "expense.create"
  | "expense.delete"
  // The three figures the Business Health screen cannot derive: what was put
  // into the business, what was spent on advertising, and what the clinic
  // owns and owes. Each one moves a headline figure an owner quotes at a bank
  // -- an investment changes the return on investment, a balance changes
  // whether the clinic reads as solvent -- so they are audited like any other
  // money write. See isMoneyAction, which counts all six.
  | "finance.investment_save"
  | "finance.investment_delete"
  | "finance.campaign_save"
  | "finance.campaign_delete"
  | "finance.balance_save"
  | "finance.balance_delete"
  // A campaign an admin sets up decides what every patient who types its
  // name pays, so creating or re-pricing one moves more money than most
  // single refunds do -- see isMoneyAction, which counts all three.
  | "promo.create"
  | "promo.update"
  | "promo.delete"
  // Every future payout for this therapist is computed from this
  // percentage, so changing it moves more money than most single refunds
  // do -- see isMoneyAction, which counts it as one.
  | "therapist.set_revenue_share"
  // The separate rate a home visit is paid at. Its own action rather than
  // a field on the one above, because the two columns answer different
  // questions and a log entry that did not say which had moved would be
  // unreadable on the one screen a payout dispute is settled from.
  | "therapist.set_home_visit_revenue_share"
  // Roster. A weekly schedule decides who the clinic can offer and when, and
  // leave takes somebody off the board entirely -- both were unattributable
  // before the roster redesign, on a screen every admin with the sessions
  // scope can reach.
  | "therapist.set_weekly_schedule"
  | "therapist.set_schedule_exception"
  | "therapist.clear_schedule_exception"
  | "therapist.set_leave"
  // partners
  | "hospital.onboard"
  | "hospital.set_active"
  | "hospital.set_revenue_share"
  | "referral.assign"
  | "referral.decline"
  // configuration
  | "setting.update"
  // The promises and the limits on the mission page. Their own actions rather
  // than setting.update, because these are rows somebody wrote rather than a
  // column somebody set, and the reader's question is "who changed what this
  // clinic promises".
  | "mission_principle.create"
  | "mission_principle.update"
  | "mission_principle.delete"
  | "mission_principle.reorder"
  // Everything below closes a gap the QA re-audit found: the rule above is
  // "every mutating admin route records what happened", and a quarter of them
  // did not. None of these moves money, but each one changes something a
  // patient, a therapist or the public site can see -- an account's sign-in
  // email most of all -- and an unattributed change to that is exactly what
  // this table exists to prevent.
  | "patient.update_contact"
  | "patient.update_notes"
  | "patient.set_pay_later"
  | "pay_later.confirm_payment"
  | "pay_later.approve_booking"
  | "pay_later.decline_booking"
  | "pay_later.reject_payment"
  | "pay_later.write_off"
  | "pay_later.reverse_write_off"
  | "therapist.update_contact"
  | "therapist.update_notes"
  | "therapist.update_display_content"
  | "therapist.set_team_visibility"
  | "therapist.set_rating_visibility"
  | "rating.clear"
  | "rating.exclude"
  | "session.update_visit_address"
  | "session.reply_time_request"
  | "session.open_meet_access"
  | "session.retry_meet_sync"
  | "home_visit.waitlist_status"
  | "lead.update_status"
  | "dev_reachout.update_status"
  // Kept so log rows from the single-note era still read; nothing writes it now.
  | "dev_reachout.update_note"
  | "dev_reachout.add_note"
  // Settings-free People work: a deletion request or a grievance moved on
  // (src/lib/dataRequests.ts). Details carry the from/to status only, never
  // the note's text.
  | "data_request.update"
  | "grievance.update"
  | "dev_reachout.edit_note"
  | "dev_reachout.delete_note"
  | "dev_reachout.delete"
  | "therapist.set_specialty"
  | "patient.set_condition_type"
  | "trusted_code.create"
  | "trusted_code.revoke"
  | "trusted_code.redeem"
  | "referral.set_capacity_note"
  // The clinical layer: who let a therapist into a patient's record, who
  // decided a change to it, and who reworded the questions themselves.
  | "condition_access.decide"
  | "condition_change.decide"
  | "condition_change.direct_edit"
  | "pain_assessment.create"
  | "neuro_assessment.create"
  | "peds_assessment.create"
  | "outcome_measurement.create"
  | "care_milestone.reopen"
  | "care_status.set"
  // What a Health Profile shows: for a condition kind (Settings) and for one
  // patient (People). Details carry the section, from and to.
  | "profile_widgets.set_kind"
  | "profile_widgets.set_patient"
  // Settings -> Emails: a switch moved (details: field, from, to), and the
  // "Send me a test email" button (details: result and reason).
  | "email_controls.set"
  | "email.test_send"
  // Settings -> WhatsApp: a switch moved (details: field, from, to; a test
  // number is kept to its last three digits).
  | "whatsapp_controls.set"
  // Settings -> Sign-in & Security: patients, therapists and hospitals may
  // (or may no longer) sign in with a phone code. Details: from, to.
  | "phone_login.set"
  // The stats page door: its identity, words, tries and pause.
  | "stats_door.set"
  // The stats page's monthly goals and who gets its weekly summary email.
  | "stats_goals.set"
  // "Show names" on the stats page: full names instead of initials, for a
  // short while, to this admin only. Written before the names are shown;
  // if it cannot be written, they are not. Details: minutes, from (widget).
  | "stats.names_revealed"
  | "clinical_questions.update_intake"
  | "clinical_questions.update_pain_map"
  | "risk.review"
  // The most destructive action in the application. Recorded after the wipe,
  // because the wipe truncates this table.
  | "data.reset"
  // The only way a row ever leaves this table. Recorded after the purge and
  // deliberately outside its own reach: the cutoff cannot come within
  // MIN_RETENTION_DAYS of now, so an entry saying the log was cleared always
  // survives the clearing it describes.
  | "log.clear"
  | "catalog.create"
  | "catalog.update"
  | "catalog.delete"
  | "admin.set_scope";

export type AdminActivityEntry = {
  action: AdminActivityAction;
  /** The row this acted on, when there is one (appointment id, profile id, purchase id). */
  targetId?: string | null;
  /** Human-readable subject, resolved at write time so the log stays readable
   *  even after the underlying row is renamed or deleted. */
  targetLabel?: string | null;
  /** Money moved by this action, in paise, when any did. Stored separately
   *  from `details` so the log can be filtered to "everything that moved
   *  money" without parsing JSON. */
  amountPaise?: number | null;
  /** Anything else worth keeping: the before/after of an edit, a refund
   *  reason, a rejected value. Never secrets. */
  details?: Record<string, unknown> | null;
};

/**
 * Said to the admin when money moved and the trail did not record it.
 *
 * Same shape and the same reasoning as SESSION_REVOKE_WARNING: "the door is
 * locked but they are still inside" is worth saying out loud, and so is
 * "the transfer went out and nothing recorded who authorised it". Neither
 * can be undone, so the only honest thing left is to say so to somebody who
 * can write it down elsewhere.
 */
export const ACTIVITY_LOG_WARNING =
  "This went through, but it could not be recorded in the activity log. Note down what you did and when - the log will not show it.";

/**
 * Records what happened. Returns whether it managed to.
 *
 * Still **best-effort for its caller's own flow**: it never throws, and an
 * audit write failing must not block the action it describes. That posture is
 * deliberate and stays -- refusing to suspend an account because the log was
 * unreachable leaves the account working.
 *
 * What changed is that the outcome is no longer thrown away. It used to
 * return void behind a console.error, which is defensible for
 * `setting.update` and indefensible for `payout.settle`: money leaves the
 * clinic, cannot be recalled, and nothing anywhere records who authorised
 * it. A console line is not a place a clinic owner looks -- the same
 * objection AdminDataLoadBanner exists for.
 *
 * So the money-moving routes read the result and pass ACTIVITY_LOG_WARNING
 * back with their success. Every other caller ignores it and behaves exactly
 * as before, which is why this is a widening rather than a change.
 *
 * The genuinely transactional cases are already handled elsewhere and are a
 * different rule: `care_plan_reviews` and `contact_reveal_log` REVERT the
 * action when their record cannot be written, because there the action is
 * reversible and an untraceable one is the single outcome those routes must
 * not produce.
 */
export async function recordAdminActivity(
  admin: SupabaseClient,
  actorId: string,
  entry: AdminActivityEntry
): Promise<boolean> {
  // Two attempts. The action this records has already happened, so the
  // trail is best-effort by design -- but a single dropped insert used to
  // be the whole of that effort, and the history is what an owner reads to
  // find out who did what. A second attempt costs nothing on the success
  // path and closes the transient failures.
  let lastError = "unknown error";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await admin.from("admin_activity_log").insert({
        actor_id: actorId,
        action: entry.action,
        target_id: entry.targetId ?? null,
        target_label: entry.targetLabel ?? null,
        amount_paise: entry.amountPaise ?? null,
        details: entry.details ?? null,
      });
      if (!error) return true;
      lastError = error.message;
      console.error("admin activity log write failed", entry.action, attempt, error.message);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.error("admin activity log write threw", entry.action, attempt, err);
    }
  }

  // Both attempts failed. The entry used to exist only in the server log
  // above, while All Activity went on reading as the complete history. It
  // goes to admin_activity_gaps instead -- a deliberately minimal table, so
  // whatever refused the main log is unlikely to refuse this -- where System
  // Health counts it and the activity screen lists it. Still best-effort:
  // if even this fails, the console line is all that is left, and the
  // caller still gets `false`.
  try {
    const { error } = await admin.from("admin_activity_gaps").insert({
      actor_id: actorId,
      action: entry.action,
      target_id: entry.targetId ?? null,
      target_label: entry.targetLabel ?? null,
      amount_paise: entry.amountPaise ?? null,
      details: entry.details ?? null,
      error: lastError.slice(0, 500),
    });
    if (error) console.error("admin activity gap could not be recorded either", entry.action, error.message);
  } catch (err) {
    console.error("admin activity gap could not be recorded either", entry.action, err);
  }
  return false;
}

// Labels for the Activity Log screen. Kept beside the action union so a new
// action can't be added without deciding how it reads to a human.
export const ADMIN_ACTIVITY_LABELS: Record<AdminActivityAction, string> = {
  "account.approve": "Approved account",
  "account.decline": "Declined account",
  "account.create": "Created account",
  "account.set_active": "Changed account status",
  "account.delete": "Deleted an account",
  "account.delete_keep_records": "Deleted an account (records kept)",
  "debug.test_accounts.create": "Made test accounts",
  "debug.test_accounts.delete": "Removed test accounts",
  "impersonation.start": "Signed in as a user",
  "impersonation.end": "Stopped signing in as a user",
  "impersonation.action": "Made a change while signed in as a user",
  "account.reset_password": "Reset password",
  "profile_change.approve": "Approved profile change",
  "profile_change.decline": "Declined profile change",
  "session.create": "Created booking",
  "session.assign": "Assigned therapist",
  "session.update": "Edited session",
  "session.cancel": "Cancelled session",
  "payment.goodwill_discount": "Took an amount off a session as goodwill",
  "care_plan.approve": "Approved a recommendation",
  "care_plan.reject": "Turned down a recommendation",
  "care_plan.edit_and_approve": "Approved a recommendation with different numbers",
  "care_plan.withdraw": "Withdrew a recommendation",
  "care_plan.author_on_behalf": "Wrote a recommendation on a therapist's behalf",
  "session.reopen": "Reopened session",
  "session.restore": "Restored session",
  "session.mark_paid_cash": "Marked paid by cash",
  "credits.grant": "Granted sessions",
  "credits.reverse": "Returned a spent session",
  "credits.revive": "Reopened a lapsed package",
  "package.extend_expiry": "Extended programme expiry",
  "package.reassign_therapist": "Reassigned programme therapist",
  "payout.settle": "Settled payout",
  "payout.settle_hospital": "Paid a hospital",
  "payout_request.start_review": "Started payout review",
  "payout_request.complete": "Completed payout request",
  "refund.issue": "Issued refund",
  "refund.review": "Reviewed a Razorpay refund",
  "refund.partial": "Issued partial refund",
  "cash.correct_amount": "Corrected cash collected",
  "cash.mark_remitted": "Marked cash remitted",
  "cash.mark_refund_returned": "Confirmed money owed back was handed over",
  "expense.create": "Recorded a cost",
  "promo.create": "Created a promo code",
  "promo.update": "Changed a promo code",
  "promo.delete": "Deleted a promo code",
  "expense.delete": "Removed a cost",
  "finance.investment_save": "Recorded an investment",
  "finance.investment_delete": "Removed an investment",
  "finance.campaign_save": "Recorded advertising spend",
  "finance.campaign_delete": "Removed an advertising campaign",
  "finance.balance_save": "Recorded what the clinic owns or owes",
  "finance.balance_delete": "Removed an entry from what the clinic owns or owes",
  "therapist.set_revenue_share": "Changed therapist revenue share",
  "therapist.set_home_visit_revenue_share": "Changed therapist home-visit revenue share",
  "therapist.set_weekly_schedule": "Changed therapist working hours",
  "therapist.set_schedule_exception": "Set a schedule exception",
  "therapist.clear_schedule_exception": "Removed a schedule exception",
  "therapist.set_leave": "Changed therapist leave",
  "hospital.onboard": "Onboarded hospital",
  "hospital.set_active": "Changed hospital status",
  "hospital.set_revenue_share": "Changed hospital revenue share",
  "referral.assign": "Assigned referral",
  "referral.decline": "Declined referral",
  "setting.update": "Changed a setting",
  "mission_principle.create": "Added a promise or limit",
  "mission_principle.update": "Edited a promise or limit",
  "mission_principle.delete": "Removed a promise or limit",
  "mission_principle.reorder": "Reordered the promises or limits",
  "patient.update_contact": "Changed a patient's contact details",
  "patient.set_pay_later": "Changed whether a patient may pay after treatment",
  "pay_later.confirm_payment": "Confirmed a payment from a patient on pay later",
  "pay_later.approve_booking": "Approved a pay-later booking",
  "pay_later.decline_booking": "Declined a pay-later booking (the patient pays online instead)",
  "pay_later.reject_payment": "Turned down a payment a patient said they had made",
  "pay_later.write_off": "Wrote off what a patient owed for a session",
  "pay_later.reverse_write_off": "Brought a written-off session back as owed",
  "patient.update_notes": "Edited notes on a patient",
  "therapist.update_contact": "Changed a therapist's contact details",
  "therapist.update_notes": "Edited notes on a therapist",
  "therapist.update_display_content": "Edited a therapist's public write-up",
  "therapist.set_team_visibility": "Changed whether a therapist appears on Team",
  "therapist.set_rating_visibility": "Changed whether a therapist's rating is public",
  "rating.clear": "Cleared a session rating",
  "rating.exclude": "Excluded a session rating from the average",
  "session.update_visit_address": "Changed a home visit's address",
  "session.reply_time_request": "Replied to a home visit's request for a new time",
  "session.open_meet_access": "Reopened a meeting's access",
  "session.retry_meet_sync": "Retried a Meet sync",
  "home_visit.waitlist_status": "Moved a waitlist entry",
  "lead.update_status": "Moved a lead",
  "dev_reachout.update_status": "Moved a developer reachout",
  "dev_reachout.update_note": "Saved a note on a developer reachout",
  "dev_reachout.add_note": "Added a note to a developer reachout",
  "data_request.update": "Updated a data request",
  "grievance.update": "Updated a grievance",
  "dev_reachout.edit_note": "Edited a note on a developer reachout",
  "dev_reachout.delete_note": "Deleted a note on a developer reachout",
  "dev_reachout.delete": "Deleted a developer reachout message",
  "therapist.set_specialty": "Changed a therapist's specialisation",
  "patient.set_condition_type": "Changed a patient's condition type",
  "trusted_code.create": "Created a trusted-patient code",
  "trusted_code.revoke": "Cancelled a trusted-patient code",
  "trusted_code.redeem": "Redeemed a trusted-patient code (pay later granted)",
  "referral.set_capacity_note": "Edited the referral capacity note",
  "condition_access.decide": "Decided a therapist's access to a Health Profile",
  "condition_change.decide": "Decided Health Profile answers",
  "condition_change.direct_edit": "Edited Health Profile answers directly",
  "pain_assessment.create": "Recorded a Pain Map exam",
  "neuro_assessment.create": "Recorded a neurological exam",
  "peds_assessment.create": "Recorded a paediatric exam",
  "outcome_measurement.create": "Recorded a measurement",
  "care_milestone.reopen": "Reopened a milestone marked reached by mistake",
  "care_status.set": "Set a patient's phase, overruled their status or wrote where things stand",
  "profile_widgets.set_kind": "Changed which Health Profile sections a condition type shows",
  "profile_widgets.set_patient": "Changed which Health Profile sections one patient sees",
  "email_controls.set": "Changed an email switch",
  "email.test_send": "Sent a test email",
  "whatsapp_controls.set": "Changed a WhatsApp switch",
  "phone_login.set": "Switched phone sign-in on or off",
  "stats_door.set": "Changed the stats page door",
  "stats_goals.set": "Changed the stats page goals or weekly summary",
  "stats.names_revealed": "Showed names on the stats page",
  "clinical_questions.update_intake": "Reworded an intake question",
  "clinical_questions.update_pain_map": "Reworded a Pain Map question",
  "risk.review": "Reviewed a risk signal",
  "data.reset": "Reset all data",
  "log.clear": "Cleared older log entries",
  "catalog.create": "Created catalog item",
  "catalog.update": "Edited catalog item",
  "catalog.delete": "Deleted catalog item",
  "admin.set_scope": "Changed admin access",
};

/** Settings whose column name, even spelled out, is not a thing an owner knows
 *  by that name. */
const SETTING_SUBJECT: Record<string, string> = {
  entitlement_ledger_authoritative: "How remaining sessions are counted",
  online_booking_lead_time_hours: "How far ahead patients must book online",
  package_therapist_lock_enabled: "One therapist for a whole programme",
};

/** What a setting change was made to, in words. The log keeps the column's own
 *  name; "online_booking_lead_time_hours" on Home reads as a fault. */
export function activitySubject(action: string, label: string | null | undefined): string | null {
  if (!label) return null;
  if (!action.startsWith("setting.") || !/^[a-z0-9_]+$/.test(label)) return label;
  if (SETTING_SUBJECT[label]) return SETTING_SUBJECT[label];
  const words = label.replace(/_enabled$/, "").replace(/_/g, " ");
  return words[0].toUpperCase() + words.slice(1);
}

// Which actions moved money -- drives the Activity Log's "money only"
// filter. Derived from the action name rather than a second hand-kept list.
export function isMoneyAction(action: string): boolean {
  return (
    action.startsWith("payout") ||
    (action.startsWith("refund") && action !== "refund.review") ||
    action.startsWith("cash.") ||
    action.startsWith("expense.") ||
    action.startsWith("finance.") ||
    action.startsWith("promo.") ||
    action === "session.mark_paid_cash" ||
    action === "hospital.set_revenue_share" ||
    action === "therapist.set_revenue_share" ||
    action === "therapist.set_home_visit_revenue_share" ||
    // Handing a forfeited session back is money: the patient keeps value
    // they had otherwise lost, and the clinic's recognised revenue moves
    // with it.
    action === "session.restore" ||
    action.startsWith("credits.")
  );
}
