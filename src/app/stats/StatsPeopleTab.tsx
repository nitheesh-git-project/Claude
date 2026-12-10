import type { StatsSnapshot } from "@/lib/statsOverview";
import type { StatsPeople } from "@/lib/statsPeopleSessions";
import StatsBars from "./StatsBars";
import { BigCount, Card, Change, Eyebrow, Meter, RowBars, SplitBar, Stars, countText, plural } from "./StatsParts";

// People: who the clinic has, who is new, who comes back, and what patients
// thought. Counts only -- nobody is named here.
export default function StatsPeopleTab({ s, p }: { s: StatsSnapshot; p: StatsPeople }) {
  const ratingCount = p.stars.reduce((sum, n) => sum + n, 0);
  return (
    <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      <Card label="Patients">
        <Eyebrow icon="fa-user">Patients</Eyebrow>
        <div className="mt-2">
          <BigCount value={countText(p.patients)} label="signed up so far" testId="stats-people-patients" />
        </div>
      </Card>
      <Card label="Therapists">
        <Eyebrow icon="fa-user-doctor">Therapists</Eyebrow>
        <div className="mt-2">
          <BigCount value={countText(p.therapists)} label="approved and active" />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {`${plural(p.therapistsWhoSawPatients, "therapist", "therapists")} saw patients in the last ${s.rangeNoun}`}
        </p>
      </Card>
      <Card label="Partner hospitals">
        <Eyebrow icon="fa-hospital">Partner hospitals</Eyebrow>
        <div className="mt-2">
          <BigCount value={countText(p.hospitals)} label="active" />
        </div>
      </Card>
      <Card label="Waiting for approval">
        <Eyebrow icon="fa-hourglass-half">Waiting for approval</Eyebrow>
        <div className="mt-2">
          <BigCount value={countText(p.waitingApproval)} label="therapists and patients to review" />
        </div>
      </Card>

      <Card label="New patients" className="md:col-span-2">
        <Eyebrow icon="fa-user-plus">{`New patients · last ${s.rangeNoun}`}</Eyebrow>
        <p className="mt-3 text-5xl font-semibold tracking-tight text-slate-900">{countText(p.newPatients)}</p>
        <div className="mt-2">
          <Change change={s.patients.change} noun={s.rangeNoun} />
        </div>
        <div className="mt-5">
          <StatsBars
            title="New patients, by period"
            values={s.patients.newByBucket}
            buckets={s.buckets}
            format={countText}
            tableId="people-new-table"
          />
        </div>
      </Card>

      <Card label="Where new patients came from" className="md:col-span-2">
        <Eyebrow icon="fa-signs-post">Where new patients came from</Eyebrow>
        <p className="mt-1 text-sm text-slate-600">{`Patients who signed up in the last ${s.rangeNoun}.`}</p>
        <div className="mt-5">
          {p.newPatients > 0 ? (
            <SplitBar
              summaryLabel="New patients by where they came from"
              format={countText}
              parts={[
                { key: "own", label: "Found us on their own", value: p.newPatients - p.newFromHospitals, swatch: "bg-teal-600" },
                { key: "hospital", label: "Sent by a partner hospital", value: p.newFromHospitals, swatch: "bg-amber-500" },
              ]}
            />
          ) : (
            <p className="text-sm text-slate-500">No new patients in these dates yet.</p>
          )}
        </div>
        <div className="mt-6 border-t border-slate-100 pt-5">
          <Meter
            label="Patients who came back"
            value={p.returningPercent}
            fill="bg-teal-600"
            track="bg-teal-100"
            note="of everyone who has had a session, had more than one"
          />
        </div>
      </Card>

      <Card label="What patients thought" className="md:col-span-2 lg:col-span-4">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <div>
            <Eyebrow icon="fa-star">{`What patients thought · last ${s.rangeNoun}`}</Eyebrow>
            {s.rating.average === null ? (
              <p className="mt-3 text-sm text-slate-500">No ratings in these dates yet.</p>
            ) : (
              <>
                <p className="mt-3 text-5xl font-semibold text-slate-900">
                  {s.rating.average.toFixed(1)}
                  <span className="text-xl font-medium text-slate-500"> / 5</span>
                </p>
                <Stars average={s.rating.average} />
                <p className="mt-1 text-xs text-slate-500">{`from ${plural(ratingCount, "rating", "ratings")}`}</p>
              </>
            )}
          </div>
          <RowBars
            label="Ratings by stars"
            fill="bg-amber-500"
            format={countText}
            rows={[5, 4, 3, 2, 1].map((star) => ({ label: `${star} star${star === 1 ? "" : "s"}`, value: p.stars[star - 1] }))}
          />
        </div>
      </Card>
    </div>
  );
}
