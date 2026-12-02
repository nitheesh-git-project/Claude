import { describeRefundForPatient } from "@/lib/refundState";
import { ADMIN_ACTIVITY_LABELS } from "@/lib/adminActivityLog";
import { adminScreenHref, type AdminSectionKey } from "@/lib/adminNav";
import { formatClinicDate, formatClinicDateTime } from "@/lib/formatDateTime";
import { formatRupees } from "@/lib/formatMoney";
// The notification feed every dashboard shows, derived rather than stored.
//
// The admin already had a real audit trail (admin_activity_log); patients,
// therapists and hospitals had nothing, so each dashboard invented its own
// "recent" list with different wording and ordering. This module turns the
// rows those pages already query into one shape, so all four dashboards
// render the same feed component and a person moving between roles reads
// the same vocabulary.
//
// Deriving instead of writing a notifications table is deliberate: every
// event here is already a row somewhere (an appointment's status, a
// payout, a change request), and a second copy would be one more thing to
// keep in sync -- and there is no cron in this deployment to write it.
// The cost is that "read/unread" doesn't exist; `needsYou` marks what is
// still waiting on the viewer instead, which is the question a person
// actually opens a dashboard to answer.

export type FeedTone = "neutral" | "info" | "good" | "warn" | "bad";

export type FeedItem = {
  id: string;
  /** ISO timestamp; the feed sorts on this, newest first. */
  at: string;
  icon: string;
  tone: FeedTone;
  title: string;
  detail?: string;
  href?: string;
  /** True when the viewer still has to do something about it. Drives the
   *  "N need you" count above the feed. */
  needsYou?: boolean;
};

/**
 * Newest first, with anything still waiting on the viewer pinned above it.
 *
 * The pinning is the point and it was missing: `needsYou` was counted but
 * not ordered on, so an item sorted purely by date could fall off the end
 * of a busy feed at exactly the moment it mattered most. A programme paid
 * for a month ago with sessions still unbooked is the case that made it
 * obvious -- it dates from the payment, so the longer it went unanswered
 * the further down it sank, which is precisely backwards.
 */
/** At most this many items saying the same thing. Beyond it, a feed stops
 *  being a list of what happened and becomes one sentence repeated. */
export const MAX_PER_TITLE = 3;

