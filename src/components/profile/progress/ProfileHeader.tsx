import type { ProfileSubject } from "@/lib/childVoice";
import type { ReactNode } from "react";
import PhaseBar from "@/components/profile/progress/PhaseBar";
import ProfileStatusPill from "@/components/profile/progress/ProfileStatusPill";
import WhereThingsStand from "@/components/profile/progress/WhereThingsStand";
import { describePhase } from "@/lib/phaseSuggestion";
import { formatClinicDate } from "@/lib/formatDateTime";
import type { ActiveOverride } from "@/lib/careStatus";
import type { StatusResult } from "@/lib/profileStatus";
import type { ProfileKind } from "@/lib/outcomeMeasures";
import type { Voice } from "@/lib/progressView";
import type { WhereThingsStandView } from "@/lib/whereThingsStand";
import { effectiveStatus } from "@/lib/profileStatus";
import CallClinicLine, { type ClinicPhoneRead } from "@/components/profile/CallClinicLine";

/**
 * The top of a Health Profile (orthopaedic, neurological, Parkinson's): who
 * and what (name, condition line, the condition-type chip and any extra
 * chips, "filled in with ..."), the status pill (the computed status, or the
 * physiotherapist's overrule with its reason), the four-stage phase bar for
 * the record's profile kind and "Where things stand".
 *
 * An override whose read failed is not drawn as "no override": the pill is
 * the computed status plus a line saying the physiotherapist's view could
 * not be checked (`statusFailed`). A phase the physiotherapist has not set
 * is marked as the plan's suggestion, never presented as theirs.
 */
