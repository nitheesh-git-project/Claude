import Link from "next/link";
import { focalPosition } from "@/lib/catalogImage";
import type { SuggestedTeaser } from "@/lib/suggestedTeaser";
import { formatRupees } from "@/lib/formatMoney";
import Price from "@/components/pricing/Price";

function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

/**
 * What the physiotherapist recommended, at the top of every patient screen but
 * Suggested Sessions, the whole of it a link there. A recommendation is the
 * one thing a patient can be waiting to answer that lapses. On Home (`lead`)
 * it is a full card with the price and its own button: it is the next step in
 * their treatment, and as a strip it lost to "Book your next session".
 */
export default function SuggestedTeaserBar({ teaser, lead = false }: { teaser: SuggestedTeaser; lead?: boolean }) {
  const plan = teaser.kind === "plan" ? teaser : null;
  const count = plan
    ? `${plan.sessionCount} ${plan.isHomeVisit ? "home visit" : "session"}${plan.sessionCount === 1 ? "" : "s"}`
    : null;
  return (
    <Link
      href="/patient/dashboard/suggested"
      data-testid="suggested-teaser"
      className={`mb-6 flex gap-x-4 gap-y-3 rounded-2xl transition ${
        lead
          ? "flex-col border-2 border-teal-600 bg-white p-5 shadow-sm hover:bg-teal-50/40 sm:flex-row sm:items-center sm:p-6"
          : "items-center border border-teal-200 bg-teal-50/60 p-3 pr-4 hover:border-teal-400 hover:bg-teal-50"
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-3">
        {plan?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={plan.imageUrl}
            alt=""
            className={`shrink-0 rounded-xl object-cover ${lead ? "h-16 w-16" : "h-11 w-11"}`}
            style={{ objectPosition: focalPosition({ image_focal_x: plan.focalX, image_focal_y: plan.focalY }) }}
          />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
            <i className={`fa-solid ${plan ? "fa-user-doctor" : "fa-calendar-plus"}`} aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold uppercase tracking-wide text-teal-700">
            {plan ? "Your physiotherapist recommends" : "From your physiotherapist"}
          </span>
          <span className={`block font-bold text-slate-900 [overflow-wrap:anywhere] ${lead ? "text-xl leading-snug" : "text-[15px]"}`}>
            {plan ? plan.title : `${teaser.kind === "times" ? teaser.count : 0} ${teaser.kind === "times" && teaser.count === 1 ? "time" : "times"} to say yes or no to`}
          </span>
          {/* Video sessions in the visitor's currency; a home visit is
              charged in India, in rupees. */}
          {plan && (
            <span className={`block text-slate-700 ${lead ? "mt-0.5 text-base" : "text-sm"}`}>
              {count} · {plan.isHomeVisit ? formatInr(plan.pricePaise) : <Price paise={plan.pricePaise} />}
            </span>
          )}
        </span>
      </span>
      <span
        className={
          lead
            ? "inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-base font-bold text-white"
            : "shrink-0 text-sm font-semibold text-teal-700"
        }
      >
        {lead ? (plan ? "See the plan" : "See the times") : "View"}
        <i className={`fa-solid fa-arrow-right ${lead ? "text-sm" : "ml-1 text-[10px]"}`} aria-hidden="true" />
      </span>
    </Link>
  );
}
