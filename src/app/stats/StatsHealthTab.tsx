import { HEALTH_STATUS_LABEL, type StatsHealth, type StatsHealthStatus } from "@/lib/statsCatalogTrustHealth";
import { BigCount, Card, Eyebrow, Meter, SplitBar, countText } from "./StatsParts";

// Health: is it all running? One line per part of the clinic that can
// quietly stop -- messages, payments, video links, the checkout, the safety
// scan -- each with a word for where it stands. The colour only repeats the
// word.

const PILL: Record<StatsHealthStatus, { className: string; icon: string }> = {
  good: { className: "bg-emerald-50 text-emerald-800 ring-emerald-200", icon: "fa-circle-check" },
  look: { className: "bg-amber-50 text-amber-900 ring-amber-200", icon: "fa-triangle-exclamation" },
  broken: { className: "bg-rose-50 text-rose-800 ring-rose-200", icon: "fa-circle-xmark" },
  unknown: { className: "bg-slate-100 text-slate-700 ring-slate-200", icon: "fa-circle-question" },
};

function StatusPill({ status }: { status: StatsHealthStatus }) {
  const pill = PILL[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${pill.className}`}>
      <i aria-hidden="true" className={`fa-solid ${pill.icon}`}></i>
      {HEALTH_STATUS_LABEL[status]}
    </span>
  );
}

function sendParts(c: { sent: number; skipped: number; failed: number }) {
  return [
    { key: "sent", label: "Sent", value: c.sent, swatch: "bg-teal-600" },
    { key: "failed", label: "Failed", value: c.failed, swatch: "bg-amber-500" },
    { key: "skipped", label: "Not sent on purpose", value: c.skipped, swatch: "bg-slate-300" },
  ];
}

export default function StatsHealthTab({ h, rangeNoun }: { h: StatsHealth; rangeNoun: string }) {
  const total = h.checks.length;
  const allGood = h.good === total;
  const emailTotal = h.emails.sent + h.emails.failed + h.emails.skipped;
  const whatsappTotal = h.whatsapp.sent + h.whatsapp.failed + h.whatsapp.skipped;
  const readyShare = h.video.upcoming > 0 ? (h.video.ready / h.video.upcoming) * 100 : null;
  return (
    <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card label="Is it all running" className="lg:col-span-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow icon="fa-heart-pulse">Is it all running?</Eyebrow>
            <p className="mt-3 text-5xl font-semibold tracking-tight text-slate-900" data-testid="stats-health-summary">
              {`${h.good} of ${total}`}
            </p>
            <p className="mt-1 text-sm text-slate-600">{allGood
                ? "parts all good. Everything is running."
                : `parts all good. ${total - h.good === 1 ? "One isn't" : `${total - h.good} aren't`}, see below.`}</p>
          </div>
        </div>
        <ul className="mt-6 divide-y divide-slate-100 border-t border-slate-100" data-testid="stats-health-checks">
          {h.checks.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3">
              <span className="flex min-w-[9.5rem] items-center gap-2 text-sm font-medium text-slate-900">
                <i aria-hidden="true" className={`fa-solid ${c.icon} w-4 text-center text-slate-500`}></i>
                {c.label}
              </span>
              <StatusPill status={c.status} />
              <span className="min-w-0 flex-1 basis-56 text-sm text-slate-600">{c.headline}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card label="Emails">
        <Eyebrow icon="fa-envelope">{`Emails · last ${rangeNoun}`}</Eyebrow>
        <div className="mt-5">
          {emailTotal > 0 ? (
            <SplitBar summaryLabel="Emails by outcome" format={countText} parts={sendParts(h.emails)} />
          ) : (
            <p className="text-sm text-slate-500">No emails in these dates.</p>
          )}
        </div>
      </Card>

      <Card label="WhatsApp">
        <Eyebrow icon="fa-comment">{`WhatsApp · last ${rangeNoun}`}</Eyebrow>
        <div className="mt-5">
          {whatsappTotal > 0 ? (
            <SplitBar summaryLabel="WhatsApp messages by outcome" format={countText} parts={sendParts(h.whatsapp)} />
          ) : (
            <p className="text-sm text-slate-500">No WhatsApp messages in these dates.</p>
          )}
        </div>
      </Card>

      <Card label="Video links ready">
        <Eyebrow icon="fa-video">Video links ready</Eyebrow>
        <div className="mt-5">
          {h.video.upcoming > 0 ? (
            <Meter
              label="Upcoming sessions with a link"
              value={readyShare}
              fill="bg-teal-600"
              track="bg-amber-100"
              note={`${h.video.ready} of ${h.video.upcoming} upcoming video sessions`}
            />
          ) : (
            <p className="text-sm text-slate-500">No video sessions coming up.</p>
          )}
        </div>
      </Card>

      <Card label="Payments that didn't go through" className="lg:col-span-3">
        <Eyebrow icon="fa-credit-card">{`Payments that didn't go through · last ${rangeNoun}`}</Eyebrow>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <BigCount value={countText(h.payments.bankDeclined)} label="refused by the bank or card" />
          <BigCount value={countText(h.payments.closedByPatient)} label="closed by the patient before paying" />
          <BigCount value={countText(h.payments.ourError)} label="stopped by an error on our side" testId="stats-health-our-errors" />
        </div>
        <p className="mt-4 text-xs text-slate-500">Only the last one is ours to fix; the first two happen at every clinic.</p>
      </Card>
    </div>
  );
}
