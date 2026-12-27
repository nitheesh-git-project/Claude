"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { formatClinicTime, formatClinicWeekdayDate } from "@/lib/formatDateTime";
import { STATS_DOOR_NOT_SET_UP_TEXT, formatStatsDoorWait, type StatsDoorCopy } from "@/lib/statsDoor";

// The stats page door: design 1, "Editorial" (the canvas's Login page),
// built to the canvas. One big question, one roomy field, one dark button,
// the clinic's clock large and faint in the corner on a wide screen. Every
// state says itself in the lines under the field, which are one live
// region, so a screen reader hears what a sighted person sees: empty,
// checking, wrong with the tries left, paused with a countdown, welcome,
// opening.

type Stage = "idle" | "empty" | "checking" | "wrong" | "paused" | "ok" | "opening" | "unavailable";

const FIELD_ID = "stats-door-identity";
const OPEN_AFTER_MS = 1400;
// Shared with the stats board, so the door and the page behind it agree.
const THEME_KEY = "mr-stats-theme";

const ICON = {
  logo: "M4 17c3-1 4.5-4 6-7s3-6 6-6M8 20c2.5 0 4.5-2 6-5s3-5 6-5",
  moon: "M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  arrow: "M5 12h14M13 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  cross: "M6 6l12 12M18 6L6 18",
  warn: "M12 4l9 16H3zM12 10v4M12 17.5v.5",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12M12 15a3 3 0 100-6 3 3 0 000 6",
  eyeOff:
    "M3 3l18 18M10.6 6.1A9.8 9.8 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.9M6.6 7.6A17 17 0 002 12s3.6 6 10 6a9.6 9.6 0 004.3-1M9.9 10a3 3 0 004.1 4.1",
};

