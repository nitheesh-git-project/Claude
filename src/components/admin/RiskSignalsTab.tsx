"use client";

import { useSearchParams } from "next/navigation";
import Fold from "@/components/admin/Fold";
import { Fragment, useRef, useState, useTransition, type ReactNode } from "react";
import { formatClinicDate, formatClinicDateTime } from "@/lib/formatDateTime";
import { useRouter } from "@/lib/useRouter";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import { summariseRiskSweep, type SweepReportLike } from "@/lib/riskSweepSummary";
import PagedList from "@/components/dashboard/PagedList";
import ProgressLink from "@/components/system/ProgressLink";
import { useToast } from "@/lib/toast";
import {
  CASE_CLOSE_CHOICES,
  caseProblemCount,
  closeChoice,
  evidenceLines,
  explainSignal,
  groupIntoCases,
  type CaseCloseChoice,
  type CaseSessionFacts,
  type FixLink,
  type RiskCase,
} from "@/lib/riskCases";
import {
  MIN_REVIEW_NOTE_LENGTH,
  RISK_SEVERITY_LABELS,
  RISK_STATUS_LABELS,
  type RiskSignal,
  type RiskStatus,
} from "@/lib/riskSignals";

const SEVERITY_STYLE: Record<string, string> = {
  high: "bg-red-50 text-red-700",
  medium: "bg-amber-50 text-amber-700",
  low: "bg-slate-100 text-slate-600",
};

const STATUS_STYLE: Record<RiskStatus, string> = {
  open: "bg-amber-50 text-amber-700",
  reviewing: "bg-sky-50 text-sky-700",
  dismissed: "bg-slate-100 text-slate-600",
  actioned: "bg-teal-50 text-teal-700",
  resolved: "bg-emerald-50 text-emerald-700",
};

export type RiskSignalRow = RiskSignal & {
  ruleLabel: string;
  subjectName: string;
};

export type CommunicationFlagRow = {
  id: string;
  surface: string;
  authorName: string;
  patientName: string | null;
  tier: string;
  blocked: boolean;
  summary: string;
  content: string | null;
  createdAt: string;
};

export type ContactRevealRow = {
  id: string;
  therapistName: string;
  patientName: string;
  field: string;
  reason: string | null;
  createdAt: string;
};

export type RiskReviewRow = {
  id: string;
  signalId: string;
  reviewerName: string;
  outcome: string;
  note: string;
  createdAt: string;
};

/**
 * The detector queue, and nothing else.
 *
 * There is deliberately no "suspend", no "hold payout" and no "hide from
 * the team page" on this screen. A flag is never an accusation and never
 * carries an automatic penalty: acting on one means going to the screen
 * that owns that action and doing it on purpose, with its own audit row.
 * Putting those buttons here would make a heuristic over clinical data into
 * a thing that punishes people, and a heuristic over clinical data is never
 * right often enough for that.
 *
 * What the screen does offer is the evidence, in words -- who, when, what
 * is missing -- because an admin who can only see a verdict cannot disagree
 * with it; and *links* to the screens that own each fix, so knowing what to
 * do and getting there is one click, while doing it stays on that screen.
 * A session's signals are one case, and a case whose cause is fixed closes
 * itself at the next sweep (riskDetectors.resolveFixedSignals).
 */
export type RiskRuleRow = {
  ruleKey: string;
  label: string;
  description: string;
  enabled: boolean;
  config: Record<string, unknown>;
};

