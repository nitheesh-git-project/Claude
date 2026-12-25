import type { ReactNode } from "react";
import ActivityLogButton from "@/components/admin/ActivityLogButton";
import AdminScreenLink from "@/components/admin/AdminScreenLink";
import EditRevenueShareForm from "@/components/admin/EditRevenueShareForm";
import { adminScreenHref } from "@/lib/adminNav";
import { formatClinicDateTimeWithZone } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";

/**
 * One partner hospital on People -> Hospitals. Closed, it answers the three
 * things an owner looks a hospital up for: who, how many sessions, what is
 * owed. Everything else is one tap away.
 *
 * `money` is null for a desk that may not see money, so nothing about it is
 * sent; the referral counts are operational and stay. A link that names this
 * hospital (`?view=partner:<id>`) opens the card: PagedList finds the
 * `data-opens-on-focus` below.
 */
export default function HospitalPartnerCard({
  id,
  name,
  suspended,
  contact,
  email,
  onboardedAt,
  hospitalCode,
  referralCode,
  sessionsDone,
  referrals,
  money,
  manage,
}: {
  id: string;
  name: string;
  suspended: boolean;
  contact: string | null;
  email: string | null;
  onboardedAt: string;
  hospitalCode: string | null;
  referralCode: string | null;
  sessionsDone: number;
  referrals: { total: number; converted: number };
  money: {
    sharePercent: number;
    partnerSharePaise: number;
    clinicSharePaise: number;
    /** Null when it could not be worked out. */
    toPayPaise: number | null;
  } | null;
  /** The account's own actions, for a desk that may take them. */
  manage: ReactNode | null;
}) {
  const toPay = money?.toPayPaise ?? 0;
  return (
    <details
      data-testid="partner-card"
      data-opens-on-focus
      className="group/partner rounded-xl border border-slate-200 bg-white"
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 transition hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{name}</span>
            {suspended && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">Suspended</span>
            )}
          </span>
          <span className="block text-sm text-slate-500">
            {sessionsDone} session{sessionsDone === 1 ? "" : "s"} done
          </span>
        </span>
        {money && (
          <span className={`shrink-0 text-sm font-semibold ${toPay > 0 ? "text-amber-800" : "text-slate-500"}`}>
            {money.toPayPaise === null ? "Couldn't be worked out" : toPay > 0 ? `${formatInr(toPay)} to pay` : "Nothing to pay"}
          </span>
        )}
        <i aria-hidden className="fa-solid fa-chevron-down shrink-0 text-xs text-slate-400 transition group-open/partner:rotate-180" />
      </summary>

      <div className="space-y-5 border-t border-slate-100 px-4 py-4 text-sm">
        {money && (
          <section className="space-y-3">
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <p className="text-slate-500">Partner&apos;s share</p>
                <p className="font-bold tabular-nums text-teal-700">{formatInr(money.partnerSharePaise)}</p>
              </div>
              <div>
                <p className="text-slate-500">Clinic&apos;s share</p>
                <p className="font-bold tabular-nums text-slate-900">{formatInr(money.clinicSharePaise)}</p>
              </div>
              <div>
                <p className="text-slate-500">Revenue share</p>
                <EditRevenueShareForm hospitalId={id} currentPercent={money.sharePercent} />
              </div>
            </div>
            {suspended && <p className="text-red-700">Their share has stopped while they are suspended.</p>}
            {toPay > 0 && (
              <AdminScreenLink
                href={adminScreenHref("money", "payouts", "owed")}
                className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-700 underline-offset-2 hover:underline"
              >
                Pay them {formatInr(toPay)}
                <i aria-hidden className="fa-solid fa-arrow-right text-[10px]" />
              </AdminScreenLink>
            )}
          </section>
        )}

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-slate-500">Patients sent</dt>
          <dd className="text-slate-800">
            {referrals.total === 0 ? "None yet" : `${referrals.total}, of whom ${referrals.converted} signed up`}
          </dd>
          <dt className="text-slate-500">Contact</dt>
          <dd className="text-slate-800">{contact ?? "-"}</dd>
          <dt className="text-slate-500">Email</dt>
          <dd className="break-all text-slate-800">{email ?? "-"}</dd>
          <dt className="text-slate-500">Onboarded</dt>
          <dd className="text-slate-800">{formatClinicDateTimeWithZone(onboardedAt)}</dd>
          <dt className="text-slate-500">Referral code</dt>
          <dd className="font-mono font-semibold text-slate-800">{referralCode ?? "-"}</dd>
          {hospitalCode && (
            <>
              <dt className="text-slate-500">Hospital ID</dt>
              <dd className="font-mono text-slate-800">{hospitalCode}</dd>
            </>
          )}
        </dl>

        <div className="flex flex-wrap items-start gap-3 border-t border-slate-100 pt-4">
          <ActivityLogButton personId={id} name={name} />
          {manage}
        </div>
      </div>
    </details>
  );
}