export function sortFeed(items: FeedItem[], limit = 12): FeedItem[] {
  const ordered = [...items]
    .filter((i) => !!i.at)
    .sort((a, b) => {
      const needs = Number(!!b.needsYou) - Number(!!a.needsYou);
      if (needs !== 0) return needs;
      return new Date(b.at).getTime() - new Date(a.at).getTime();
    });

  // One kind of item may not crowd out every other kind.
  //
  // Pinning `needsYou` above everything else fixed items sinking as they
  // aged, and introduced this: a patient with a dozen abandoned checkouts
  // filled all twelve slots with "Payment not completed" and never saw that
  // they had sessions they had already paid for and never booked -- the
  // single most valuable thing the feed can tell them. Repeats past the
  // third are dropped rather than paged, because the twelfth identical line
  // was never information; the first one already said it.
  const seen = new Map<string, number>();
  const out: FeedItem[] = [];
  for (const item of ordered) {
    const count = seen.get(item.title) ?? 0;
    if (count >= MAX_PER_TITLE) continue;
    seen.set(item.title, count + 1);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export function countNeedsYou(items: FeedItem[]): number {
  return items.filter((i) => i.needsYou).length;
}

// ---------------------------------------------------------------------------
// Row shapes. Each page maps its own query rows into these before calling a
// builder, so this module never has to know a table's full column list.

export type FeedAppointment = {
  id: string;
  slot_time: string | null;
  status: string;
  visit_mode?: string | null;
  payment_status?: string | null;
  /** Optional for the same reason as `refund_status` below: a feed built
   *  from a select that did not ask for it describes an ordinary prepaid
   *  session rather than guessing at terms nobody granted. */
  payment_terms?: string | null;
  created_at?: string | null;
  therapist_name?: string | null;
  patient_name?: string | null;
  session_code?: string | null;
  /** Booked against a programme (an online package or a home-visit
   *  purchase) and still waiting on the clinic's assign -- the patient's
   *  item then says "booked - confirming your therapist" rather than
   *  "waiting for a therapist" (isBookedAwaitingTherapist). Optional: a feed
   *  built without it keeps the old wording. */
  awaiting_programme_therapist?: boolean;
  /** `pending` while the clinic has yet to approve a pay-later booking. */
  pay_later_approval?: string | null;
  /** Optional, and read through describeRefundForPatient -- a feed built
   *  from a select that did not ask for these simply says nothing about a
   *  refund rather than guessing there wasn't one. */
  refund_status?: string | null;
  refund_amount_paise?: number | null;
  refund_reason?: string | null;
  refunded_at?: string | null;
};

export type FeedRequest = {
  id: string;
  status: string;
  created_at: string;
  admin_notes?: string | null;
  label?: string;
  /** Who submitted it. The patient sees a therapist's submissions as well
   *  as their own, and the two need different wording -- see
   *  buildPatientFeed. */
  submitted_by_role?: string | null;
};

export type FeedPayout = {
  id: string;
  status: string;
  amount_paise: number;
  created_at: string;
  paid_at?: string | null;
};

export type FeedReferral = {
  id: string;
  status: string;
  created_at: string;
  patient_name?: string | null;
};

const money = (paise: number) => `₹${formatRupees(paise)}`;

export type HomeExercisesFeedInput = {
  planId: string;
  /** Exercises on the plan that the library still has. */
  count: number;
  publishedAt: string;
  /** The newest time one was practised with the physiotherapist, if ever. */
  lastPracticedAt: string | null;
  /** A child's record reads in the parent's voice. */
  parent: boolean;
};

/** "Your home exercises": neutral, not `needsYou`, linking to the card on the
 *  Health Profile page. Null for no plan or an empty one. Dates in the clinic's zone. */
export function homeExercisesFeedItem(input: HomeExercisesFeedInput | null | undefined): FeedItem | null {
  if (!input || input.count <= 0) return null;
  const n = `${input.count} ${input.count === 1 ? "exercise" : "exercises"}`;
  const from = input.parent ? "your child's physiotherapist" : "your physiotherapist";
  const last = input.lastPracticedAt ? `, last practised together on ${formatClinicDate(input.lastPracticedAt)}` : "";
  return {
    id: `home-exercises-${input.planId}`,
    at: input.lastPracticedAt ?? input.publishedAt,
    icon: "fa-person-walking",
    tone: "neutral",
    title: "Your home exercises",
    detail: `${n} from ${from}${last}`,
    href: "/patient/dashboard/health-profile#home-exercises",
  };
}

/** A patient's own feed: their sessions, their intake submissions, their
 *  package purchases. */
export function buildPatientFeed({
  appointments,
  conditionRequests,
  carePlan,
  unscheduled = [],
  homeExercises = null,
  owedPayLaterIds = null,
}: {
  appointments: FeedAppointment[];
  conditionRequests: FeedRequest[];
  /**
   * The delivered pay-later sessions still owed (`isOpenPayLaterSession`), by
   * id. Null when that read failed or was not made: a completed session on
   * terms then gets no item, because "owed" and "nothing to pay" are both
   * claims and the feed cannot tell a settled or written-off one apart.
   */
  owedPayLaterIds?: ReadonlySet<string> | null;
  /** The patient's active Home exercises plan, summarised; null when there is
   *  none OR it could not be read (an unreadable plan shows nothing, never a
   *  false "none yet"). */
  homeExercises?: HomeExercisesFeedInput | null;
  /** The live recommendation, when there is one. */
  carePlan?: { id: string; authoredAt: string; title: string } | null;
  /**
   * Programmes with sessions paid for and not yet in the diary.
   *
   * The one thing a patient can buy and then receive nothing for. Paying is
   * the hard part and it is already done; what is left is a calendar step
   * on a screen they have to think to visit, and a patient who never takes
   * it has paid the clinic for treatment they will not get. So it is
   * `needsYou` and it stays until the balance is spent.
   */
  unscheduled?: { purchaseId: string; title: string; pending: number; since: string }[];
}): FeedItem[] {
  const items: FeedItem[] = [];

  // Pinned by needsYou: a recommendation is the one thing on a patient's
  // dashboard that is genuinely blocked on them and costs money to answer.
  if (carePlan) {
    items.push({
      id: `care-plan-${carePlan.id}`,
      at: carePlan.authoredAt,
      icon: "fa-lightbulb",
      tone: "info",
      title: "Your physiotherapist recommended a programme",
      detail: carePlan.title,
      href: "/patient/dashboard/suggested",
      needsYou: true,
    });
  }

  // A calm row, never an alert: nothing here is waiting on the patient.
  const exerciseRow = homeExercisesFeedItem(homeExercises);
  if (exerciseRow) items.push(exerciseRow);

  // Several programmes with sessions left read as one item, not a stack of
  // near-identical rows.
  if (unscheduled.length > 1) {
    const total = unscheduled.reduce((n, u) => n + u.pending, 0);
    const titles = [...new Set(unscheduled.map((u) => u.title))];
    items.push({
      id: "unscheduled-all",
      at: unscheduled.map((u) => u.since).sort().at(-1) ?? unscheduled[0].since,
      icon: "fa-calendar-plus",
      tone: "warn",
      needsYou: true,
      title: `${total} sessions still to book across ${unscheduled.length} programmes`,
      detail: `${titles.join(", ")} - you've paid for these. Pick your times whenever suits you.`,
      href: "/patient/dashboard/packages",
    });
  }
  for (const u of unscheduled.length > 1 ? [] : unscheduled) {
    items.push({
      id: `unscheduled-${u.purchaseId}`,
      at: u.since,
      icon: "fa-calendar-plus",
      tone: "warn",
      needsYou: true,
      title: `${u.pending} session${u.pending === 1 ? "" : "s"} still to book`,
      detail: `${u.title} - you've paid for these. Pick your times whenever suits you.`,
      href: "/patient/dashboard/packages",
    });
  }

  for (const a of appointments) {
    const when = a.slot_time ?? a.created_at ?? "";
    const mode = a.visit_mode === "home_visit" ? "Home visit" : "Video session";
    if (a.status === "requested" && a.awaiting_programme_therapist) {
      // Paid from a programme and booked; the clinic confirms who takes it.
      items.push({
        id: `appt-${a.id}`,
        at: a.created_at ?? when,
        icon: "fa-hourglass-half",
        tone: "info",
        title: `${mode} booked - confirming your physiotherapist`,
        detail: when
          ? `${formatClinicDateTime(when)}. The clinic is confirming your physiotherapist - you'll see the joining details here once it's confirmed.`
          : "The clinic is confirming your physiotherapist - you'll see the joining details here once it's confirmed.",
        href: "/patient/dashboard/sessions",
      });
    } else if (a.status === "requested" && a.pay_later_approval === "pending") {
      // Pay later is approved by a person for every booking (owner's
      // decision); until then nothing else about the session is decided.
      items.push({
        id: `appt-${a.id}`,
        at: a.created_at ?? when,
        icon: "fa-hourglass-half",
        tone: "info",
        title: `${mode} - waiting for the clinic to approve pay later`,
        detail: "The clinic approves each pay-later booking, then confirms your time and your physiotherapist.",
        href: "/patient/dashboard/sessions",
      });
    } else if (
      a.status === "requested" &&
      a.therapist_name &&
      (a.payment_status === "paid" || a.payment_terms === "pay_later")
    ) {
      // Somebody is on it already; only the clinic's confirmation is
      // outstanding. "Waiting for a physiotherapist" here told a patient
      // nobody had been found when their therapist was named on the card.
      items.push({
        id: `appt-${a.id}`,
        at: a.created_at ?? when,
        icon: "fa-hourglass-half",
        tone: "info",
        title: `${mode} with ${a.therapist_name} - the clinic is confirming`,
        detail: `${a.therapist_name} is assigned. The clinic confirms your time - you'll see the joining details here once it's confirmed.`,
        href: "/patient/dashboard/sessions",
      });
    } else if (a.status === "requested") {
      items.push({
        id: `appt-${a.id}`,
        at: a.created_at ?? when,
        icon: "fa-hourglass-half",
        tone: "warn",
        title: `${mode} waiting for a physiotherapist`,
        detail: "The clinic is assigning someone - you'll see the joining details here once it's confirmed.",
        href: "/patient/dashboard/sessions",
      });
    } else if (a.status === "confirmed") {
      items.push({
        id: `appt-${a.id}`,
        at: when,
        icon: "fa-circle-check",
        tone: "good",
        title: `${mode} confirmed${a.therapist_name ? ` with ${a.therapist_name}` : ""}`,
        detail: when ? formatClinicDateTime(when) : undefined,
        href: "/patient/dashboard/sessions",
      });
    } else if (a.status === "cancelled") {
      // Once the refund is decided, say what it was. "Any refund due
      // follows the cancellation window" was the only thing this ever said,
      // which leaves the patient to work out the answer from a rule -- on
      // the one item where the answer is already recorded.
      const refund = describeRefundForPatient(a);
      items.push({
        id: `appt-${a.id}`,
        at: when,
        icon: "fa-circle-xmark",
        tone: "bad",
        title: `${mode} cancelled`,
        detail:
          refund.state === "none"
            ? "Any refund due follows the cancellation window."
            : refund.label,
        href: "/patient/dashboard/payments",
      });
    }
    {
      // A refund that failed at the gateway: the patient is out of pocket
      // and the clinic's alert strip has it as urgent work. Pinned like every
      // other needsYou item so it stays in view until it is sent, and
      // separate from the cancellation above so it survives a partial refund
      // on a session that was never cancelled.
      const refund = describeRefundForPatient(a);
      if (refund.state === "failed") {
        items.push({
          id: `refund-${a.id}`,
          at: refund.at ?? when,
          icon: "fa-triangle-exclamation",
          tone: "bad",
          title: "Refund delayed",
          detail: "It didn't go through automatically, so our team is sending it by hand. Contact us if you have a question.",
          href: "/patient/dashboard/payments",
          needsYou: true,
        });
      }
    }
    // A booking still waiting for pay-later approval already has its item
    // above; "This session is booked" beside it would be untrue.
    const awaitingPayLaterApproval = a.status === "requested" && a.pay_later_approval === "pending";
    if (
      a.payment_status === "unpaid" &&
      a.status !== "cancelled" &&
      !(a.payment_terms === "pay_later" && awaitingPayLaterApproval)
    ) {
      // Two opposite facts wear the same `unpaid` here, which is why
      // `payment_terms` exists at all. One is an abandoned checkout, where
      // the session is genuinely not booked and the patient has to act. The
      // other is a patient the clinic asked to pay afterwards -- their
      // session IS booked, nothing is owed until it has happened, and the
      // original wording scolds them for honouring the arrangement.
      const onTerms = a.payment_terms === "pay_later";
      if (onTerms && a.status === "completed") {
        // Delivered on terms. This used to fall through to "Nothing to pay
        // up front... added to what you owe once it has happened" -- on a
        // session that HAD happened and was owed, right under the widget
        // saying what they owe. Still informational, never needsYou (the
        // clinic's most trusted patients get no to-do pinned on them).
        if (owedPayLaterIds?.has(a.id)) {
          items.push({
            id: `paylater-${a.id}`,
            at: when,
            icon: "fa-handshake-angle",
            tone: "neutral",
            title: "Added to what you owe",
            detail: "This session has happened. Settle it from Payments whenever suits you.",
            href: "/patient/dashboard/payments#owed",
            needsYou: false,
          });
        }
        continue;
      }
      items.push(
        onTerms
          ? {
              id: `paylater-${a.id}`,
              at: a.created_at ?? when,
              icon: "fa-handshake-angle",
              tone: "neutral",
              title: "Nothing to pay up front",
              detail:
                "This session is booked. It'll be added to what you owe once it has happened.",
              href: "/patient/dashboard/sessions",
              // Informational, never needsYou: there is nothing for them to
              // do, and pinning it above everything else would put a
              // permanent to-do on the dashboard of the patients the clinic
              // trusts most.
              needsYou: false,
            }
          : {
              id: `pay-${a.id}`,
              at: a.created_at ?? when,
              icon: "fa-indian-rupee-sign",
              tone: "warn",
              title: "Payment not completed",
              // A completed session IS booked -- it has happened; it can
              // still be paid from its card.
              detail:
                a.status === "completed"
                  ? "This session has happened and isn't paid for yet."
                  : "This session isn't booked until payment goes through.",
              href: "/patient/dashboard/sessions",
              needsYou: true,
            }
      );
    }
  }

  // These rows are visible to the patient whoever wrote them
  // (condition_change_requests_select_involved matches on patient_id), so
  // who submitted decides the wording. Told flatly, a therapist's own
  // submission would announce "your health profile was sent for review"
  // about something the patient never sent -- and a declined one would
  // land on them as a to-do they cannot act on.
  for (const r of conditionRequests) {
    const byTherapist = r.submitted_by_role === "therapist";
    if (r.status === "pending") {
      items.push({
        id: `cond-${r.id}`,
        at: r.created_at,
        icon: "fa-file-waveform",
        tone: "info",
        title: byTherapist
          ? "Your physiotherapist updated your health profile"
          : "Health profile sent for review",
        detail: byTherapist
          ? "The clinic is checking it before it goes on your record."
          : "Your physiotherapist sees the previous answers until the clinic approves this one.",
        href: "/patient/dashboard/health-profile",
      });
    } else if (r.status === "declined") {
      // A therapist's declined submission is the therapist's and the
      // admin's business. Showing it here would be a nudge with nothing
      // behind it.
      if (byTherapist) continue;
      items.push({
        id: `cond-${r.id}`,
        at: r.created_at,
        icon: "fa-rotate-left",
        tone: "warn",
        title: "Health profile came back with a note",
        detail: r.admin_notes ?? "Open the questions again to fix it and resend.",
        href: "/patient/dashboard/health-profile",
        needsYou: true,
      });
    } else if (r.status === "approved") {
      items.push({
        id: `cond-${r.id}`,
        at: r.created_at,
        icon: "fa-circle-check",
        tone: "good",
        title: byTherapist ? "Your health profile is ready" : "Health profile approved",
        // The unlock announcement, and the most useful item in this
        // flow: until a therapist fills the record in, the patient's own
        // Health Profile is read-only and there is nothing telling them
        // when that changes.
        detail: byTherapist
          ? "Your physiotherapist has filled it in - you can read it and add to it now."
          : "Your physiotherapist can now read your answers.",
        href: "/patient/dashboard/health-profile",
      });
    }
  }

  return sortFeed(items);
}

/** A therapist's feed: what was assigned to them, what they still have to
 *  record, and what they were paid. */
export function buildTherapistFeed({
  appointments,
  payouts,
  accessGrants,
  onboardingPatients = [],
  carePlanAnswers = [],
  carePlanDecisions = [],
  awaitingRecommendation = [],
}: {
  appointments: FeedAppointment[];
  payouts: FeedPayout[];
  accessGrants: FeedRequest[];
  /** Recommendations this therapist wrote that the patient has answered.
   *  Neither outcome is `needsYou` -- there is nothing to do about either,
   *  and marking them so would train the therapist to ignore the badge --
   *  but a clinician who recommended a course of treatment and never
   *  learned the answer has to go hunting through a chart for it. */
  carePlanAnswers?: {
    id: string;
    patientId: string;
    patientName: string;
    title: string;
    status: "accepted" | "declined";
    answeredAt: string;
  }[];
  /** What the clinic decided about recommendations this therapist
   *  submitted. A rejection IS `needsYou`, and it is the only care-plan feed
   *  item that is: the thread is closed, the patient has been told nothing,
   *  and the only person who can put that right is the clinician who wrote
   *  it. A recommendation turned down silently is one that never happened.
   *  An approval is not `needsYou` -- it is the outcome they expected -- but
   *  it still appears, because a submission that vanishes into a queue and
   *  never reports back teaches a therapist to stop trusting the queue. */
  carePlanDecisions?: {
    id: string;
    patientId: string;
    patientName: string;
    title: string;
    decision: "approved" | "rejected" | "edited_and_approved";
    reason: string;
    decidedAt: string;
  }[];
  /** Patients assigned to this therapist whose condition record nobody
   *  has written yet. Their own health profile is locked until it is
   *  done, which is why this is a needsYou item rather than a nicety. */
  onboardingPatients?: { id: string; name: string; assignedAt: string }[];
  /** Sessions this therapist completed and has not recommended anything
   *  after. Named, one per patient, rather than folded into a count:
   *  every programme a patient can buy now comes from a recommendation
   *  written here, so this is the only step between a delivered
   *  consultation and a course of treatment -- and an aggregate figure on
   *  the Overview is read as a score rather than as a list of people
   *  waiting to hear. */
  awaitingRecommendation?: {
    appointmentId: string;
    patientId: string;
    patientName: string;
    completedAt: string;
  }[];
}): FeedItem[] {
  const items: FeedItem[] = [];
  const now = Date.now();

  for (const decision of carePlanDecisions) {
    const rejected = decision.decision === "rejected";
    const changed = decision.decision === "edited_and_approved";
    items.push({
      id: `care-plan-decision-${decision.id}`,
      at: decision.decidedAt,
      icon: rejected ? "fa-circle-xmark" : changed ? "fa-pen-to-square" : "fa-circle-check",
      tone: rejected ? "warn" : changed ? "neutral" : "good",
      needsYou: rejected,
      title: rejected
        ? `The clinic turned down your recommendation for ${decision.patientName}`
        : changed
          ? `The clinic approved your recommendation for ${decision.patientName}, with changes`
          : `The clinic approved your recommendation for ${decision.patientName}`,
      detail: `${decision.title} - ${decision.reason}`,
      // The patient's own chart, not a list: a rejection is rewritten from
      // the thread it sits beside. `/therapist/dashboard/patients` was a
      // route that has never existed -- My Patients is `health-profile` --
      // so both of these care-plan items 404'd for their whole life.
      href: `/therapist/dashboard/health-profile/${decision.patientId}`,
    });
  }

  for (const plan of carePlanAnswers) {
    const accepted = plan.status === "accepted";
    items.push({
      id: `care-plan-answer-${plan.id}`,
      at: plan.answeredAt,
      icon: accepted ? "fa-circle-check" : "fa-circle-minus",
      tone: accepted ? "good" : "neutral",
      title: accepted
        ? `${plan.patientName} accepted your recommendation`
        : `${plan.patientName} declined your recommendation`,
      detail: accepted
        ? `${plan.title} - their sessions are ready to book.`
        : `${plan.title} - you can recommend again after their next session.`,
      href: `/therapist/dashboard/health-profile/${plan.patientId}`,
    });
  }

  for (const p of onboardingPatients) {
    items.push({
      id: `onboard-${p.id}`,
      at: p.assignedAt,
      icon: "fa-clipboard-question",
      tone: "warn",
      title: `Onboarding needed - ${p.name}`,
      detail:
        "Four questions to set the condition type, then that type's own seven. Their Health Profile stays locked to them until it is done.",
      href: `/therapist/dashboard/health-profile/${p.id}`,
      needsYou: true,
    });
  }

  for (const pending of awaitingRecommendation) {
    items.push({
      id: `awaiting-recommendation-${pending.appointmentId}`,
      at: pending.completedAt,
      icon: "fa-notes-medical",
      tone: "warn",
      title: `${pending.patientName} is waiting to hear what next`,
      detail:
        "You saw them and haven't recommended anything yet. Open the session note to write one, or leave it - nothing is chased.",
      href: `/therapist/dashboard/health-profile/${pending.patientId}`,
      needsYou: true,
    });
  }

  for (const a of appointments) {
    const when = a.slot_time ?? a.created_at ?? "";
    const mode = a.visit_mode === "home_visit" ? "Home visit" : "Video session";
    if (a.status === "confirmed") {
      const upcoming = when ? new Date(when).getTime() > now : false;
      items.push({
        id: `appt-${a.id}`,
        // Booked: dated by the booking. Finished and waiting to be marked
        // complete: dated by the session, which is what makes it overdue.
        at: upcoming ? a.created_at ?? when : when,
        icon: upcoming ? "fa-calendar-check" : "fa-clipboard-check",
        tone: upcoming ? "good" : "warn",
        title: upcoming
          ? `${mode} booked${a.patient_name ? ` with ${a.patient_name}` : ""}`
          : `${mode} finished - mark it complete`,
        detail: when ? formatClinicDateTime(when) : undefined,
        href: "/therapist/dashboard/sessions",
        needsYou: !upcoming,
      });
    }
    if (a.status === "completed") {
      items.push({
        id: `appt-done-${a.id}`,
        at: when,
        icon: "fa-circle-check",
        tone: "good",
        title: `${mode} completed${a.patient_name ? ` - ${a.patient_name}` : ""}`,
        href: "/therapist/dashboard/sessions",
      });
    }
  }

  for (const p of payouts) {
    items.push({
      id: `payout-${p.id}`,
      at: p.paid_at ?? p.created_at,
      icon: "fa-money-bill-transfer",
      tone: p.status === "paid" ? "good" : "info",
      title: p.status === "paid" ? `Payout of ${money(p.amount_paise)} sent` : `Payout of ${money(p.amount_paise)} pending`,
      href: "/therapist/dashboard/earnings",
    });
  }

  for (const g of accessGrants) {
    if (g.status === "requested") {
      items.push({
        id: `grant-${g.id}`,
        at: g.created_at,
        icon: "fa-key",
        tone: "info",
        title: `Edit access requested${g.label ? ` for ${g.label}` : ""}`,
        detail: "Waiting on the clinic to approve it. You can already read this patient's record.",
        href: "/therapist/dashboard/health-profile",
      });
    } else if (g.status === "approved") {
      items.push({
        id: `grant-${g.id}`,
        at: g.created_at,
        icon: "fa-unlock",
        tone: "good",
        title: `Edit access approved${g.label ? ` for ${g.label}` : ""}`,
        href: "/therapist/dashboard/health-profile",
      });
    }
  }

  return sortFeed(items);
}

/** A hospital's feed: the referrals they sent and what happened to them. */
export function buildHospitalFeed({ referrals }: { referrals: FeedReferral[] }): FeedItem[] {
  return sortFeed(
    referrals.map((r) => {
      // The column holds pending_review, therapist_assigned, invite_sent,
      // converted, declined and withdrawn (referralStatus.ts). This used to
      // test "accepted" and "rejected", which it can never hold, so a referral
      // whose registration link had gone out, or that was declined, still read
      // "waiting on the clinic".
      const tone: FeedTone =
        r.status === "converted" || r.status === "invite_sent" || r.status === "therapist_assigned"
          ? "good"
          : r.status === "declined"
            ? "bad"
            : r.status === "withdrawn"
              ? "neutral"
              : "warn";
      const title =
        r.status === "converted"
          ? "Patient registered"
          : r.status === "invite_sent"
            ? "Registration link sent"
            : r.status === "therapist_assigned"
              ? "Referral accepted - a physiotherapist is on it"
              : r.status === "declined"
                ? "Referral declined"
                : r.status === "withdrawn"
                  ? "Referral withdrawn"
                  : "Referral waiting on the clinic";
      return {
        id: `ref-${r.id}`,
        at: r.created_at,
        icon: "fa-hospital-user",
        tone,
        title: r.patient_name ? `${title} - ${r.patient_name}` : title,
        href: "/hospital/dashboard/referrals",
      };
    })
  );
}

export type FeedActivityRow = {
  id: string;
  action: string;
  created_at: string;
  actor_name?: string | null;
  summary?: string | null;
};

/** The admin's feed is the real audit log, not a derivation -- every
 *  mutating admin route already records one (recordAdminActivity). Pending
 *  queues are passed separately so they can be marked as needing a person. */
/**
 * What an audit action is called on screen.
 *
 * **The written label wins.** Every action in the union already has a
 * sentence in `ADMIN_ACTIVITY_LABELS` -- the same one the Logs section
 * prints -- so the feed and the log cannot call one action two things, and
 * the wording somebody chose is the wording that shows.
 *
 * This used to conjugate the key instead, and the result was confident
 * nonsense on every action whose verb is more than one word: a pay-later
 * grant read **"Patient set pay latered"**, a confirmed settlement "Pay
 * later confirm paymented", a cash hand-back "Cash mark refund returneded".
 * The old comment called that a fallback that stops a new action rendering
 * as a bare identifier -- but a bare identifier is honest and searchable,
 * and mangled English is neither. It is kept for exactly that unknown case
 * and reached by nothing else.
 */
function humaniseAction(action: string): string {
  const written = (ADMIN_ACTIVITY_LABELS as Record<string, string | undefined>)[action];
  if (written) return written;
  const [subject, verb] = action.split(".");
  const words = (value: string) => value.replaceAll("_", " ").trim();
  if (!verb) return words(action).replace(/^./, (c) => c.toUpperCase());
  const past = verb.endsWith("e") ? `${verb}d` : verb.endsWith("y") ? `${verb.slice(0, -1)}ied` : `${verb}ed`;
  return `${words(subject).replace(/^./, (c) => c.toUpperCase())} ${words(past)}`;
}

/**
 * A queue rollup: how many are waiting, and **since when**.
 *
 * The two halves travel together on purpose. These three items used to take
 * a bare count and stamp themselves `new Date()` at render -- so every
 * refresh, and the admin dashboard refreshes on every realtime event, reset
 * "5 signups waiting for approval" to *Just now*. A signup that had been
 * waiting three days read as having just arrived, which is exactly backwards
 * for the one class of item that gets worse the longer it is ignored, and it
 * put the queue at the top of a feed sorted by date for a reason that had
 * nothing to do with the queue.
 *
 * `since` is the **oldest** waiting row's own timestamp -- how long the
 * clinic has actually been sitting on this, which is the question the feed
 * is being asked. Build one with `queueRollup()` rather than by hand; a
 * count with no date is how this regressed in the first place.
 */
export type QueueRollup = { count: number; since: string };

const EMPTY_QUEUE: QueueRollup = { count: 0, since: "" };

/**
 * A rollup from the rows themselves.
 *
 * Takes the oldest `created_at` rather than the newest: a queue's age is the
 * age of the thing that has waited longest, not of the most recent arrival.
 * An empty list yields count 0, and the callers below never push an item for
 * that -- so an item on screen always has a real date behind it, and there
 * is no "unknown date" case to invent a fallback for.
 */
export function queueRollup<T>(
  rows: T[] | null | undefined,
  // Which column dates the row. `created_at` for a queue of things that
  // arrived; the failed-sync queue passes its slot time instead, because a
  // session without a meeting link is urgent by when it is due rather than
  // by when it was booked.
  pick: (row: T) => string | null | undefined = (row) =>
    (row as { created_at?: string | null }).created_at
): QueueRollup {
  const dates = (rows ?? []).map(pick).filter((d): d is string => !!d);
  if ((rows ?? []).length === 0) return EMPTY_QUEUE;
  return {
    count: (rows ?? []).length,
    // A row with no readable date cannot make the queue look newer than it
    // is: with none readable at all the rollup still renders, sorted oldest.
    since: dates.length > 0 ? dates.reduce((a, b) => (a < b ? a : b)) : "",
  };
}

export function buildAdminFeed({
  activity,
  pendingApprovals = EMPTY_QUEUE,
  pendingRequests = EMPTY_QUEUE,
  failedSyncs = EMPTY_QUEUE,
  recommendations = [],
  allowedSections,
}: {
  activity: FeedActivityRow[];
  /** Recommendation events from buildRecommendationPulse, already dated
   *  from their rows and already scoped (no href when the viewer cannot
   *  open the screen). */
  recommendations?: FeedItem[];
  pendingApprovals?: QueueRollup;
  pendingRequests?: QueueRollup;
  failedSyncs?: QueueRollup;
  /** The sections this admin's scope may open (adminScope.ts). A feed item
   *  is a link to work, so one pointing at a screen the viewer cannot open
   *  is not a lighter version of the work -- it is a dead end that quietly
   *  redirects (findTab falls back to the first allowed section). Omitted
   *  means unrestricted, which is what every non-admin caller of the other
   *  builders in this file is. */
  allowedSections?: AdminSectionKey[];
}): FeedItem[] {
  const canOpen = (section: AdminSectionKey) =>
    !allowedSections || allowedSections.includes(section);
  // Bulk edits write one audit row per field, so a single "save settings"
  // click can land ten identical-looking lines in a row. Collapse repeats
  // of the same action+target into one item carrying the count -- the log
  // itself (Settings > Activity) still has every individual row.
  const collapsed = new Map<string, { row: FeedActivityRow; count: number }>();
  for (const a of activity) {
    const key = `${a.action}::${a.summary ?? ""}`;
    const seen = collapsed.get(key);
    if (seen) {
      seen.count += 1;
      if (a.created_at > seen.row.created_at) seen.row = a;
    } else {
      collapsed.set(key, { row: a, count: 1 });
    }
  }

  const items: FeedItem[] = [...collapsed.values()].map(({ row, count }) => ({
    id: `act-${row.id}`,
    at: row.created_at,
    icon: "fa-clock-rotate-left",
    tone: "neutral" as FeedTone,
    title: row.summary ? `${humaniseAction(row.action)} - ${row.summary}` : humaniseAction(row.action),
    detail: [row.actor_name ? `by ${row.actor_name}` : null, count > 1 ? `${count} changes` : null]
      .filter(Boolean)
      .join(" · ") || undefined,
  }));
  items.push(...recommendations);

  if (pendingApprovals.count > 0) {
    items.push({
      id: "queue-approvals",
      at: pendingApprovals.since,
      icon: "fa-user-check",
      tone: "warn",
      title: `${pendingApprovals.count} signup${pendingApprovals.count === 1 ? "" : "s"} waiting for approval`,
      href: adminScreenHref("today", "approvals"),
      needsYou: true,
    });
  }
  if (pendingRequests.count > 0) {
    items.push({
      id: "queue-requests",
      at: pendingRequests.since,
      icon: "fa-file-pen",
      tone: "warn",
      title: `${pendingRequests.count} change request${pendingRequests.count === 1 ? "" : "s"} to review`,
      href: adminScreenHref("today", "approvals"),
      needsYou: true,
    });
  }
  // Sync Health lives under Settings, which only a full admin opens -- and
  // retrying a failed sync is a Settings route too, so for every other
  // scope this is news about something they can neither reach nor fix.
  if (failedSyncs.count > 0 && canOpen("settings")) {
    items.push({
      id: "queue-sync",
      at: failedSyncs.since,
      icon: "fa-triangle-exclamation",
      tone: "bad",
      title: `${failedSyncs.count} session${failedSyncs.count === 1 ? "" : "s"} without a meeting link`,
      detail: "Google Calendar sync failed - retry from Sync Health.",
      href: adminScreenHref("settings", "health"),
      needsYou: true,
    });
  }

  return sortFeed(items, 14);
}
