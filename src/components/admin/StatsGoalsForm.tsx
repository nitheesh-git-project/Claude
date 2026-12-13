"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatClinicDate } from "@/lib/formatDateTime";
import { parseStatsGoalsSettings, STATS_SUMMARY_MAX_RECIPIENTS } from "@/lib/statsGoals";

const INPUT =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100";

export type StatsGoalsAdmin = { id: string; name: string; email: string };

export default function StatsGoalsForm(props: {
  goalMoneyRupees: number | null;
  goalSessions: number | null;
  summaryAdminIds: string[];
  admins: StatsGoalsAdmin[];
  /** The Monday of the last week summarised, "YYYY-MM-DD", or null before the first. */
  lastWeek: string | null;
  emailConfigured: boolean;
}) {
  const router = useRouter();
  const [money, setMoney] = useState(props.goalMoneyRupees ? String(props.goalMoneyRupees) : "");
  const [sessions, setSessions] = useState(props.goalSessions ? String(props.goalSessions) : "");
  const [ids, setIds] = useState<string[]>(props.summaryAdminIds);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const toggle = (id: string) => {
    setSaved(null);
    setIds((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  };

  function save() {
    setSaved(null);
    const body = { goalMoneyRupees: money.trim() || null, goalSessions: sessions.trim() || null, summaryAdminIds: ids };
    const checked = parseStatsGoalsSettings(body);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/admin/stats-goals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Could not save. Please try again.");
        setSaved("Saved. The stats page shows it now.");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="stats-goals-heading" className="rounded-xl border border-slate-200 p-4">
        <h3 id="stats-goals-heading" className="font-semibold text-slate-800">
          Monthly goals
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          Home on the stats page shows this calendar month against them, every mode, with where an even pace would be by today. Leave one empty
          for no goal.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="stats-goal-money" className="mb-1 block text-sm font-medium text-slate-700">
              Money in, in rupees
            </label>
            <input
              id="stats-goal-money"
              inputMode="numeric"
              value={money}
              onChange={(e) => {
                setSaved(null);
                setMoney(e.target.value);
              }}
              placeholder="No goal"
              aria-describedby="stats-goal-money-hint"
              className={INPUT}
            />
            <p id="stats-goal-money-hint" className="mt-1 text-xs text-slate-500">
              Captured payments plus cash taken at the door.
            </p>
          </div>
          <div>
            <label htmlFor="stats-goal-sessions" className="mb-1 block text-sm font-medium text-slate-700">
              Completed sessions
            </label>
            <input
              id="stats-goal-sessions"
              inputMode="numeric"
              value={sessions}
              onChange={(e) => {
                setSaved(null);
                setSessions(e.target.value);
              }}
              placeholder="No goal"
              aria-describedby="stats-goal-sessions-hint"
              className={INPUT}
            />
            <p id="stats-goal-sessions-hint" className="mt-1 text-xs text-slate-500">
              A no-show does not count.
            </p>
          </div>
        </div>
      </section>

      <fieldset className="rounded-xl border border-slate-200 p-4">
        <legend className="px-1 font-semibold text-slate-800">Weekly summary email</legend>
        <p className="text-sm text-slate-600">
          {`Every Monday morning (IST), last week's money in, completed sessions, new patients and the week ahead, each against the week before, and the goals so far. Figures only, never a name. Up to ${STATS_SUMMARY_MAX_RECIPIENTS} admins.`}
        </p>
        {props.admins.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No active admin accounts to send it to.</p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {props.admins.map((a) => (
              <li key={a.id}>
                <label className="flex min-h-11 items-start gap-3 rounded-lg border border-slate-200 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={ids.includes(a.id)}
                    onChange={() => toggle(a.id)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-800">{a.name}</span>
                    <span className="block break-all text-xs text-slate-500">{a.email}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">
          {props.lastWeek ? `Last sent for the week of ${formatClinicDate(`${props.lastWeek}T12:00:00+05:30`)}.` : "Not sent yet."}
          {props.emailConfigured ? "" : " Email sending is not set up on this deployment, so nothing goes out yet."}
          {" Its own switch is on Settings → Emails, as \u201cWeekly stats summary\u201d."}
        </p>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={isPending}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60"
        >
          {isPending && <i aria-hidden="true" className="fa-solid fa-circle-notch fa-spin"></i>}
          {isPending ? "Saving…" : "Save goals and summary"}
        </button>
        <p role="status" aria-live="polite" className="text-sm">
          {saved && (
            <span className="text-emerald-700">
              <i aria-hidden="true" className="fa-solid fa-circle-check mr-1"></i>
              {saved}
            </span>
          )}
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </p>
      )}
    </div>
  );
}
