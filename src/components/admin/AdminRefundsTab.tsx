"use client";

import { useMemo, useState } from "react";
import { refundJobs, type RefundJob, type RefundSession } from "@/lib/refundQueue";
import { useConfirm } from "@/lib/useConfirm";
import { EmptyState } from "@/components/dashboard/SurfaceCard";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import ListPager from "@/components/dashboard/ListPager";
import FilterChips from "@/components/dashboard/FilterChips";
import CopyText from "@/components/system/CopyText";
import { usePagedList } from "@/lib/usePagedList";
import { formatClinicDateShort, formatClinicDateTime } from "@/lib/formatDateTime";
import { formatInr } from "@/lib/formatMoney";
import { adminScreenHref } from "@/lib/adminNav";
import { REFUND_STATUS_LABEL, type RefundStatus } from "@/lib/razorpayRefundSync";
import { refundNextSteps } from "@/lib/refundAttention";
import ProgressLink from "@/components/system/ProgressLink";

/**
 * Money -> Payments & refunds -> Refunds: every refund, in one place. What
 * needs a person is on top, each with the one thing to do about it: hand cash
 * back, send a failed refund again, or match up one made on the Razorpay
 * website. Under it, every refund Razorpay has reported. Which need a person
 * is refundQueue.ts, which the badge and Home count too.
 */
export type RefundListRow = {
  refundId: string;
  paymentId: string;
  amountPaise: number;
  status: string;
  source: string;
  appointmentId: string | null;
  patientId: string | null;
  patientName: string | null;
  sessionCode: string | null;
  against: "session" | "programme" | "home visits" | null;
  applied: string;
  note: string | null;
  at: string;
  reviewedAt: string | null;
};

const STATUS_CLASS: Record<string, string> = {
  processed: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
  pending: "bg-amber-100 text-amber-800",
  created: "bg-slate-100 text-slate-700",
};

type Filter = "all" | "on_razorpay" | "failed";

/** What to do about a refund the bank refused, when its session can send it again. */
const FAILED_STEPS = [
  "Open the session and send the refund again.",
  "If it fails again, pay them another way (bank transfer or cash) and mark it dealt with.",
];

