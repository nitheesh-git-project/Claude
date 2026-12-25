import type { ReactNode } from "react";
import FoldRow from "@/components/admin/FoldRow";
import LeadStatusButtons from "@/components/admin/LeadStatusButtons";
import OnboardHospitalForm from "@/components/admin/OnboardHospitalForm";
import { StatusPill } from "@/components/dashboard/SurfaceCard";
import { formatClinicDate, formatClinicDateTimeWithZone } from "@/lib/formatDateTime";

export const ENQUIRY_STATUS_LABELS: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  onboarded: "Now a partner",
  declined: "Declined",
};

const TONE: Record<string, "warn" | "info" | "good" | "bad"> = {
  new: "warn",
  contacted: "info",
  onboarded: "good",
  declined: "bad",
};

/** One organisation that asked about partnering, on People -> Hospitals. */
export default function HospitalEnquiryRow({
  lead,
  declinedWhy,
  priorDecline,
  canManage,
}: {
  lead: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    source: string | null;
    org_details: string | null;
    status: string;
    created_at: string;
  };
  /** From the record People -> Declined lists; null when none was kept. */
  declinedWhy: string | null;
  /** The chip that says this organisation was turned down before. */
  priorDecline: ReactNode;
  canManage: boolean;
}) {
  return (
    <FoldRow
      testId="enquiry-row"
      summary={
        <>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">{lead.name}</span>
            <span className="block text-sm text-slate-500">Asked on {formatClinicDate(lead.created_at)}</span>
          </span>
          <StatusPill tone={TONE[lead.status] ?? "neutral"}>{ENQUIRY_STATUS_LABELS[lead.status] ?? lead.status}</StatusPill>
        </>
      }
    >
      {/* `org_details` comes from a textarea, so its line breaks are kept:
          joined onto one line, an enquiry read as a run-on sentence. */}
      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5">
        <dt className="text-slate-500">Phone</dt>
        <dd className="text-slate-800">
          {lead.phone ? (
            <a href={`tel:${lead.phone}`} className="font-semibold text-teal-700 hover:underline">
              {lead.phone}
            </a>
          ) : (
            "-"
          )}
        </dd>
        <dt className="text-slate-500">Email</dt>
        <dd className="break-all text-slate-800">{lead.email || "-"}</dd>
        <dt className="text-slate-500">Source</dt>
        <dd className="text-slate-800">{lead.source}</dd>
        <dt className="text-slate-500">Received</dt>
        <dd className="text-slate-800">{formatClinicDateTimeWithZone(lead.created_at)}</dd>
        {lead.org_details && (
          <>
            <dt className="text-slate-500">Details</dt>
            <dd className="whitespace-pre-line text-slate-800">{lead.org_details}</dd>
          </>
        )}
        {declinedWhy && (
          <>
            <dt className="text-slate-500">Declined</dt>
            <dd className="text-slate-800">{declinedWhy}</dd>
          </>
        )}
      </dl>
      {priorDecline}
      {lead.status !== "onboarded" && canManage && (
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <OnboardHospitalForm
            lead={{ id: lead.id, name: lead.name, email: lead.email, org_details: lead.org_details }}
          />
          <LeadStatusButtons leadId={lead.id} status={lead.status} name={lead.name} />
        </div>
      )}
    </FoldRow>
  );
}