function Svg({ d, size, width = 1.9, draw = false }: { d: string; size: number; width?: number; draw?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} className={draw ? "sd-draw" : undefined} />
    </svg>
  );
}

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
  const [focused, setFocused] = useState(false);
  const [show, setShow] = useState(false);
  const [dark, setDark] = useState(false);
  const openTimer = useRef<number | null>(null);

  // The clock, the pause countdown and the saved theme. Started after mount
  // so the server's render and the browser's first render agree.
  useEffect(() => {
    const first = window.setTimeout(() => {
      setNowMs(Date.now());
      try {
        setDark(window.localStorage.getItem(THEME_KEY) === "dark");
      } catch {
        // Storage refused (private mode): the door stays light.
      }
    }, 0);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tick);
      if (openTimer.current) window.clearTimeout(openTimer.current);
    };
  }, []);

  function toggleDark() {
    const next = !dark;
    setDark(next);
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // Not saved; this visit still switches.
    }
  }

  const pauseLeftSeconds = pausedUntil && nowMs ? Math.max(0, Math.ceil((pausedUntil - nowMs) / 1000)) : 0;
  // A pause ends on its own: once the countdown reaches zero the door reads
  // as idle again, without waiting for anybody to type.
  const pauseOver = stage === "paused" && pauseLeftSeconds === 0;
  const shown: Stage = pauseOver ? "idle" : stage;

  const checking = shown === "checking";
  const ok = shown === "ok" || shown === "opening";
  const paused = shown === "paused";
  const disabled = checking || ok || paused;

  function focusField() {
    document.getElementById(FIELD_ID)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (!identity.trim()) {
      setStage("empty");
      setMessage("Type your identity first.");
      setShakeKey((k) => k + 1);
      focusField();
      return;
    }
    setStage("checking");
    setMessage("");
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
      openTimer.current = window.setTimeout(() => {
        setStage("opening");
        setIdentity("");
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
      setShakeKey((k) => k + 1);
      return;
    }
    if (response.status === 403 && body.code === "wrong") {
      setStage("wrong");
      setMessage(error ?? copy.wrongText);
      setTriesLeft(typeof body.triesLeft === "number" ? body.triesLeft : null);
      setShakeKey((k) => k + 1);
      focusField();
      return;
    }
    if (response.status === 400 && body.code === "empty") {
      setStage("empty");
      setMessage(error ?? "Type your identity first.");
      setShakeKey((k) => k + 1);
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

  // One tone for the field's edge, its ring and the status line.
  const tone =
    shown === "empty" ? "warn" : shown === "wrong" || paused || shown === "unavailable" ? "err" : ok ? "ok" : focused ? "focus" : "";
  const msg = paused ? `Too many tries. Try again in ${formatStatsDoorWait(pauseLeftSeconds)}.` : pauseOver ? "" : message;
  const sub =
    shown === "wrong" && triesLeft !== null
      ? `${triesLeft === 1 ? "1 try" : `${triesLeft} tries`} left · every try is logged`
      : paused
        ? "Each try is logged in History."
        : shown === "ok"
          ? "Identity matched."
          : "";
  const crossed = shown === "wrong" || paused || shown === "unavailable";
  const shaking = shakeKey > 0 && (shown === "wrong" || shown === "empty" || paused);

  return (
    <div
      className="sd-door"
      data-theme={dark ? "dark" : "light"}
      style={{ minHeight: belowDebugBar ? "calc(100dvh - 41px)" : "100dvh" }}
    >
      {/* Two slow lights behind everything. Decoration only. */}
      <div aria-hidden="true" className="sd-blob sd-blob-a" />
      <div aria-hidden="true" className="sd-blob sd-blob-c" />

      <header className="sd-top">
        <p className="sd-brand">
          <span aria-hidden="true" className="sd-logo">
            <Svg d={ICON.logo} size={20} width={1.8} />
          </span>
          <span className="sd-brand-text">
            <span className="sd-brand-name">MoveRestore</span>
            <span className="sd-brand-sub">Stats</span>
          </span>
        </p>
        <button type="button" className="sd-icon sd-theme" onClick={toggleDark} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
          <Svg d={dark ? ICON.sun : ICON.moon} size={17} width={1.8} />
        </button>
      </header>

      {nowMs !== null && (
        <div aria-hidden="true" className="sd-clock">
          <span className="sd-clock-time">{formatClinicTime(nowMs).toUpperCase()}</span>
          <span className="sd-clock-day">{formatClinicWeekdayDate(nowMs)} · clinic time (IST)</span>
        </div>
      )}

      <main className="sd-main">
        <form method="post" onSubmit={submit} className="sd-form" noValidate aria-busy={checking}>
          <p className="sd-eyebrow">The stats door</p>
          <h1 className="sd-heading">
            {ok ? (
              <span key="welcome" className="sd-welcome">
                {copy.okText}
              </span>
            ) : (
              copy.heading
            )}
          </h1>
          {copy.helper && <p className="sd-helper">{copy.helper}</p>}

          {shown === "opening" ? (
            <div className="sd-opening">
              <div aria-hidden="true" className="sd-track">
                <div className="sd-bar" />
              </div>
              <p role="status" aria-live="polite" className="sr-only">
                Opening your stats…
              </p>
              <a className="sd-link" href="/stats">
                Go to your stats <Svg d={ICON.arrow} size={16} width={2} />
              </a>
            </div>
          ) : (
            <div className="sd-stack">
              <label htmlFor={FIELD_ID} className="sr-only">
                Your identity
              </label>
              <div key={shakeKey} className={`sd-field${shaking ? " sd-shake" : ""}`} data-tone={tone || undefined}>
                <input
                  id={FIELD_ID}
                  name="identity"
                  className="sd-input"
                  type={show ? "text" : "password"}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  autoFocus
                  value={identity}
                  maxLength={128}
                  disabled={disabled}
                  aria-invalid={shown === "wrong" || shown === "empty" || paused || undefined}
                  aria-describedby="stats-door-status"
                  placeholder="Your identity"
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  onChange={(event) => {
                    setIdentity(event.target.value);
                    if (stage === "wrong" || stage === "empty" || stage === "unavailable" || pauseOver) {
                      setStage("idle");
                      setMessage("");
                    }
                  }}
                  onKeyUp={readCapsLock}
                  onKeyDown={readCapsLock}
                />
                {checking && <span aria-hidden="true" className="sd-spin sd-field-spin" />}
                {ok && (
                  <span aria-hidden="true" className="sd-okdot">
                    <Svg d={ICON.check} size={18} width={2.4} draw />
                  </span>
                )}
                <button
                  type="button"
                  className="sd-icon sd-eye"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? "Hide what you typed" : "Show what you typed"}
                  aria-pressed={show}
                >
                  <Svg d={show ? ICON.eyeOff : ICON.eye} size={19} />
                </button>
              </div>

              <div id="stats-door-status" role="status" aria-live="polite" className="sd-status" data-tone={tone || undefined}>
                {checking && <span className="sr-only">Checking…</span>}
                {msg && (
                  <span key={`${shown}-${msg}`} className="sd-msg">
                    {ok && <Svg d={ICON.check} size={17} width={2.4} draw />}
                    {crossed && <Svg d={ICON.cross} size={15} width={2.4} />}
                    {msg}
                  </span>
                )}
                {sub && (
                  <span key={`sub-${shown}`} className="sd-sub">
                    {sub}
                  </span>
                )}
                {capsLock && !ok && (
                  <span className="sd-caps">
                    <Svg d={ICON.warn} size={13} />
                    Caps Lock is on
                  </span>
                )}
              </div>

              <button type="submit" className="sd-btn" data-state={ok ? "ok" : paused ? "paused" : undefined} disabled={disabled} aria-busy={checking}>
                {checking && <span aria-hidden="true" className="sd-spin" />}
                {ok && <Svg d={ICON.check} size={18} width={2.4} draw />}
                {checking ? "Checking…" : ok ? "Welcome in" : paused ? "Paused" : copy.buttonLabel}
                {!checking && !ok && !crossed && <Svg d={ICON.arrow} size={17} width={2} />}
              </button>
            </div>
          )}
        </form>
      </main>

      <div className="sd-foot">
        <p>
          <Svg d={ICON.lock} size={14} />
          Every try is logged · stats.moverestorephysio.com
        </p>
      </div>
    </div>
  );
}