export default function AdminRefundsTab({
  rows,
  sessions,
  patientNames,
  canManage,
  unreadable = false,
}: {
  rows: RefundListRow[];
  sessions: RefundSession[];
  patientNames: Record<string, string>;
  canManage: boolean;
  /** Razorpay's list could not be read, so only the sessions' own are here. */
  unreadable?: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const { confirm, dialog } = useConfirm();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const jobs = useMemo(() => refundJobs(sessions, rows), [sessions, rows]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "on_razorpay" && r.source !== "razorpay") return false;
      if (filter === "failed" && r.status !== "failed") return false;
      if (!q) return true;
      return [r.refundId, r.paymentId, r.patientName ?? "", r.sessionCode ?? ""].some((v) => v.toLowerCase().includes(q));
    });
  }, [rows, filter, query]);
  const { rows: pageRows, pager } = usePagedList(filtered, { storageKey: "admin-refunds", resetKey: `${filter}|${query}` });

  async function send(key: string, url: string, body: object, done: string) {
    setBusy(key);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        show(data.error ?? "That didn't save. Please try again.", "error");
        return;
      }
      show(done, "success");
      router.refresh();
    } catch {
      show("We couldn't reach the server. Please try again.", "error");
    } finally {
      setBusy(null);
    }
  }
  const review = (refundId: string) => send(refundId, "/api/admin/refunds/review", { refundId }, "Marked as dealt with.");
  async function handBack(s: RefundSession, name: string) {
    if (!(await confirm(`Have you given ${formatInr(s.amountPaise)} back to ${name}? This can't be undone.`))) return;
    await send(s.appointmentId, "/api/admin/mark-cash-refund-returned", { appointmentId: s.appointmentId }, "Marked as given back.");
  }

  const jobCard = (job: RefundJob<RefundListRow>) => {
    const s = job.kind === "look" ? null : job.session;
    const r = job.kind === "hand_back" ? null : job.refund;
    const patientId = s?.patientId ?? r?.patientId ?? null;
    const name = (patientId && patientNames[patientId]) || r?.patientName || "an unknown payer";
    const code = s?.sessionCode ?? r?.sessionCode ?? null;
    const sessionHref = code ? adminScreenHref("sessions", "all", `session:${code}`) : null;
    const next = job.kind === "look" ? refundNextSteps(job.refund) : null;
    const steps =
      job.kind === "hand_back"
        ? ["Give it back in cash or by bank transfer. There is no card payment to reverse.", "Then tap the button, so they stop waiting."]
        : job.kind === "failed"
          ? FAILED_STEPS
          : next?.steps ?? [];
    return (
      <li key={`${job.kind}-${s?.appointmentId ?? r?.refundId}`} data-testid="refund-job" className="rounded-2xl border border-amber-300 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
          <div className="min-w-0 flex-1 basis-72">
            <p className="text-base font-semibold text-slate-900">
              {formatInr(s?.amountPaise ?? r?.amountPaise ?? 0)} <span className="font-normal text-slate-600">to</span>{" "}
              {patientId ? (
                <ProgressLink href={`/admin/dashboard/patients/${patientId}`} className="text-teal-700 hover:underline">
                  {name}
                </ProgressLink>
              ) : (
                name
              )}
            </p>
            <p className="text-sm text-slate-600">
              {job.kind === "hand_back"
                ? "Give this back by hand"
                : job.kind === "failed" || r?.status === "failed"
                  ? "The bank refused this refund"
                  : "Made on the Razorpay website"}
              {s?.slotTime && `, for the session on ${formatClinicDateShort(s.slotTime)}`}
              {code && <span className="ml-1.5 font-mono text-xs">{code}</span>}
            </p>
            {(s?.reason || r?.note) && <p className="mt-1 text-sm text-slate-700">{s?.reason || r?.note}</p>}
            {r && (
              <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                <p>
                  Refund <CopyText value={r.refundId} label="Copy refund ID" />
                </p>
                <p>
                  Payment <CopyText value={r.paymentId} label="Copy payment ID" />
                </p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManage && s && job.kind === "hand_back" && (
              <button
                type="button"
                onClick={() => void handBack(s, name)}
                disabled={busy === s.appointmentId}
                className="min-h-11 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {busy === s.appointmentId ? "Saving…" : "I gave it back"}
              </button>
            )}
            {job.kind === "failed" && sessionHref && (
              <ProgressLink href={sessionHref} className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800">
                Open the session
              </ProgressLink>
            )}
            {canManage && r && (
              <button
                type="button"
                onClick={() => void review(r.refundId)}
                disabled={busy === r.refundId}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {busy === r.refundId ? "Saving…" : "Mark as dealt with"}
              </button>
            )}
          </div>
        </div>
        {steps.length > 0 && (
          <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-slate-800">
            <p className="font-semibold text-slate-900">What to do</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {next?.link && (
              <ProgressLink href={next.link.href} className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-semibold text-teal-700 hover:underline">
                {next.link.label}
                <i aria-hidden className="fa-solid fa-arrow-right text-[10px]" />
              </ProgressLink>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6" data-testid="refunds-tab">
      {dialog}
      <section aria-labelledby="refunds-need-you">
        <h2 id="refunds-need-you" className="mb-2.5 font-display text-lg font-bold text-slate-800">
          Needs you{jobs.length > 0 && ` (${jobs.length})`}
        </h2>
        {jobs.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
            <i aria-hidden className="fa-solid fa-circle-check mr-2 text-emerald-600" />
            No refund is waiting on you.
          </p>
        ) : (
          <ul className="space-y-3">{jobs.map(jobCard)}</ul>
        )}
      </section>

      <section aria-labelledby="refunds-all">
        <h2 id="refunds-all" className="font-display text-lg font-bold text-slate-800">
          All refunds
        </h2>
        <p className="mb-3 mt-0.5 text-sm text-slate-600">
          Everything Razorpay has sent back, started here or on its website. A refund on one session is recorded on it by itself.
        </p>
        {unreadable ? (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            We couldn&apos;t load Razorpay&apos;s refunds just now. Nothing has changed. Refresh the page to try again.
          </p>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white">
            <EmptyState icon="fa-rotate-left" title="No refunds yet" body="They show here as Razorpay reports them." />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start gap-3">
              <FilterChips
                label="Show refunds"
                value={filter}
                onChange={setFilter}
                className="!mb-0"
                choices={[
                  { key: "all", label: "All", count: rows.length },
                  { key: "on_razorpay", label: "Made on Razorpay", count: rows.filter((r) => r.source === "razorpay").length },
                  { key: "failed", label: "Failed", count: rows.filter((r) => r.status === "failed").length },
                ]}
              />
              <input
                type="search"
                aria-label="Search refunds"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, session, refund or payment ID"
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-80"
              />
            </div>
            {filtered.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">No refunds match.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
                {pageRows.map((r) => (
                  <li key={r.refundId} data-testid="refund-row" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3.5">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="font-semibold text-slate-900">
                        {formatInr(r.amountPaise)} <span className="font-normal text-slate-600">to</span>{" "}
                        {r.patientId ? (
                          <ProgressLink href={`/admin/dashboard/patients/${r.patientId}`} className="text-teal-700 hover:underline">
                            {r.patientName}
                          </ProgressLink>
                        ) : (
                          "an unknown payer"
                        )}
                        {r.against && <span className="font-normal text-slate-600"> for a {r.against}</span>}
                        {r.sessionCode && (
                          <ProgressLink
                            href={adminScreenHref("sessions", "all", `session:${r.sessionCode}`)}
                            className="ml-1.5 font-mono text-xs text-teal-700 hover:underline"
                          >
                            {r.sessionCode}
                          </ProgressLink>
                        )}
                      </p>
                      <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                        <p>
                          Refund <CopyText value={r.refundId} label="Copy refund ID" />
                        </p>
                        <p>
                          Payment <CopyText value={r.paymentId} label="Copy payment ID" />
                        </p>
                      </div>
                      {r.note && <p className="mt-1 text-sm text-slate-700">{r.note}</p>}
                    </div>
                    <div className="shrink-0 text-sm text-slate-600 sm:text-right">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_CLASS[r.status] ?? STATUS_CLASS.created}`}>
                        {REFUND_STATUS_LABEL[r.status as RefundStatus] ?? r.status}
                      </span>
                      <p className="mt-1">{formatClinicDateTime(r.at)}</p>
                      <p>{r.source === "razorpay" ? "Made on Razorpay" : "Started here"}</p>
                      {r.reviewedAt && <p className="text-xs">Dealt with {formatClinicDateTime(r.reviewedAt)}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {filtered.length > 0 && <ListPager pager={pager} noun="refund" nounPlural="refunds" />}
          </>
        )}
      </section>
    </div>
  );
}