export default function ProfileHeader({
  voice,
  subject = "self",
  profileKind,
  name,
  conditionLine,
  chipLabel,
  extraChips = [],
  provenance = null,
  carerLine = null,
  notes = [],
  safetyRow = null,
  computed,
  override,
  phase,
  phaseIsInferred,
  statusFailed,
  stand,
  lastReviewAt,
  controls,
  recordEmpty = false,
  extra = null,
  clinicPhone = null,
}: {
  voice: Voice;
  /** Who the patient-voice sentences are about (childVoice.ts): "child" speaks to a parent ("your child's ..."). */
  subject?: ProfileSubject;
  /** Which kind's four phases the bar shows. */
  profileKind: ProfileKind;
  /** Null when the page's title is already the name: the card then leads with
   *  what they came in with. */
  name: string | null;
  /** "Right knee pain after a fall" - the patient's own words, or null. */
  conditionLine: string | null;
  chipLabel: string;
  /** More chips beside the condition type (the Parkinson's group, "Tested in
   *  ON time"): short facts, each already worded for the reader. */
  extraChips?: string[];
  /** "Filled in with your physiotherapist": who wrote the record, or null. */
  provenance?: string | null;
  /** Who helps the patient at home, already worded for the reader ("Her son,
   *  Ramesh, joins the home visits"): the geriatric carer pre-step
   *  (geriatricProfile.ts `geriatricCarerLine`), or null. A fact about the
   *  household, not a change of voice -- the page still speaks to the
   *  patient. */
  carerLine?: string | null;
  /** Lines saying a read behind the status could not be made (an unreadable
   *  diary, say), so the pill is not read as the whole picture. */
  notes?: string[];
  /** A row of safety limits under the identity lines (the heart and lung
   *  page: the patient's oxygen stop limit, the beta-blocker note, the
   *  surgeon's precautions), visible without scrolling. */
  safetyRow?: ReactNode;
  computed: StatusResult;
  override: ActiveOverride | null;
  phase: string | null;
  phaseIsInferred: boolean;
  statusFailed: boolean;
  /** "Where things stand", shaped by whereThingsStand.ts. */
  stand: WhereThingsStandView;
  lastReviewAt: string | null;
  /** The physiotherapist's phase and status controls, when the viewer may use them. */
  controls?: ReactNode;
  /** No exam and no test on file, and every read behind that worked. A
   *  clinician then gets one line instead of an unknown status, an unset
   *  phase, an unmarked bar and an unwritten summary, each saying so. */
  recordEmpty?: boolean;
  /** Inside the card, under the status (the patient's page: where their
   *  answers stand with the clinic). */
  extra?: ReactNode;
  /** The patient's page: the clinic's phone, for the calm next step beside
   *  "Needs attention". Null on a clinician's screen. */
  clinicPhone?: ClinicPhoneRead | null;
}) {
  const clinician = voice === "clinician";
  // With no name to lead with, what they came in with is the heading and the
  // rest of that line (an age, a date) stays a line.
  const [cameWith, ...rest] = (conditionLine ?? "").split(" · ");
  const heading = name ?? (cameWith || chipLabel);
  const underHeading = name ? conditionLine : rest.join(" · ");
  // The patient reads one card: the status, where things stand and the next
  // step together (B2). A clinician keeps the two cards they work from.
  const oneCard = !clinician;
  const shownStatus = effectiveStatus(computed, override ? { status: override.status, reason: override.reason, setAt: override.setAt } : null).status;
  // "Not enough to tell yet" is for the person who can change it.
  const hasStatus = clinician || shownStatus !== "unknown";
  const standCard = <WhereThingsStand view={stand} voice={voice} subject={subject} loadFailed={statusFailed} />;
  // Nothing written and nothing to work out yet: the patient is not shown a
  // box saying that something will be in it one day.
  const hasStand = stand.source !== "none" || statusFailed;
  const phaseText = describePhase({ phase, suggested: phaseIsInferred, voice, subject });
  // Generated wording over an empty record has only the diary to speak of,
  // and the falls tile and the diary below say that themselves.
  const nothingYet =
    clinician && recordEmpty && shownStatus === "unknown" && !override && !phase && stand.source !== "written" && !statusFailed && !lastReviewAt && notes.length === 0;
  return (
    <div className="space-y-4">
      <header className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 ${clinician ? "shadow-sm" : ""}`}>
        <div className={`grid gap-5 ${nothingYet ? "" : "lg:grid-cols-2 lg:gap-8"}`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={`font-display font-extrabold tracking-tight text-slate-900 [overflow-wrap:anywhere] ${name ? "text-2xl" : "text-xl"}`}>{heading}</h2>
              {heading !== chipLabel && (
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-900">
                  {chipLabel}
                </span>
              )}
              {extraChips.map((chip) => (
                <span key={chip} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800">
                  {chip}
                </span>
              ))}
            </div>
            {underHeading && <p className="mt-1.5 text-sm leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{underHeading}</p>}
            {provenance && <p className="mt-0.5 text-xs text-slate-600">{provenance}</p>}
            {carerLine && <p className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">{carerLine}</p>}
            {safetyRow && <div className="mt-3">{safetyRow}</div>}
            {nothingYet && (
              <p className="mt-3 text-sm text-slate-700" data-testid="record-empty">
                No exam or test recorded yet. The status, stage and graph start with the first one.
              </p>
            )}
            <div className={nothingYet ? "hidden" : "mt-3"}>
              {hasStatus && !nothingYet && (
                <ProfileStatusPill
                  computed={computed}
                  override={override ? { status: override.status, reason: override.reason, setAt: override.setAt } : null}
                  voice={voice}
                  subject={subject}
                  showReason
                />
              )}
              {override?.stale && clinician && (
                <p role="status" className="mt-1.5 text-xs font-semibold text-amber-900">
                  There has been a review since you overruled this. Look at it again.
                </p>
              )}
              {statusFailed && (
                <p role="status" className="mt-1.5 text-xs text-amber-900">
                  {clinician
                    ? "We couldn't check whether your physiotherapist has overruled this status, so the computed one is shown."
                    : "We couldn't check your physiotherapist's latest view just now, so this is worked out from your results alone."}
                </p>
              )}
              {notes.map((note) => (
                <p key={note} role="status" className="mt-1.5 text-xs text-amber-900">
                  {note}
                </p>
              ))}
            </div>
          </div>

          {!nothingYet && (clinician || phaseText.headline || lastReviewAt) && (
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm text-slate-700">
              {phaseText.headline && (
                <span>
                  <strong className="text-slate-900">{phaseText.headline}</strong>
                  {phaseText.detail ? ` ${phaseText.detail}` : ""}
                </span>
              )}
              {lastReviewAt && <span>Last review {formatClinicDate(lastReviewAt)}</span>}
            </div>
            <PhaseBar profileKind={profileKind} currentPhase={phase} suggested={phaseIsInferred} voice={voice} subject={subject} />
          </div>
          )}
        </div>
        {!clinician && shownStatus === "needs_attention" && clinicPhone && (
          <CallClinicLine
            phone={clinicPhone}
            message={
              subject === "child"
                ? "Your child's physiotherapist will go through this with you. If anything has changed or you are worried, call the clinic - we would rather hear from you."
                : "Your physiotherapist will go through this with you. If anything has changed or you are worried, call the clinic - we would rather hear from you."
            }
          />
        )}
        {oneCard && hasStand && <div className="mt-4 border-t border-slate-100 pt-4 [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent [&>section]:p-0 [&>section]:shadow-none">{standCard}</div>}
        {extra && <div className="mt-4 border-t border-slate-100 pt-4">{extra}</div>}
        {controls && <div className="mt-4 border-t border-slate-100 pt-4">{controls}</div>}
      </header>

      {!oneCard && !nothingYet && standCard}
    </div>
  );
}