export default function RiskSignalsTab({
  signals,
  reviews,
  rules,
  sessionFacts = {},
  evidenceNames = {},
  flags,
  reveals,
  detectorsEnabled,
  canReview,
  canSeeTrails = true,
  scopeNote,
  sweep = { report: null, readFailed: false },
  readIssues = NO_READ_ISSUES,
}: {
  signals: RiskSignalRow[];
  reviews: RiskReviewRow[];
  rules: RiskRuleRow[];
  /** Per session subject id: what its case is explained from. */
  sessionFacts?: Record<string, CaseSessionFacts>;
  /** Per id that evidence may name: the name or session code to show. */
  evidenceNames?: Record<string, string>;
  /** The messages the scanner caught, with the text that caused it. */
  flags: CommunicationFlagRow[];
  /** Who unmasked whose number, and when. */
  reveals: ContactRevealRow[];
  detectorsEnabled: boolean;
  /** False for a scoped admin, who can read the queue but not close a row. */
  canReview: boolean;
  /** Whether this reader gets the evidence trails -- the flagged messages
   *  and the contact-reveal log -- and the thresholds. The findings are
   *  scoped by desk; these two quote what a colleague wrote and name every
   *  patient contact they opened, which is the reading the whole queue used
   *  to be closed for, so they stay with the Master Admin. */
  canSeeTrails?: boolean;
  /** Says the list is this desk's rather than the whole clinic's. A
   *  filtered queue that looks complete is worse than one that says what it
   *  is. */
  scopeNote?: string | null;
  /** How the last detector sweep went. An empty queue is an all-clear only
   *  when this says every rule ran -- see riskSweepSummary.ts. */
  sweep?: { report: SweepReportLike | null; readFailed: boolean };
  /** Which of this screen's reads failed, and which show a window of the
   *  newest rows rather than all of them. */
  readIssues?: RiskReadIssues;
}) {
  const reviewsBySignal = new Map<string, RiskReviewRow[]>();
  for (const r of reviews) {
    const list = reviewsBySignal.get(r.signalId) ?? [];
    list.push(r);
    reviewsBySignal.set(r.signalId, list);
  }

  const ruleLabel = (key: string) => rules.find((r) => r.ruleKey === key)?.label ?? key;
  const sweepSummary = summariseRiskSweep(sweep, ruleLabel);
  const cases = groupIntoCases(signals);
  const open = cases.filter((c) => c.status === "open" || c.status === "reviewing");
  // A link to one case has to show it, open or closed.
  const openClosed = (useSearchParams()?.get("view") ?? "").startsWith("case:");
  const closed = cases.filter((c) => !(c.status === "open" || c.status === "reviewing"));
  const names = new Map(Object.entries(evidenceNames));
  const caseNode = (c: RiskCase<RiskSignalRow>, review: boolean) => (
    <CaseCard
      riskCase={c}
      facts={c.subjectKind === "appointment" ? sessionFacts[c.subjectId] ?? null : null}
      names={names}
      rules={rules}
      reviewsBySignal={reviewsBySignal}
      canReview={review}
    />
  );

  return (
    <div className="space-y-8">
      <SurfaceCard
        title="Risk signals"
        icon="fa-triangle-exclamation"
        subtitle="Things that look odd and need a person to look. Nothing happens to anybody on its own."
      >
        {scopeNote && (
          <p className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
            <i aria-hidden className="fa-solid fa-filter text-[9px]" />
            {scopeNote}
          </p>
        )}
        {readIssues.openSignals && (
          <ReadNotice tone="error">
            We couldn&apos;t load the open signals. This list may be missing some - refresh to try
            again.
          </ReadNotice>
        )}
        {detectorsEnabled && !sweepSummary.trustworthy && (
          <ReadNotice tone="warning">
            <span className="font-semibold">The last check wasn&apos;t complete.</span>{" "}
            {sweepSummary.problems.join(" ")}
          </ReadNotice>
        )}
        {open.length === 0 && !readIssues.openSignals && sweepSummary.trustworthy ? (
          <EmptyState
            icon="fa-circle-check"
            title="Nothing waiting"
            body="No open signals. The detectors run when this page loads, so this stays current without anything scheduled."
          />
        ) : open.length === 0 ? (
          // No open signal is NOT an all-clear when the check that would
          // have raised one did not finish, or the list itself did not load.
          <EmptyState
            icon="fa-circle-question"
            title="No open signals found"
            body="But the check above didn't cover everything, so this isn't a clean bill of health."
          />
        ) : (
          <PagedList
            items={open.map((c) => ({ id: c.subjectId, node: caseNode(c, canReview) }))}
            noun="case"
            storageKey="admin-risk-open"
            focusPrefix="case:"
          />
        )}
      </SurfaceCard>

      {canReview && canSeeTrails && (
        <FlaggedMessages
          flags={flags}
          readFailed={readIssues.flags}
          windowed={readIssues.flagsWindowed}
          windowSize={readIssues.windowSize}
        />
      )}

      {canReview && canSeeTrails && (
        <RevealTrail
          reveals={reveals}
          readFailed={readIssues.reveals}
          windowed={readIssues.revealsWindowed}
          windowSize={readIssues.windowSize}
        />
      )}

      {canReview && canSeeTrails && (
        <RulesPanel rules={rules} detectorsEnabled={detectorsEnabled} />
      )}

      {(closed.length > 0 || readIssues.closedSignals) && (
        <Fold
          title="Already looked at"
          icon="fa-clock-rotate-left"
          now={readIssues.closedSignals ? "Couldn't be loaded" : `${closed.length} closed. If it happens again you get a new one`}
          defaultOpen={openClosed}
        >
          <TrailNotices
            noun="closed signals"
            readFailed={readIssues.closedSignals}
            windowed={readIssues.closedSignalsWindowed}
            windowSize={readIssues.windowSize}
          />
          <PagedList
            items={closed.map((c) => ({ id: c.subjectId, node: caseNode(c, false), group: c.status }))}
            noun="case"
            storageKey="admin-risk-closed"
            filters={CLOSED_FILTERS}
            filterLabel="Filter closed cases"
            focusPrefix="case:"
          />
        </Fold>
      )}
    </div>
  );
}

