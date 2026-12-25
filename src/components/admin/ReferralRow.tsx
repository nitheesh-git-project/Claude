import AssignReferralForm from "@/components/admin/AssignReferralForm";
import CopyInviteLinkButton from "@/components/admin/CopyInviteLinkButton";
import DeclineReferralButton from "@/components/admin/DeclineReferralButton";
import FoldRow from "@/components/admin/FoldRow";
import ReferralCapacityNoteForm from "@/components/admin/ReferralCapacityNoteForm";
import { StatusPill } from "@/components/dashboard/SurfaceCard";
import { formatClinicDate } from "@/lib/formatDateTime";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { referralIsAssignable, referralNotAssignableMessage } from "@/lib/referralAssignable";
import { formatReferralStatus, referralStatusTone } from "@/lib/referralStatus";

/**
 * One patient a hospital sent, on People -> Hospitals. Closed: who, from
 * where, and what they are waiting for. Open: how to ring them, what is
 * wrong, and the one form that answers the hospital.
 */
export default function ReferralRow({
  id,
  patientName,
  hospitalName,
  status,
  issue,
  treatment,
  phone,
  language,
  age,
  email,
  consentAt,
  homeVisit,
  pincode,
  therapistName,
  slotTime,
  slotHasPassed,
  linkNote,
  linkUnused,
  inviteToken,
  capacityNote,
  therapists,
  leadTimeHours,
  canManage,
}: {
  id: string;
  patientName: string;
  hospitalName: string;
  status: string;
  issue: string;
  treatment: string | null;
  phone: string | null;
  language: string | null;
  age: number | null;
  email: string | null;
  consentAt: string | null;
  homeVisit: boolean;
  pincode: string | null;
  /** Null until a therapist is on it. */
  therapistName: string | null;
  slotTime: string | null;
  slotHasPassed: boolean;
  /** How long their sign-up link has been out, when it is worth saying. */
  linkNote: string | null;
  linkUnused: boolean;
  /** Null for a desk that may not send it on. */
  inviteToken: string | null;
  capacityNote: string | null;
  therapists: { id: string; full_name: string; specialization?: string | null }[];
  leadTimeHours: number;
  canManage: boolean;
}) {
  return (
    <FoldRow
      testId="referral-row"
      summary={
        <>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">{patientName}</span>
            <span className="block text-sm text-slate-500">
              From {hospitalName}
              {homeVisit ? " · Home visit" : ""}
            </span>
          </span>
          <StatusPill tone={linkUnused ? "warn" : referralStatusTone(status)}>
            {linkUnused ? "Link not used" : formatReferralStatus(status)}
          </StatusPill>
        </>
      }
    >
      {/* The number and their language first: the clinic rings this patient to
          agree a time before the link goes out. */}
      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5">
        <dt className="text-slate-500">Problem</dt>
        <dd className="text-slate-800">
          <strong>{issue}</strong>
          {treatment ? ` - ${treatment}` : ""}
        </dd>
        <dt className="text-slate-500">Phone</dt>
        <dd className="text-slate-800">
          {phone ? (
            <a href={`tel:${phone}`} className="font-semibold text-teal-700 hover:underline">
              {phone}
            </a>
          ) : (
            "No phone on file"
          )}
        </dd>
        <dt className="text-slate-500">Speaks</dt>
        <dd className="text-slate-800">{language?.trim() || "Language not stated"}</dd>
        {age !== null && (
          <>
            <dt className="text-slate-500">Age</dt>
            <dd className="text-slate-800">{age}</dd>
          </>
        )}
        {email && (
          <>
            <dt className="text-slate-500">Email</dt>
            <dd className="break-all text-slate-800">{email}</dd>
          </>
        )}
        {homeVisit && pincode && (
          <>
            <dt className="text-slate-500">Pincode</dt>
            <dd className="text-slate-800">{pincode}</dd>
          </>
        )}
        <dt className="text-slate-500">Consent</dt>
        <dd className={consentAt ? "text-slate-800" : "text-amber-800"}>
          {consentAt
            ? `The hospital confirmed it on ${formatClinicDate(consentAt)}`
            : "Not recorded. They were referred before the form asked."}
        </dd>
        {therapistName && (
          <>
            <dt className="text-slate-500">Session</dt>
            <dd className="text-slate-800">
              {therapistName}, {formatSlotTime(slotTime, "Asia/Kolkata")}
              {slotHasPassed && <span className="block font-semibold text-red-700">This time has passed.</span>}
            </dd>
          </>
        )}
      </dl>

      {therapistName ? (
        (linkNote || inviteToken) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-4">
            {linkNote && (
              <span
                data-testid="admin-referral-link-age"
                className={linkUnused ? "font-semibold text-amber-800" : "text-slate-500"}
              >
                {linkNote}
              </span>
            )}
            {inviteToken && (
              <CopyInviteLinkButton
                inviteToken={inviteToken}
                patientName={patientName}
                phone={phone}
                hospitalName={hospitalName}
              />
            )}
          </div>
        )
      ) : canManage && !referralIsAssignable(status) ? (
        // Declined (or past the link): nothing to assign, and no form that
        // the route would only refuse.
        <p className="text-slate-500" data-testid="referral-not-assignable">
          {referralNotAssignableMessage(status)}
        </p>
      ) : canManage ? (
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <AssignReferralForm
            referralId={id}
            patientName={patientName}
            phone={phone}
            hospitalName={hospitalName}
            therapists={therapists} leadTimeHours={leadTimeHours} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <DeclineReferralButton referralId={id} />
            {status === "pending_review" && (
              <ReferralCapacityNoteForm referralId={id} currentNote={capacityNote} />
            )}
          </div>
        </div>
      ) : (
        <p className="text-slate-500">Not assigned to a therapist yet.</p>
      )}
    </FoldRow>
  );
}
