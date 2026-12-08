"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { useSaveSetting } from "@/lib/useSaveSetting";
import type { SternalRule } from "@/lib/checkSettings";

export type SwitchGroup = { id: string; label: string; items: { key: string; label: string; detail: string | null }[] };

const STERNAL_CHOICES: { value: SternalRule; title: string; detail: string }[] = [
  {
    value: "strict",
    title: "Strict",
    detail: "Until the surgeon's date, no exercise that lifts or loads the arms.",
  },
  {
    value: "tube",
    title: "Keep your arms in the tube",
    detail: "Both arms together, close to the body and with no weight, are allowed. One-arm, pushing and pulling stay ruled out.",
  },
];

// The clinic's switches for "Check, find, treat": the sternal rule, and
// which library tests and home exercises are offered. Everything starts on;
// a box unticked here is stored in the "off" list. Switching an exercise
// off never takes it out of a plan already in use, and switching a test off
// never changes a check already started (its tests were fixed at Start).
//
// Settings is Master Admin only (requireAdminScope("settings") on
// update-setting), so this renders only where its route accepts it. When
// the switches could not be read nothing is drawn but the sentence: boxes
// all ticked would read as a fact rather than "we couldn't check".
export default function CheckLibraryToggles({
  readable,
  testGroups,
  exerciseGroups,
  testsOff,
  exercisesOff,
  sternalRule,
}: {
  readable: boolean;
  testGroups: SwitchGroup[];
  exerciseGroups: SwitchGroup[];
  testsOff: string[];
  exercisesOff: string[];
  sternalRule: SternalRule;
}) {
  const saveSetting = useSaveSetting();
  const router = useRouter();
  const [rule, setRule] = useOptimistic(sternalRule);
  const [ruleSaving, setRuleSaving] = useState(false);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function chooseRule(next: SternalRule) {
    if (next === rule) return;
    setError(null);
    setRuleSaving(true);
    startTransition(async () => {
      setRule(next);
      try {
        await saveSetting("sternal_precautions_rule", next);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      } finally {
        setRuleSaving(false);
      }
    });
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4" data-testid="check-library-settings">
      <div>
        <h3 className="text-sm font-bold text-slate-700">Guided check and home exercises</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Everything is on to start with. Untick a test or an exercise your clinic does not use and therapists stop seeing it.
          Checks already started and plans already given are not changed.
        </p>
      </div>
      {!readable ? (
        <p className="text-xs font-semibold text-amber-700" role="status">
          We couldn&apos;t check these switches just now. Refresh to try again.
        </p>
      ) : (
        <>
          <fieldset>
            <legend className="text-sm font-semibold text-slate-800">After open-heart surgery</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {STERNAL_CHOICES.map((c) => (
                <label
                  key={c.value}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border bg-white px-3.5 py-3 ${rule === c.value ? "border-teal-600 ring-1 ring-teal-600" : "border-slate-200 hover:border-slate-300"}`}
                >
                  <input
                    type="radio"
                    name="sternal-rule"
                    value={c.value}
                    checked={rule === c.value}
                    disabled={ruleSaving}
                    onChange={() => chooseRule(c.value)}
                    data-testid={`sternal-rule-${c.value}`}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-800">{c.title}</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{c.detail}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <SwitchList title="Tests in the guided check" settingKey="check_tests_off" groups={testGroups} off={testsOff} onError={setError} />
          <SwitchList title="Home exercises" settingKey="exercises_off" groups={exerciseGroups} off={exercisesOff} onError={setError} />
        </>
      )}
      {error && (
        <p className="text-xs font-semibold text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SwitchList({
  title,
  settingKey,
  groups,
  off,
  onError,
}: {
  title: string;
  settingKey: "check_tests_off" | "exercises_off";
  groups: SwitchGroup[];
  off: string[];
  onError: (message: string | null) => void;
}) {
  const saveSetting = useSaveSetting();
  const router = useRouter();
  const [offNow, setOffNow] = useOptimistic(off);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const offSet = new Set(offNow);

  function toggle(key: string) {
    const next = offSet.has(key) ? offNow.filter((k) => k !== key) : [...offNow, key].sort();
    onError(null);
    setPendingKey(key);
    startTransition(async () => {
      setOffNow(next);
      try {
        await saveSetting(settingKey, next);
        router.refresh();
      } catch (e) {
        onError(e instanceof Error ? e.message : "Could not save. Please try again.");
      } finally {
        setPendingKey(null);
      }
    });
  }

  return (
    <section aria-label={title}>
      <h4 className="text-sm font-semibold text-slate-800">
        {title} <span className="font-normal text-slate-500">· {total - offSet.size} of {total} on</span>
      </h4>
      <div className="mt-2 space-y-2">
        {groups.map((g) => {
          const offHere = g.items.filter((i) => offSet.has(i.key)).length;
          return (
            <details key={g.id} className="rounded-xl border border-slate-200 bg-white" data-testid={`${settingKey}-${g.id}`}>
              <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3.5 text-sm font-semibold text-slate-800">
                <span>{g.label}</span>
                <span className={`text-xs font-normal ${offHere ? "text-amber-700" : "text-slate-500"}`}>
                  {offHere ? `${offHere} off` : "All on"}
                </span>
              </summary>
              <ul className="grid gap-1 border-t border-slate-100 p-2 sm:grid-cols-2">
                {g.items.map((i) => (
                  <li key={i.key}>
                    <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={!offSet.has(i.key)}
                        disabled={pendingKey === i.key}
                        onChange={() => toggle(i.key)}
                        data-testid={`switch-${settingKey}-${i.key}`}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm text-slate-800">
                          {i.label}
                          {pendingKey === i.key && <span className="ml-2 text-[11px] text-slate-500">Saving...</span>}
                        </span>
                        {i.detail && <span className="block text-[11px] leading-relaxed text-slate-500">{i.detail}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}
