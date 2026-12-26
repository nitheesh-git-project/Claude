"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// Speak instead of type, in the session note (owner-approved UX change, Dec
// 2026). Uses the browser's own speech recognition (Chrome, Edge, Safari on
// iPhone): free, nothing to configure, no audio kept by the app. Where the
// browser has none the button is simply not drawn. The words are appended to
// the field as text, so they are read, corrected and saved like typing.

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
};

function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => {};

export default function DictateButton({ label, onText, disabled = false }: { label: string; onText: (spoken: string) => void; disabled?: boolean }) {
  // False on the server and the first paint, then the browser's answer, so
  // the HTML and hydration agree.
  const supported = useSyncExternalStore(
    noSubscribe,
    () => recognitionCtor() !== null,
    () => false
  );
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  });

  useEffect(() => () => rec.current?.stop(), []);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-IN";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) onTextRef.current(result[0].transcript);
      }
    };
    r.onerror = (e) => {
      setProblem(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Allow the microphone to dictate." : "Dictation stopped. Tap the mic to carry on.");
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setProblem(null);
    try {
      r.start();
      setListening(true);
    } catch {
      setProblem("Dictation could not start. Tap the mic to try again.");
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? `Stop dictating ${label}` : `Dictate ${label}`}
        data-testid="dictate-button"
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition disabled:opacity-60 ${
          listening ? "border-red-300 bg-red-50 text-red-700" : "border-slate-300 bg-white text-slate-700 hover:border-teal-400"
        }`}
      >
        <i aria-hidden className={`fa-solid ${listening ? "fa-stop" : "fa-microphone"} text-[11px]`} />
        {listening ? "Stop" : "Speak"}
      </button>
      {problem && (
        <span role="status" className="text-xs text-slate-600">
          {problem}
        </span>
      )}
    </span>
  );
}