const CLOSED_FILTERS: { key: RiskStatus; label: string }[] = [
  { key: "resolved", label: RISK_STATUS_LABELS.resolved },
  { key: "actioned", label: RISK_STATUS_LABELS.actioned },
  { key: "dismissed", label: RISK_STATUS_LABELS.dismissed },
];

const FIX_LINK_CLASS =
  "block rounded-lg border border-slate-200 p-2.5 hover:border-teal-300 hover:bg-teal-50/40";

function FixLinkBody({ fix, icon }: { fix: FixLink; icon: string }) {
  return (
    <>
      <span className="flex items-center gap-1.5 font-semibold text-teal-800">
        {fix.label}
        <i aria-hidden className={`fa-solid ${icon} text-[9px]`} />
      </span>
      <span className="mt-0.5 block text-[11px] text-slate-600">{fix.hint}</span>
    </>
  );
}

/**
 * One subject's signals as a case: what happened, why it matters, where to
 * fix it, what the check saw, what people (and the sweep) said, and how to
 * close it. The fixes are links to the screens that own them -- this card
 * never changes a booking or a payment itself (see the note on the tab).
 */
function CaseCard({
  riskCase,
  facts,
  names,
  rules,
  reviewsBySignal,
  canReview,
}: {
  riskCase: RiskCase<RiskSignalRow>;
  facts: CaseSessionFacts | null;
  names: ReadonlyMap<string, string>;
  rules: RiskRuleRow[];
  reviewsBySignal: Map<string, RiskReviewRow[]>;
  canReview: boolean;
}) {
  const [reason, setReason] = useState<CaseCloseChoice["key"]>("fixed");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const router = useRouter();
  const toast = useToast();

  const explained = riskCase.signals.map((s) => ({
    signal: s,
    explanation: explainSignal(s, facts, rules.find((r) => r.ruleKey === s.ruleKey)?.description),
  }));
  const fixes: FixLink[] = [];
  for (const { explanation } of explained) {
    for (const f of explanation.fixes) {
      if (!fixes.some((x) => x.label === f.label && x.href === f.href)) fixes.push(f);
    }
  }
  const history = riskCase.signals
    .flatMap((s) => (reviewsBySignal.get(s.id) ?? []).map((r) => ({ ...r, ruleLabel: s.ruleLabel })))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const openSignals = riskCase.signals.filter((s) => s.status === "open" || s.status === "reviewing");
  const isOpen = openSignals.length > 0;
  const choice = closeChoice(reason);
  const noteId = `case-note-${riskCase.subjectId}`;

  function plainText(): string {
    const lines = [`${riskCase.subjectName} - ${caseProblemCount(riskCase.signals.length)}`];
    for (const { signal, explanation } of explained) {
      lines.push("", `${explanation.headline} (${signal.ruleLabel}, ${RISK_STATUS_LABELS[signal.status]})`);
      lines.push(...explanation.details);
      lines.push(`Noticed: ${formatClinicDateTime(signal.detectedAt)}`);
      for (const l of evidenceLines(signal.evidence, names)) lines.push(`${l.label}: ${l.value}`);
      lines.push(`Raw: ${JSON.stringify(signal.evidence)}`);
    }
    return lines.join("\n");
  }

  async function copyDetails() {
    try {
      await navigator.clipboard.writeText(plainText());
      toast.show(`Details of ${riskCase.subjectName} copied`);
    } catch {
      toast.show("Couldn't copy - select the text instead.", "error");
    }
  }

  async function submit() {
    if (savingRef.current || !choice) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    let closed = 0;
    try {
      // One review per open signal, so each keeps its own history. A failure
      // part-way says how far it got rather than pretending to all or none.
      for (const s of openSignals) {
        const res = await fetch("/api/admin/review-risk-signal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signalId: s.id, reason, note }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const message = data.error ?? "Could not save. Please try again.";
          setError(closed > 0 ? `${closed} of ${openSignals.length} saved. ${message}` : message);
          if (closed > 0) router.refresh();
          return;
        }
        closed += 1;
      }
      setFormOpen(false);
      setNote("");
      toast.show(
        choice.outcome === "reviewing"
          ? `${riskCase.subjectName} is marked as being looked at`
          : `${riskCase.subjectName} is closed - ${choice.label.toLowerCase()}`
      );
    } catch {
      setError("Could not reach the server. Please try again.");
      return;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
    router.refresh();
  }

  return (
    <article
      aria-labelledby={`case-${riskCase.subjectId}`}
      className="rounded-xl border border-slate-200 p-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`case-${riskCase.subjectId}`} className="text-sm font-bold text-slate-900">
            {riskCase.subjectName}
          </h3>
          <p className="text-[11px] text-slate-500">
            {caseProblemCount(riskCase.signals.length)} · last noticed{" "}
            {formatClinicDateTime(riskCase.latestAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              SEVERITY_STYLE[riskCase.severity] ?? SEVERITY_STYLE.low
            }`}
          >
            {RISK_SEVERITY_LABELS[riskCase.severity]}
          </span>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[riskCase.status]}`}>
            {RISK_STATUS_LABELS[riskCase.status]}
          </span>
        </div>
      </div>

      <ol className="mt-3 space-y-4">
        {explained.map(({ signal, explanation }) => (
          <li key={signal.id} className="rounded-lg bg-slate-50 p-3">
            <p className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {signal.ruleLabel}
              {riskCase.signals.length > 1 && (
                <span className={`rounded-full px-2 py-0.5 normal-case tracking-normal ${STATUS_STYLE[signal.status]}`}>
                  {RISK_STATUS_LABELS[signal.status]}
                </span>
              )}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-slate-900">{explanation.headline}</p>
            {explanation.details.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 text-slate-700">
                {explanation.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-slate-700">
              <span className="font-semibold text-slate-900">Why it matters: </span>
              {explanation.whyItMatters}
            </p>
            <p className="mt-2 text-[11px] text-slate-500">
              Noticed {formatClinicDateTime(signal.detectedAt)}
            </p>
          </li>
        ))}
      </ol>

      {isOpen && fixes.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold text-slate-900">How to fix it</p>
          <p className="text-[11px] text-slate-500">
            Once it is put right, this closes by itself at the next check.
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {fixes.map((f) => (
              <li key={`${f.label}-${f.href}`}>
                {f.href.startsWith("#") ? (
                  // A panel further down this same screen.
                  <a href={f.href} className={FIX_LINK_CLASS}>
                    <FixLinkBody fix={f} icon="fa-arrow-down" />
                  </a>
                ) : (
                  <ProgressLink href={f.href} className={FIX_LINK_CLASS}>
                    <FixLinkBody fix={f} icon="fa-arrow-right" />
                  </ProgressLink>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="mt-4">
        <summary className="cursor-pointer text-[11px] font-semibold text-slate-600 hover:text-slate-900">
          What usually causes it, and what the check saw
        </summary>
        <div className="mt-2 space-y-3">
          {explained.map(({ signal, explanation }) =>
            (signal.status === "open" || signal.status === "reviewing") && explanation.likelyCauses.length > 0 ? (
              <div key={`why-${signal.id}`}>
                <p className="font-semibold text-slate-900">Usually one of these:</p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-slate-700">
                  {explanation.likelyCauses.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null
          )}
          {riskCase.signals.map((s) => {
            const lines = evidenceLines(s.evidence, names);
            return (
              <dl key={s.id} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px]">
                <dt className="col-span-2 font-semibold text-slate-700">{s.ruleLabel}</dt>
                {lines.length === 0 ? (
                  <dd className="col-span-2 text-slate-500">{s.summary}</dd>
                ) : (
                  lines.map((l) => (
                    <Fragment key={l.label}>
                      <dt className="text-slate-500">{l.label}</dt>
                      <dd className="text-slate-800">{l.value}</dd>
                    </Fragment>
                  ))
                )}
              </dl>
            );
          })}
          <button
            type="button"
            onClick={copyDetails}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <i aria-hidden className="fa-solid fa-copy text-[10px]" />
            Copy details
          </button>
        </div>
      </details>

      {history.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="text-[11px] font-semibold text-slate-700">What happened since</p>
          <ul className="mt-1 space-y-1.5">
            {history.map((r) => (
              <li key={r.id} className="text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">{r.reviewerName}</span>{" "}
                {RISK_STATUS_LABELS[r.outcome as RiskStatus] ?? r.outcome}
                {riskCase.signals.length > 1 ? ` (${r.ruleLabel})` : ""} ·{" "}
                {formatClinicDateTime(r.createdAt)} - {r.note}
              </li>
            ))}
          </ul>
        </div>
      )}

      {canReview &&
        isOpen &&
        (formOpen ? (
          <div className="mt-3 rounded-lg border border-slate-200 p-3">
            <fieldset>
              <legend className="text-[11px] font-semibold text-slate-900">What did you find?</legend>
              <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                {CASE_CLOSE_CHOICES.map((c) => (
                  <label key={c.key} className="flex items-center gap-1.5 text-[11px] text-slate-700">
                    <input
                      type="radio"
                      name={`reason-${riskCase.subjectId}`}
                      checked={reason === c.key}
                      onChange={() => setReason(c.key)}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label htmlFor={noteId} className="mt-3 block text-[11px] font-semibold text-slate-900">
              {choice?.prompt}
            </label>
            <textarea
              id={noteId}
              data-draft={`admin-case-note:${riskCase.subjectId}`}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`At least ${MIN_REVIEW_NOTE_LENGTH} characters.`}
              className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs"
            />
            {error && (
              <p role="alert" className="mt-1.5 text-[11px] font-semibold text-red-600">
                {error}
              </p>
            )}
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={submit}
                disabled={saving || note.trim().length < MIN_REVIEW_NOTE_LENGTH}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? "Saving…" : choice?.outcome === "reviewing" ? "Save" : "Close case"}
              </button>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="mt-3 text-[11px] font-semibold text-teal-700 hover:text-teal-800"
          >
            Record what you found
          </button>
        ))}
    </article>
  );
}

/**
 * The detectors themselves, and the switch that stops all of them.
 *
 * These live beside the queue rather than on a Settings screen because an
 * admin who wants to turn a detector down is, by definition, looking at
 * what it produced. `risk_signals_enabled` is an ordinary site setting and
 * is read through adminSettings like every other one; only its control is
 * here.
 *
 * Several rules ship switched off and the panel says so plainly. A
 * threshold invented before this clinic has a baseline fires on everyone or
 * on nobody, and the first of those is how a queue stops being read.
 */
function RulesPanel({
  rules,
  detectorsEnabled,
}: {
  rules: RiskRuleRow[];
  detectorsEnabled: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function post(url: string, payload: Record<string, unknown>) {
    setError(null);
    startTransition(async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save. Please try again.");
    });
  }

  return (
    <Fold
      title="What is being watched"
      icon="fa-sliders"
      now={detectorsEnabled ? `${rules.filter((r) => r.enabled).length} of ${rules.length} checks on` : "Every check is off"}
    >
      <label className="flex cursor-pointer items-start gap-3 border-b border-slate-100 pb-4">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={detectorsEnabled}
          disabled={isPending}
          onChange={() =>
            post("/api/admin/update-setting", {
              key: "risk_signals_enabled",
              value: !detectorsEnabled,
            })
          }
        />
        <span>
          <span className="block text-xs font-bold text-slate-800">
            Run the checks
          </span>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Switch this off and nothing new is noticed. Signals already raised stay
            where they are.
          </span>
        </span>
      </label>

      <ul className="mt-4 space-y-4">
        {rules.map((rule) => (
          <li key={rule.ruleKey}>
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={rule.enabled}
                disabled={isPending}
                onChange={() =>
                  post("/api/admin/update-risk-rule", {
                    ruleKey: rule.ruleKey,
                    enabled: !rule.enabled,
                  })
                }
              />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-slate-800">{rule.label}</span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  {rule.description}
                </span>
              </span>
            </label>
            {rule.enabled && Object.keys(rule.config).length > 0 && (
              <div className="ml-7 mt-2 flex flex-wrap gap-3">
                {Object.entries(rule.config).map(([key, value]) => (
                  <ConfigField
                    key={key}
                    name={key}
                    value={typeof value === "number" ? value : 0}
                    disabled={isPending}
                    onSave={(next) =>
                      post("/api/admin/update-risk-rule", {
                        ruleKey: rule.ruleKey,
                        config: { [key]: next },
                      })
                    }
                  />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>

      {error && <p className="mt-4 text-xs font-semibold text-red-600">{error}</p>}
    </Fold>
  );
}

/** Turns `minConversion` into "min conversion" without a lookup table --
 *  the config keys are already written to be readable. */
function humanise(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

function ConfigField({
  name,
  value,
  disabled,
  onSave,
}: {
  name: string;
  value: number;
  disabled: boolean;
  onSave: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const dirty = draft !== String(value);

  return (
    <span className="flex items-center gap-1.5">
      <span className="text-[11px] text-slate-500">{humanise(name)}</span>
      <input
        type="number"
        min={0}
        step="any"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        className="w-20 rounded-lg border border-slate-300 p-1 text-[11px]"
      />
      {dirty && (
        <button
          type="button"
          onClick={() => onSave(Number(draft))}
          disabled={disabled}
          className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-60"
        >
          Save
        </button>
      )}
    </span>
  );
}


const SURFACE_LABELS: Record<string, string> = {
  session_suggestion_note: "Note on a proposed time",
  care_plan_rationale: "Recommendation - reasoning",
  care_plan_instructions: "Recommendation - instructions",
  pain_assessment_answer: "Pain Map exam answer",
  appointment_notes: "Patient's booking note",
  condition_answer: "Health Profile answer",
  neuro_assessment_note: "Neurological exam note",
  peds_assessment_note: "Paediatric exam note",
  session_summary: "Session summary for the patient",
  outcome_measurement_condition: "Note on a measurement",
  care_goal_text: "Patient's goal",
  care_milestone_text: "Milestone",
  care_status_reason: "Reason for a phase or status",
  patient_diary_note: "Patient's diary note",
  care_status_summary: "Where things stand (summary for the patient)",
  exercise_plan_note: "Note on a home exercise",
};

/**
 * The messages the scanner caught, with what was actually written.
 *
 * The text is the point. A signal saying "payment details in 2 messages"
 * with a list of row ids behind it is the same failure as showing a verdict:
 * an admin cannot tell a clinic landline in an instruction from a UPI handle
 * somebody tried to sneak past without reading the sentence. This is the
 * only place a refused message is kept, so it is the only place that
 * distinction can be made.
 *
 * Read-only, like the rest of this tab. Nothing here suspends anyone.
 */
function FlaggedMessages({
  flags,
  readFailed,
  windowed,
  windowSize,
}: {
  flags: CommunicationFlagRow[];
  readFailed: boolean;
  windowed: boolean;
  windowSize: number;
}) {
  const blocked = flags.filter((f) => f.blocked);
  const delivered = flags.filter((f) => !f.blocked);

  return (
    <Fold
      id="risk-flagged-messages"
      title="Messages the check caught"
      icon="fa-comment-slash"
      now={flags.length > 0 ? `${flags.length} caught, ${blocked.length} not sent` : readFailed ? "Couldn't be loaded" : "Nothing caught"}
      defaultOpen={flags.length > 0 || readFailed}
    >
      <p className="mb-3 text-sm text-slate-600">
        A phone number in an instruction is usually nothing. A payment handle never is.
      </p>
      <TrailNotices noun="caught messages" readFailed={readFailed} windowed={windowed} windowSize={windowSize} />
      {readFailed && flags.length === 0 ? null : flags.length === 0 ? (
        <EmptyState
          icon="fa-circle-check"
          title="Nothing caught"
          body="No message has tripped the check. Clinical text full of numbers is deliberately left alone, so a quiet list here is the expected state."
        />
      ) : (
        <>
          {blocked.length > 0 && (
            <div className="mb-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-red-700">
                Refused ({blocked.length})
              </p>
              <ul className="space-y-2">
                {blocked.map((f) => (
                  <li key={f.id}>
                    <FlagCard flag={f} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {delivered.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Delivered and recorded ({delivered.length})
              </p>
              <PagedList
                items={delivered.map((f) => ({ id: f.id, node: <FlagCard flag={f} /> }))}
                noun="message"
                storageKey="admin-comm-flags"
              />
            </div>
          )}
        </>
      )}
    </Fold>
  );
}

function FlagCard({ flag }: { flag: CommunicationFlagRow }) {
  return (
    <div
      className={`rounded-xl border p-3 text-xs ${
        flag.blocked ? "border-red-200 bg-red-50/40" : "border-slate-200"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-bold text-slate-900">
          {flag.authorName}
          {flag.patientName && (
            <span className="font-normal text-slate-500"> → {flag.patientName}</span>
          )}
        </p>
        <span className="text-[11px] text-slate-500">
          {SURFACE_LABELS[flag.surface] ?? flag.surface} ·{" "}
          {formatClinicDate(flag.createdAt)}
        </span>
      </div>
      <p className="mt-1 text-[11px] font-semibold text-slate-600">{flag.summary}</p>
      {flag.content && (
        <blockquote className="mt-2 border-l-2 border-slate-300 pl-2.5 text-slate-700">
          {flag.content}
        </blockquote>
      )}
    </div>
  );
}

/**
 * Who looked up whose number.
 *
 * Masking without this is theatre -- the therapist still gets the number and
 * nobody can tell afterwards how often. A clinician revealing the number of
 * the patient they are with is the normal case and should read as
 * unremarkable here; the value is that a caseload being copied would not.
 */
function RevealTrail({
  reveals,
  readFailed,
  windowed,
  windowSize,
}: {
  reveals: ContactRevealRow[];
  readFailed: boolean;
  windowed: boolean;
  windowSize: number;
}) {
  return (
    <Fold
      id="risk-contact-reveals"
      title="Contact details shown"
      icon="fa-address-book"
      now={reveals.length > 0 ? `${reveals.length} times a therapist opened a patient's number` : readFailed ? "Couldn't be loaded" : "No number opened yet"}
      defaultOpen={readFailed}
    >
      <p className="mb-3 text-sm text-slate-600">
        A therapist is allowed to open a number. This is the record that they did.
      </p>
      <TrailNotices noun="reveals" readFailed={readFailed} windowed={windowed} windowSize={windowSize} />
      {readFailed && reveals.length === 0 ? null : reveals.length === 0 ? (
        <EmptyState
          icon="fa-eye-slash"
          title="No reveals yet"
          body="Numbers stay masked on therapist screens until somebody asks for one."
        />
      ) : (
        <PagedList
          items={reveals.map((r) => ({
            id: r.id,
            node: (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                <span className="text-slate-700">
                  <span className="font-semibold">{r.therapistName}</span> saw{" "}
                  {r.patientName}&apos;s {r.field}
                </span>
                <span className="text-[11px] text-slate-500">
                  {r.reason ? `${r.reason} · ` : ""}
                  {formatClinicDateTime(r.createdAt)}
                </span>
              </div>
            ),
          }))}
          noun="reveal"
          storageKey="admin-contact-reveals"
        />
      )}
    </Fold>
  );
}

export type RiskReadIssues = {
  openSignals: boolean;
  closedSignals: boolean;
  closedSignalsWindowed: boolean;
  flags: boolean;
  flagsWindowed: boolean;
  reveals: boolean;
  revealsWindowed: boolean;
  windowSize: number;
};

const NO_READ_ISSUES: RiskReadIssues = {
  openSignals: false,
  closedSignals: false,
  closedSignalsWindowed: false,
  flags: false,
  flagsWindowed: false,
  reveals: false,
  revealsWindowed: false,
  windowSize: 200,
};

function ReadNotice({ tone, children }: { tone: "error" | "warning"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
        tone === "error"
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-amber-200 bg-amber-50 text-amber-900"
      }`}
    >
      {children}
    </p>
  );
}

/**
 * The two evidence trails show a window of the newest rows. That used to be
 * silent: two hundred rows looked like the whole history, and a failed read
 * looked like none. Both are said now.
 */
function TrailNotices({
  noun,
  readFailed,
  windowed,
  windowSize,
}: {
  noun: string;
  readFailed: boolean;
  windowed: boolean;
  windowSize: number;
}) {
  if (readFailed) {
    return (
      <ReadNotice tone="error">
        We couldn&apos;t load the {noun}. Refresh to try again - an empty list here would not mean
        there are none.
      </ReadNotice>
    );
  }
  if (windowed) {
    return (
      <ReadNotice tone="warning">
        Showing the newest {windowSize} {noun}. Older ones are kept and not shown here.
      </ReadNotice>
    );
  }
  return null;
}
