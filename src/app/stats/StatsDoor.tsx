"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import PasswordInput from "@/components/auth/PasswordInput";
import { formatClinicTime } from "@/lib/formatDateTime";
import { STATS_DOOR_NOT_SET_UP_TEXT, STATS_DOOR_PASS_HOURS, formatStatsDoorWait, type StatsDoorCopy } from "@/lib/statsDoor";

// The stats page door: design 1, "Editorial" (the canvas's Login page). One
// big question, one field, one button. Every state says itself in the line
// under the field, which is a live region, so a screen reader hears what a
// sighted person sees: empty, checking, wrong with the tries left, paused
// with a countdown, welcome, opening.

type Stage = "idle" | "empty" | "checking" | "wrong" | "paused" | "ok" | "opening" | "unavailable";

const FIELD_ID = "stats-door-identity";
const OPEN_AFTER_MS = 1400;

export default function StatsDoor({
  copy,
  unreadable = false,
  notSetUp = false,
  belowDebugBar = false,
}: {
  copy: StatsDoorCopy;
  unreadable?: boolean;
  /** The live site before an admin has set an identity of their own. */
  notSetUp?: boolean;
  /** The debug bar (staging) sits above the page, 41px tall. */
  belowDebugBar?: boolean;
}) {
  const router = useRouter();
  const [identity, setIdentity] = useState("");
  const [stage, setStage] = useState<Stage>(unreadable || notSetUp ? "unavailable" : "idle");
  const [message, setMessage] = useState(
    unreadable ? "We couldn't open the door just now. Refresh to try again." : notSetUp ? STATS_DOOR_NOT_SET_UP_TEXT : ""
  );
  const [triesLeft, setTriesLeft] = useState<number | null>(null);
  const [pausedUntil, setPausedUntil] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const openTimer = useRef<number | null>(null);

  // The clock and the pause countdown. Started after mount so the server's
  // render and the browser's first render agree.
  useEffect(() => {
    const first = window.setTimeout(() => setNowMs(Date.now()), 0);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tick);
      if (openTimer.current) window.clearTimeout(openTimer.current);
    };
  }, []);

  const pauseLeftSeconds = pausedUntil && nowMs ? Math.max(0, Math.ceil((pausedUntil - nowMs) / 1000)) : 0;
  // A pause ends on its own: once the countdown reaches zero the door reads
  // as idle again, without waiting for anybody to type.
  const pauseOver = stage === "paused" && pauseLeftSeconds === 0;
  const shownStage: Stage = pauseOver ? "idle" : stage;

  const busy = stage === "checking" || stage === "ok" || stage === "opening";
  const paused = stage === "paused" && !pauseOver;

  function focusField() {
    document.getElementById(FIELD_ID)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || paused) return;
    if (!identity.trim()) {
      setStage("empty");
      setMessage("Type your identity first.");
      setShakeKey((k) => k + 1);
      focusField();
      return;
    }
    setStage("checking");
    setMessage("Checking…");
    let response: Response;
    let body: Record<string, unknown> = {};
    try {
      response = await fetch("/api/stats-door", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity }),
      });
      body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    } catch {
      setStage("unavailable");
      setMessage("We couldn't reach the door. Check your connection and try again.");
      return;
    }

    if (response.ok && body.ok === true) {
      setStage("ok");
      setMessage(typeof body.okText === "string" ? body.okText : copy.okText);
      setIdentity("");
      openTimer.current = window.setTimeout(() => {
        setStage("opening");
        setMessage("Opening your stats…");
        router.refresh();
      }, OPEN_AFTER_MS);
      return;
    }

    const error = typeof body.error === "string" ? body.error : null;
    if (response.status === 429) {
      const wait = typeof body.retryAfterSeconds === "number" ? body.retryAfterSeconds : 60;
      setStage("paused");
      setPausedUntil(Date.now() + wait * 1000);
      setMessage("Too many tries.");
      setIdentity("");
      setShakeKey((k) => k + 1);
      return;
    }
    if (response.status === 403 && body.code === "wrong") {
      setStage("wrong");
      setMessage(error ?? copy.wrongText);
      setTriesLeft(typeof body.triesLeft === "number" ? body.triesLeft : null);
      setIdentity("");
      setShakeKey((k) => k + 1);
      focusField();
      return;
    }
    if (response.status === 400 && body.code === "empty") {
      setStage("empty");
      setMessage(error ?? "Type your identity first.");
      focusField();
      return;
    }
    if (response.status === 404) {
      // The door asks for an admin sign-in as well, and this browser has
      // none. Said as plainly as a wrong identity: nothing about who may.
      setStage("wrong");
      setMessage(copy.wrongText);
      setTriesLeft(null);
      setShakeKey((k) => k + 1);
      return;
    }
    setStage("unavailable");
    setMessage(error ?? "We couldn't check that just now. Please try again in a moment.");
  }

  function readCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(event.getModifierState?.("CapsLock") ?? false);
  }

  const bad = shownStage === "wrong" || shownStage === "paused" || shownStage === "empty";
  const fieldRing = bad
    ? "border-rose-400 ring-4 ring-rose-100"
    : shownStage === "ok" || shownStage === "opening"
      ? "border-emerald-500 ring-4 ring-emerald-100"
      : "border-slate-200 focus:border-teal-600 focus:ring-4 focus:ring-teal-100";
  const statusTone =
    shownStage === "ok" || shownStage === "opening"
      ? "text-emerald-700"
      : shownStage === "empty"
        ? "text-amber-700"
        : bad
          ? "text-rose-700"
          : "text-slate-600";

  return (
    <div
      className="relative isolate flex flex-col overflow-hidden bg-slate-50"
      style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}
    >
      {/* Two slow shapes behind everything. Decoration only. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="sd-float-a absolute -left-24 -top-24 h-80 w-80 rounded-full bg-teal-200/50 blur-3xl" />
        <div className="sd-float-b absolute -bottom-32 right-[-6rem] h-96 w-96 rounded-full bg-sky-200/40 blur-3xl" />
      </div>

      <header className="flex items-center justify-between px-5 pt-5 sm:px-10 sm:pt-8">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-white">
            <i className="fa-solid fa-chart-simple text-sm"></i>
          </span>
          MoveRestore Stats
        </p>
        {nowMs !== null && (
          <p className="hidden text-sm tabular-nums text-slate-500 md:block" aria-hidden="true">
            {formatClinicTime(nowMs)} IST
          </p>
        )}
      </header>

      <div className="flex flex-1 items-center px-5 py-10 sm:px-10">
        <div className="sd-up mx-auto w-full max-w-xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">The stats door</p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight text-slate-900 sm:text-6xl">
            {copy.heading}
          </h1>
          {copy.helper && <p className="mt-4 text-base text-slate-600 sm:text-lg">{copy.helper}</p>}

          <form onSubmit={submit} className="mt-8 sm:mt-10" noValidate aria-busy={stage === "checking"}>
            <label htmlFor={FIELD_ID} className="sr-only">
              Your identity
            </label>
            <div key={shakeKey} className={shakeKey > 0 && bad ? "sd-shake" : undefined}>
              <PasswordInput
                id={FIELD_ID}
                name="identity"
                autoComplete="off"
                autoFocus
                value={identity}
                maxLength={128}
                disabled={busy || paused}
                aria-invalid={bad || undefined}
                aria-describedby="stats-door-status"
                placeholder="Your identity"
                onChange={(event) => {
                  setIdentity(event.target.value);
                  if (stage === "wrong" || stage === "empty" || stage === "unavailable" || pauseOver) {
                    setStage("idle");
                    setMessage("");
                  }
                }}
                onKeyUp={readCapsLock}
                onKeyDown={readCapsLock}
                className={`h-16 w-full rounded-2xl border-2 bg-white px-5 text-xl tracking-[0.2em] text-slate-900 shadow-sm outline-none transition placeholder:tracking-normal placeholder:text-slate-400 disabled:opacity-60 sm:h-[68px] sm:text-2xl ${fieldRing}`}
              />
            </div>

            <div className="mt-3 min-h-6 text-sm">
              <p id="stats-door-status" role="status" aria-live="polite" className={`font-medium ${statusTone}`}>
                {stage === "checking" && (
                  <i aria-hidden="true" className="fa-solid fa-circle-notch fa-spin mr-2"></i>
                )}
                {(stage === "ok" || stage === "opening") && (
                  <i aria-hidden="true" className="sd-pop fa-solid fa-circle-check mr-2 inline-block"></i>
                )}
                {pauseOver ? "" : message}
                {stage === "wrong" && triesLeft !== null && (
                  <span className="font-normal text-slate-500">
                    {" "}
                    {triesLeft === 1 ? "1 try left" : `${triesLeft} tries left`} · every try is logged
                  </span>
                )}
                {paused && <span className="font-normal text-slate-500"> Try again in {formatStatsDoorWait(pauseLeftSeconds)}.</span>}
              </p>
              {capsLock && !busy && (
                <p className="mt-1 text-amber-700">
                  <i aria-hidden="true" className="fa-solid fa-triangle-exclamation mr-1"></i>
                  Caps Lock is on.
                </p>
              )}
            </div>

            {stage === "opening" ? (
              <div className="mt-6 h-14 overflow-hidden rounded-2xl bg-teal-100" aria-hidden="true">
                <div className="sd-bar h-full w-full bg-teal-700" />
              </div>
            ) : (
              <button
                type="submit"
                disabled={busy || paused}
                className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 text-lg font-semibold text-white shadow-sm transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {stage === "checking" ? "Checking…" : copy.buttonLabel}
                {stage !== "checking" && <i aria-hidden="true" className="fa-solid fa-arrow-right text-base"></i>}
              </button>
            )}
          </form>

          <p className="mt-8 text-xs text-slate-500">
            <i aria-hidden="true" className="fa-solid fa-lock mr-1.5"></i>
            Every try is logged. Opening the door keeps this browser in for {STATS_DOOR_PASS_HOURS} hours.
          </p>
        </div>
      </div>
    </div>
  );
}
