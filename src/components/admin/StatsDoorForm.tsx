"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import PasswordInput from "@/components/auth/PasswordInput";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import {
  DEFAULT_STATS_DOOR_COPY,
  DEFAULT_STATS_DOOR_IDENTITY,
  STATS_DOOR_COPY_LIMITS,
  STATS_DOOR_IDENTITY_MIN,
  STATS_DOOR_PAUSE_MAX,
  STATS_DOOR_PAUSE_MIN,
  STATS_DOOR_TRIES_MAX,
  STATS_DOOR_TRIES_MIN,
  parseStatsDoorSettings,
  type StatsDoorCopy,
} from "@/lib/statsDoor";

const FIELDS: { key: keyof StatsDoorCopy; hint: string }[] = [
  { key: "heading", hint: "The big question at the top." },
  { key: "helper", hint: "One quiet line under it. Leave empty for none." },
  { key: "buttonLabel", hint: "The word on the button." },
  { key: "wrongText", hint: "Shown when the identity is wrong." },
  { key: "okText", hint: "Shown for a moment before the stats open." },
];

const INPUT =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100";

export default function StatsDoorForm(props: {
  copy: StatsDoorCopy;
  maxTries: number;
  pauseMinutes: number;
  requireAdmin: boolean;
  identitySet: boolean;
  /** The live site with no identity of the admin's own: the door is shut to everyone. */
  notSetUp?: boolean;
  updatedAt: string | null;
  wrongToday: number | null;
}) {
  const router = useRouter();
  const [copy, setCopy] = useState<StatsDoorCopy>(props.copy);
  const [tries, setTries] = useState(String(props.maxTries));
  const [pause, setPause] = useState(String(props.pauseMinutes));
  const [requireAdmin, setRequireAdmin] = useState(props.requireAdmin);
  const [changingIdentity, setChangingIdentity] = useState(false);
  const [newIdentity, setNewIdentity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function edit(key: keyof StatsDoorCopy, value: string) {
    setSaved(null);
    setCopy((c) => ({ ...c, [key]: value }));
  }

  function save() {
    setSaved(null);
    const body = {
      ...copy,
      maxTries: Number(tries),
      pauseMinutes: Number(pause),
      requireAdmin,
      newIdentity: changingIdentity ? newIdentity : null,
    };
    const checked = parseStatsDoorSettings(body);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/admin/stats-door", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; identityChanged?: boolean };
        if (!res.ok) throw new Error(data.error ?? "Could not save. Please try again.");
        setChangingIdentity(false);
        setNewIdentity("");
        setSaved(
          data.identityChanged
            ? "Saved. The new identity works now, and every browser let in with the old one meets the door again."
            : "Saved. The stats page uses it now."
        );
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="space-y-6">
        <section aria-labelledby="stats-door-identity-heading" className="rounded-xl border border-slate-200 p-4">
          <h3 id="stats-door-identity-heading" className="font-semibold text-slate-800">
            The identity
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="font-mono text-lg tracking-[0.3em] text-slate-700" aria-label="Hidden">
              ••••••
            </span>
            {props.identitySet ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                Your own{props.updatedAt ? ` · last saved ${formatClinicDateTime(props.updatedAt)}` : ""}
              </span>
            ) : props.notSetUp ? (
              <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800">
                Not set · the live door opens for nobody until you set one
              </span>
            ) : (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                Default · {DEFAULT_STATS_DOOR_IDENTITY} · change it before you share the page
              </span>
            )}
          </div>
          {changingIdentity ? (
            <div className="mt-3">
              <label htmlFor="stats-door-new-identity" className="mb-1 block text-sm font-medium text-slate-700">
                New identity
              </label>
              <PasswordInput
                id="stats-door-new-identity"
                autoComplete="new-password"
                value={newIdentity}
                maxLength={128}
                onChange={(e) => {
                  setSaved(null);
                  setNewIdentity(e.target.value);
                }}
                className={INPUT}
              />
              <p className="mt-1 text-xs text-slate-500">
                At least {STATS_DOOR_IDENTITY_MIN} characters. Stored as a hash and checked on the server - nobody can read it back,
                not even here. Saving it signs every browser out of the stats page.
              </p>
              <button
                type="button"
                onClick={() => {
                  setChangingIdentity(false);
                  setNewIdentity("");
                }}
                className="mt-2 min-h-11 text-sm font-semibold text-slate-600 hover:text-slate-900"
              >
                Keep the current identity
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSaved(null);
                setChangingIdentity(true);
              }}
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <i aria-hidden="true" className="fa-solid fa-key"></i>
              Change identity
            </button>
          )}
        </section>

        <section aria-labelledby="stats-door-words-heading" className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="stats-door-words-heading" className="font-semibold text-slate-800">
              Words on the door
            </h3>
            <button
              type="button"
              onClick={() => {
                setSaved(null);
                setCopy(DEFAULT_STATS_DOOR_COPY);
              }}
              className="min-h-11 text-sm font-semibold text-teal-700 hover:text-teal-900"
            >
              Put back the original words
            </button>
          </div>
          <div className="mt-3 space-y-4">
            {FIELDS.map(({ key, hint }) => {
              const rule = STATS_DOOR_COPY_LIMITS[key];
              const id = `stats-door-${key}`;
              return (
                <div key={key}>
                  <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
                    {rule.label}
                  </label>
                  <input
                    id={id}
                    type="text"
                    value={copy[key]}
                    maxLength={rule.max}
                    onChange={(e) => edit(key, e.target.value)}
                    aria-describedby={`${id}-hint`}
                    className={INPUT}
                  />
                  <p id={`${id}-hint`} className="mt-1 flex justify-between gap-3 text-xs text-slate-500">
                    <span>{hint}</span>
                    <span className="tabular-nums">
                      {copy[key].length}/{rule.max}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="stats-door-tries-heading" className="rounded-xl border border-slate-200 p-4">
          <h3 id="stats-door-tries-heading" className="font-semibold text-slate-800">
            Wrong tries
          </h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="stats-door-tries" className="mb-1 block text-sm font-medium text-slate-700">
                Wrong tries before a pause
              </label>
              <input
                id="stats-door-tries"
                type="number"
                inputMode="numeric"
                min={STATS_DOOR_TRIES_MIN}
                max={STATS_DOOR_TRIES_MAX}
                value={tries}
                onChange={(e) => {
                  setSaved(null);
                  setTries(e.target.value);
                }}
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="stats-door-pause" className="mb-1 block text-sm font-medium text-slate-700">
                Pause, in minutes
              </label>
              <input
                id="stats-door-pause"
                type="number"
                inputMode="numeric"
                min={STATS_DOOR_PAUSE_MIN}
                max={STATS_DOOR_PAUSE_MAX}
                value={pause}
                onChange={(e) => {
                  setSaved(null);
                  setPause(e.target.value);
                }}
                className={INPUT}
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Counted per address. Every try, right or wrong, is logged.{" "}
            {props.wrongToday === null
              ? "We couldn't count today's wrong tries just now."
              : props.wrongToday === 1
                ? "1 wrong try in the last 24 hours."
                : `${props.wrongToday} wrong tries in the last 24 hours.`}
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 p-4">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={requireAdmin}
              onChange={(e) => {
                setSaved(null);
                setRequireAdmin(e.target.checked);
              }}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              <span className="block font-semibold text-slate-800">Also ask for an admin sign-in</span>
              <span className="block text-sm text-slate-600">
                Recommended once the page shows real figures. When on, only somebody signed in here with Money access can see the door at
                all - everyone else gets a page that doesn&apos;t exist.
              </span>
            </span>
          </label>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={isPending}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60"
          >
            {isPending && <i aria-hidden="true" className="fa-solid fa-circle-notch fa-spin"></i>}
            {isPending ? "Saving…" : "Save"}
          </button>
          <a
            href="/stats"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-900"
          >
            Open the door <i aria-hidden="true" className="fa-solid fa-arrow-up-right-from-square text-xs"></i>
          </a>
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

      <aside aria-label="Preview" className="self-start rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:sticky lg:top-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</p>
        <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">The stats door</p>
        <p className="mt-1 font-display text-2xl font-bold leading-tight text-slate-900 break-words">{copy.heading || " "}</p>
        {copy.helper && <p className="mt-1 text-sm text-slate-600 break-words">{copy.helper}</p>}
        <div className="mt-4 h-11 rounded-xl border-2 border-rose-300 bg-white" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-rose-700 break-words">{copy.wrongText}</p>
        <div className="mt-3 flex h-11 items-center justify-center rounded-xl bg-teal-700 text-sm font-semibold text-white" aria-hidden="true">
          {copy.buttonLabel || " "}
        </div>
        <p className="mt-3 text-xs font-medium text-emerald-700 break-words">
          <i aria-hidden="true" className="fa-solid fa-circle-check mr-1"></i>
          {copy.okText}
        </p>
      </aside>
    </div>
  );
}
