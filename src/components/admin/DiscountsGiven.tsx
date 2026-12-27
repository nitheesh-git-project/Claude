import { DISCOUNT_SOURCES, DISCOUNT_SOURCE_LABELS, type DiscountSource } from "@/lib/discounts";
import { formatInr } from "@/lib/formatMoney";

/** One line each on what this rule is for, in the admin's own words. */
const NOTES: Record<DiscountSource, string> = {
  first_session: "What it cost to bring new patients through the door.",
  goodwill: "Taken off case by case, each with a reason on the session.",
  promo_code: "Used at checkout from a code you set up.",
  invite_reward: "Thanking a patient whose friend came and paid.",
  invite_welcome: "Welcoming the friend they sent.",
};

/**
 * What the offers have given away, all time. Reported and never deducted: a
 * discount is money that was not collected, so it is already missing from
 * "came in", and taking it off again would count it twice.
 */
export default function DiscountsGiven({ bySource }: { bySource: Record<DiscountSource, number> }) {
  const used = DISCOUNT_SOURCES.filter((source) => bySource[source] > 0);
  if (used.length === 0) return <p className="text-sm text-slate-600">Nobody has had money off yet.</p>;
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm">
        {used.map((source) => (
          <li key={source} className="flex items-baseline justify-between gap-4 py-2.5">
            <span>
              <span className="block font-semibold text-slate-900">{DISCOUNT_SOURCE_LABELS[source]}</span>
              <span className="text-slate-500">{NOTES[source]}</span>
            </span>
            <span className="font-semibold tabular-nums text-slate-900">{formatInr(bySource[source])}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-slate-500">
        It is already missing from what came in, so it is not a cost on top. To take money off one patient&apos;s session, open
        that session.
      </p>
    </>
  );
}
