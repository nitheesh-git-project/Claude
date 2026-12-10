import type { StatsTrust } from "@/lib/statsCatalogTrustHealth";
import { BigCount, Card, Eyebrow, RowBars, SplitBar, countText, plural } from "./StatsParts";

// Trust: what is waiting on a person, and how fairly people were treated.
// Counts only -- who raised a complaint or asked for their data is never
// read, let alone shown.
export default function StatsTrustTab({ t, rangeNoun }: { t: StatsTrust; rangeNoun: string }) {
  const flagsWaiting = t.risksOpen.high + t.risksOpen.medium + t.risksOpen.low;
  const requestsOpen = t.requestsOpen.deletion + t.requestsOpen.export;
  const complaints = t.grievances.new + t.grievances.acknowledged + t.grievances.resolved;
  const codes = t.trustedCodes.active + t.trustedCodes.redeemed + t.trustedCodes.revoked;
  const cookieChoices = t.cookies.acceptAll + t.cookies.chose + t.cookies.rejectAll + t.cookies.dismissed;
  const whatsappChoices = t.whatsapp.optedIn + t.whatsapp.optedOut;
  const days = t.grievanceMedianDays;
  return (
    <div className="mt-6 space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card label="Risk flags waiting">
          <Eyebrow icon="fa-flag">Risk flags</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(flagsWaiting)} label="waiting for a look" testId="stats-trust-flags" />
          </div>
          {t.risksOpen.high > 0 && <p className="mt-2 text-xs font-medium text-rose-800">{`${t.risksOpen.high} of them serious`}</p>}
        </Card>
        <Card label="Complaints open">
          <Eyebrow icon="fa-comment-dots">Complaints</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(t.grievancesOpenNow)} label="not resolved yet" />
          </div>
        </Card>
        <Card label="Data requests open">
          <Eyebrow icon="fa-file-shield">Data requests</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(requestsOpen)} label="to answer" />
          </div>
          <p className="mt-2 text-xs text-slate-500">{`${t.requestsOpen.export} for a copy, ${t.requestsOpen.deletion} to delete`}</p>
          <p className="text-xs text-slate-500">{`${t.requestsCompleted} answered in the last ${rangeNoun}`}</p>
        </Card>
        <Card label="Accounts deleted">
          <Eyebrow icon="fa-user-xmark">Accounts deleted</Eyebrow>
          <div className="mt-3">
            <BigCount value={countText(t.deletions)} label={`in the last ${rangeNoun}`} />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card label="Risk flags by how serious">
          <Eyebrow icon="fa-triangle-exclamation">Risk flags waiting, by how serious</Eyebrow>
          <div className="mt-5">
            {flagsWaiting > 0 ? (
              <SplitBar
                summaryLabel="Risk flags waiting by how serious"
                format={countText}
                parts={[
                  { key: "high", label: "Serious", value: t.risksOpen.high, swatch: "bg-rose-600", lightText: true },
                  { key: "medium", label: "Worth a look", value: t.risksOpen.medium, swatch: "bg-amber-500" },
                  { key: "low", label: "Minor", value: t.risksOpen.low, swatch: "bg-slate-300" },
                ]}
              />
            ) : (
              <p className="text-sm text-slate-500">Nothing is waiting.</p>
            )}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            {`${plural(t.risksRaised, "flag", "flags")} raised in the last ${rangeNoun}, ${t.risksClosed} already dealt with`}
          </p>
        </Card>

        <Card label="Complaints" className="lg:col-span-2">
          <Eyebrow icon="fa-scale-balanced">{`Complaints · last ${rangeNoun}`}</Eyebrow>
          <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              {complaints > 0 ? (
                <SplitBar
                  summaryLabel="Complaints by where they stand"
                  format={countText}
                  parts={[
                    { key: "new", label: "Not answered yet", value: t.grievances.new, swatch: "bg-amber-500" },
                    { key: "ack", label: "Being looked at", value: t.grievances.acknowledged, swatch: "bg-indigo-600", lightText: true },
                    { key: "resolved", label: "Resolved", value: t.grievances.resolved, swatch: "bg-teal-600" },
                  ]}
                />
              ) : (
                <p className="text-sm text-slate-500">No complaints in these dates.</p>
              )}
              <p className="mt-4 text-sm text-slate-700">
                {days === null
                  ? "None resolved in these dates yet."
                  : days < 1
                    ? "Usually resolved the same day."
                    : `Usually resolved in ${plural(Math.round(days), "day", "days")}.`}
              </p>
            </div>
            {t.grievancesByCategory.length > 0 && (
              <div>
                <p className="mb-3 text-sm font-medium text-slate-800">What they were about</p>
                <RowBars label="Complaints by subject" format={countText} fill="bg-amber-500" rows={t.grievancesByCategory} />
              </div>
            )}
          </div>
        </Card>

        <Card label="Why accounts were deleted">
          <Eyebrow icon="fa-user-xmark">Why accounts were deleted</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">{`Last ${rangeNoun}.`}</p>
          <div className="mt-5">
            {t.deletionsByReason.length > 0 ? (
              <RowBars label="Accounts deleted by reason" format={countText} fill="bg-slate-500" rows={t.deletionsByReason} />
            ) : (
              <p className="text-sm text-slate-500">No accounts deleted in these dates.</p>
            )}
          </div>
        </Card>

        <Card label="Trusted-patient codes">
          <Eyebrow icon="fa-key">Trusted-patient codes</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">Every code ever made, and where it got to.</p>
          <div className="mt-5">
            {codes > 0 ? (
              <SplitBar
                summaryLabel="Trusted-patient codes by status"
                format={countText}
                parts={[
                  { key: "active", label: "Not used yet", value: t.trustedCodes.active, swatch: "bg-indigo-600", lightText: true },
                  { key: "redeemed", label: "Used", value: t.trustedCodes.redeemed, swatch: "bg-teal-600" },
                  { key: "revoked", label: "Taken back", value: t.trustedCodes.revoked, swatch: "bg-slate-300" },
                ]}
              />
            ) : (
              <p className="text-sm text-slate-500">No codes made yet.</p>
            )}
          </div>
        </Card>

        <Card label="Consent choices">
          <Eyebrow icon="fa-hand">Consent choices</Eyebrow>
          <p className="mt-1 text-sm text-slate-600">{`Cookie choices in the last ${rangeNoun}.`}</p>
          <div className="mt-5">
            {cookieChoices > 0 ? (
              <SplitBar
                summaryLabel="Cookie choices"
                format={countText}
                parts={[
                  { key: "all", label: "Accepted all", value: t.cookies.acceptAll, swatch: "bg-teal-600" },
                  { key: "chose", label: "Chose their own", value: t.cookies.chose, swatch: "bg-indigo-600", lightText: true },
                  { key: "reject", label: "Turned off", value: t.cookies.rejectAll, swatch: "bg-amber-500" },
                  { key: "dismiss", label: "Closed it", value: t.cookies.dismissed, swatch: "bg-slate-300" },
                ]}
              />
            ) : (
              <p className="text-sm text-slate-500">No cookie choices in these dates.</p>
            )}
          </div>
          <p className="mt-4 text-sm text-slate-700">
            {whatsappChoices > 0
              ? `WhatsApp updates: ${plural(t.whatsapp.optedIn, "patient", "patients")} on, ${t.whatsapp.optedOut} turned off`
              : "No patient has chosen about WhatsApp updates yet."}
          </p>
        </Card>
      </div>
    </div>
  );
}
