import { formatInr } from "@/lib/formatMoney";
import type { StatsCatalog } from "@/lib/statsCatalogTrustHealth";
import { BigCount, Card, Eyebrow, Meter, RowBars, SplitBar, countText, plural } from "./StatsParts";

// Catalog: what the clinic offers, and what of it people use. Bookings are
// counted by slot date, the same dates the other tabs use.
export default function StatsCatalogTab({ c, rangeNoun }: { c: StatsCatalog; rangeNoun: string }) {
  const usedShare = c.conditionsOnOffer > 0 ? (c.conditionsBooked / c.conditionsOnOffer) * 100 : null;
  const waitlistTotal = c.waitlist.new + c.waitlist.contacted + c.waitlist.served + c.waitlist.declined;
  return (
    <div className="mt-6 space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card label="Conditions on offer">
          <Eyebrow icon="fa-notes-medical">Conditions</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(c.conditionsOnOffer)} label="on offer" testId="stats-catalog-conditions" />
          </div>
        </Card>
        <Card label="Home-visit areas">
          <Eyebrow icon="fa-house-medical">Home-visit areas</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(c.areasActive)} label={c.areasActive > 0 ? `open, in ${plural(c.citiesActive, "city", "cities")}` : "open yet"} />
          </div>
        </Card>
        <Card label="Other countries">
          <Eyebrow icon="fa-earth-asia">Other countries</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(c.otherCountries)} label="with their own price, besides India" />
          </div>
        </Card>
        <Card label="Promo codes running">
          <Eyebrow icon="fa-ticket">Promo codes</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(c.promosRunning)} label="running today" />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card label="Conditions people booked">
          <Eyebrow icon="fa-list-check">Conditions people booked</Eyebrow>
          <div className="mt-5">
            <Meter
              label="Booked at least once"
              value={usedShare}
              fill="bg-teal-600"
              track="bg-teal-100"
              note={`${c.conditionsBooked} of ${c.conditionsOnOffer} conditions on offer had a booking in the last ${rangeNoun}`}
            />
          </div>
        </Card>

        <Card label="Home visits by area" className="lg:col-span-2">
          <Eyebrow icon="fa-map-location-dot">Home visits by area</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">{`Home visits done in the last ${rangeNoun}.`}</p>
          <div className="mt-5">
            {c.homeVisitsByArea.length > 0 ? (
              <RowBars label="Home visits done by area" format={countText} fill="bg-indigo-600" rows={c.homeVisitsByArea} />
            ) : (
              <p className="text-sm text-slate-500">No home visits done in these dates yet.</p>
            )}
          </div>
          {c.homeVisitsDone > 0 && (
            <p className="mt-4 text-xs text-slate-500">{`${plural(c.homeVisitsDone, "home visit", "home visits")} done in all`}</p>
          )}
        </Card>

        <Card label="Home-visit waitlist">
          <Eyebrow icon="fa-hourglass-half">Home-visit waitlist</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">{`People outside our areas who asked, last ${rangeNoun}.`}</p>
          <div className="mt-5">
            {waitlistTotal > 0 ? (
              <SplitBar
                summaryLabel="Waitlist sign-ups by where they got to"
                format={countText}
                parts={[
                  { key: "new", label: "Not called yet", value: c.waitlist.new, swatch: "bg-amber-500" },
                  { key: "contacted", label: "Called", value: c.waitlist.contacted, swatch: "bg-indigo-600", lightText: true },
                  { key: "served", label: "Now served", value: c.waitlist.served, swatch: "bg-teal-600" },
                  { key: "declined", label: "Couldn't help", value: c.waitlist.declined, swatch: "bg-slate-300" },
                ]}
              />
            ) : (
              <p className="text-sm text-slate-500">Nobody joined the waitlist in these dates.</p>
            )}
          </div>
          <p className="mt-4 text-xs text-slate-500">{`${plural(c.waitlistWaitingNow, "person", "people")} waiting for a call, from any date`}</p>
        </Card>

        <Card label="Promo codes used" className="lg:col-span-2">
          <Eyebrow icon="fa-tags">Promo codes used</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">{`Bookings in the last ${rangeNoun} that used a code.`}</p>
          <div className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
            <BigCount value={countText(c.promo.uses)} label={c.promo.uses === 1 ? "booking used a code" : "bookings used a code"} />
            <BigCount value={formatInr(c.promo.discountPaise)} label="taken off by codes" />
          </div>
          {c.promo.byCode.length > 0 && (
            <div className="mt-5">
              <RowBars label="Bookings by promo code" format={countText} rows={c.promo.byCode} />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
