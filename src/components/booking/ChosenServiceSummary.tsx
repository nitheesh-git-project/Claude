import CatalogImage from "@/components/catalog/CatalogImage";
import { rupees } from "@/components/catalog/CatalogVisuals";
import Price from "@/components/pricing/Price";
import type { ServiceOption } from "@/lib/serviceOptions";

/**
 * What the patient has chosen, stated: photograph, what it is, what it costs
 * and how long it takes.
 *
 * One component because it renders in two places that must agree -- inside
 * the picker on Step 1, as the answered state of the control, and again on
 * the step where the booking is actually filled in, as a read-only statement
 * with a way back. Written twice it went wrong immediately: the second copy
 * sized its own thumbnail with `h-10 w-auto`, `CatalogImage`'s own `w-full`
 * won, and the picture stretched the full width of the row and pushed the
 * text out of the card.
 *
 * So the thumbnail is sized by its **wrapper**, and `CatalogImage` keeps the
 * `w-full` it applies to every cover in the app. A caller that needs a
 * different size changes the wrapper, never the image's own width.
 *
 * `actions` is a slot rather than props, because the two callers offer
 * different things: the picker offers Change and View details, and a later
 * step offers only a way back to Step 1.
 */
export default function ChosenServiceSummary({
  option,
  actions,
  compact = false,
  rupeesOnly = false,
}: {
  option: ServiceOption;
  /** A home visit: priced in rupees wherever the visitor is. */
  rupeesOnly?: boolean;
  actions?: React.ReactNode;
  /** The later steps are a statement rather than a control, so they sit in
   *  the quieter teal panel the rest of those forms use and take a smaller
   *  thumbnail. Step 1 keeps the emphasised card: there, this *is* the
   *  answer to the screen's first question. */
  compact?: boolean;
}) {
  return (
    <div
      data-testid="chosen-service-summary"
      className={
        compact
          ? // flex-wrap / sm:flex-nowrap exactly like the emphasised card: the
            // actions slot below is `w-full`, and without wrapping it shrank
            // the title column to a sliver on a 390px phone, printing a
            // condition name one letter per line.
            "flex flex-wrap items-stretch gap-3 rounded-xl border border-teal-100 bg-teal-50 p-2.5 sm:flex-nowrap"
          : "flex flex-wrap items-stretch gap-3 rounded-2xl border-2 border-teal-500 bg-white p-2.5 ring-[3px] ring-teal-50 sm:flex-nowrap"
      }
    >
      <span
        className={`block shrink-0 self-start overflow-hidden rounded-xl ${compact ? "w-16" : "w-20 sm:w-24"}`}
      >
        <CatalogImage
          src={option.cardPicture.imageUrl}
          focalX={option.cardPicture.focalX}
          focalY={option.cardPicture.focalY}
          icon={option.icon}
          className="aspect-square h-auto"
        />
      </span>

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
        {/* Narrower letter-spacing on a phone, and allowed to wrap: the wide
            caps ("HOME VISIT, HANDS-ON") ran to the card's edge at 360px. */}
        <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-teal-700 [overflow-wrap:anywhere] sm:text-[13px] sm:tracking-[0.14em]">
          {option.eyebrow}
        </span>
        <h3
          className={`font-display font-bold leading-snug text-slate-900 break-words hyphens-auto [overflow-wrap:anywhere] ${
            compact ? "text-sm" : "text-base"
          }`}
        >
          {option.title}
        </h3>
        <p className="text-sm text-slate-600">
          {rupeesOnly ? rupees(option.pricePaise) : <Price paise={option.pricePaise} />} &middot;{" "}
          {option.durationMinutes} min
        </p>
      </div>

      {/* On a phone the controls get their own row under the title: beside
          it they left a long condition name ~90px and it ran under them.
          From sm up there is room, and they stack in a column on the right. */}
      {actions && (
        <div className="flex w-full items-center justify-end gap-2 border-t border-slate-100 pt-2 sm:w-auto sm:shrink-0 sm:flex-col sm:items-stretch sm:justify-center sm:gap-1.5 sm:border-0 sm:pt-0">
          {actions}
        </div>
      )}
    </div>
  );
}
