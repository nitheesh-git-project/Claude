import Link from "next/link";
import ReferralsList from "@/components/hospital/ReferralsList";
import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";
import SurfaceCard, { EmptyState, StatusPill } from "@/components/dashboard/SurfaceCard";
import ProgressLink from "@/components/system/ProgressLink";
import WithdrawReferralButton from "@/components/hospital/WithdrawReferralButton";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatClinicDateShort } from "@/lib/formatDateTime";
import { hospitalReferralLinkNote, referralLinkAge, referralReminderDays } from "@/lib/referralReminder";

// One clock read per request, outside the component body (the same reason
// the admin dashboard keeps its Date.now() in a module-level helper).
function requestNowMs() {
  return Date.now();
}
import {
  REFERRAL_STATUSES,
  partnerReferralStatusLabel,
  referralStatusTone,
  isReferralWithdrawable,
  isReferralAccepted,
  isReferralWithClinic,
} from "@/lib/referralStatus";

// A link from the Overview ("Accepted") opens the list already narrowed.
const SHOW_VIEWS: Record<string, { label: string; match: (status: string) => boolean }> = {
  accepted: { label: "Accepted", match: isReferralAccepted },
  with_clinic: { label: "Waiting on the clinic", match: isReferralWithClinic },
};

export const metadata: Metadata = {
  title: "Your Referrals",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[] }>;
}) {
  const d = await loadHospitalDashboard("referrals");
  const nowMs = requestNowMs();
  // No settings column yet: the default threshold (referralReminder.ts).
  const reminderDays = referralReminderDays();
  const { show } = await searchParams;
  const view = typeof show === "string" ? SHOW_VIEWS[show] : undefined;
  const referrals = (d.referrals ?? []).filter((r) => (view ? view.match(r.status) : true));

  return (
    <HospitalDashboardShell data={d} title="Your Referrals" subtitle="Everyone you've sent, and where each one stands.">
        <SurfaceCard
          id="referrals"
          title="Referral status"
          info="card:referral-status"
          icon="fa-list-check"
        >
          {!d.referrals || d.referrals.length === 0 ? (
            <EmptyState
              icon="fa-hospital-user"
              title="No referrals yet"
              body="Send your first patient across and you can follow them here."
              action={
                <ProgressLink
                  href="/hospital/dashboard/refer"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-700 px-5 text-sm font-bold text-white transition hover:bg-teal-800"
                >
                  Refer a patient
                </ProgressLink>
              }
            />
          ) : (
            <>
            {view && (
              <p className="mb-4 text-sm text-slate-600">
                Showing: <strong>{view.label}</strong> ({referrals.length}).{" "}
                <Link href="/hospital/dashboard/referrals" className="inline-flex min-h-11 items-center font-semibold text-teal-700 underline">
                  Show all referrals
                </Link>
              </p>
            )}
            <ReferralsList
              showChips={!view}
              // The badge's own word, and only for a status somebody is in.
              filters={REFERRAL_STATUSES.filter((s) => referrals.some((r) => r.status === s)).map((s) => ({
                key: s,
                label: partnerReferralStatusLabel(s),
              }))}
              items={referrals.map((r) => ({
                id: r.id,
                name: r.patient_name,
                group: r.status,
                node: (
                <div data-testid="partner-referral" className="space-y-1.5 rounded-xl border border-slate-200 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <p className="text-base font-bold text-slate-900 [overflow-wrap:anywhere]">{r.patient_name}</p>
                    <StatusPill tone={referralStatusTone(r.status)}>{partnerReferralStatusLabel(r.status)}</StatusPill>
                  </div>
                  <p className="text-slate-700">{r.medical_issue}</p>
                  <p className="text-slate-500">
                    {r.visit_mode === "home_visit" ? "Home visit" : "Video call"} · sent {formatClinicDateShort(r.created_at)}
                    {d.closedAtMap.get(r.id) &&
                      ` · updated ${formatClinicDateShort(d.closedAtMap.get(r.id))}`}
                  </p>
                  {r.assigned_slot_time && (
                    <p className="text-slate-700">
                      Session: {formatSlotTime(r.assigned_slot_time, "Asia/Kolkata")}
                    </p>
                  )}
                  {/* How long the link has been out (referralReminder.ts). Said
                      only when the send dates could be read: a failed read is
                      silence, never an "unknown" the partner would worry at. */}
                  {(() => {
                    if (r.status !== "invite_sent" || !d.inviteSentAtMap) return null;
                    const note = hospitalReferralLinkNote(
                      referralLinkAge(r.status, d.inviteSentAtMap.get(r.id) ?? null, nowMs),
                      reminderDays
                    );
                    return note ? (
                      <p data-testid="referral-link-age" className="text-slate-600">
                        {note}
                      </p>
                    ) : null;
                  })()}
                  {r.status === "pending_review" && d.capacityNoteMap.get(r.id) && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                      {d.capacityNoteMap.get(r.id)}
                    </p>
                  )}
                  {/*
                    A declined referral used to be one word and nothing else,
                    so the partner who sent the patient could not tell a
                    wrong-specialty referral from a capacity problem that
                    would pass -- and kept sending the same ones. The reason
                    is now required of the admin who declines, and this is
                    where it is read. Rendered only when there is one:
                    referrals declined before the reason existed carry none,
                    and a heading over an empty box is a label on an absence.
                  */}
                  {r.status === "declined" && d.declineReasonMap.get(r.id) && (
                    <div className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
                      <span className="block font-semibold">Why this was declined</span>
                      <span className="block">{d.declineReasonMap.get(r.id)}</span>
                    </div>
                  )}
                  {isReferralWithdrawable(r.status) && (
                    <div className="pt-1">
                      <WithdrawReferralButton referralId={r.id} />
                    </div>
                  )}
                </div>
                ),
              }))}
            />
            </>
          )}
        </SurfaceCard>
    </HospitalDashboardShell>
  );
}
