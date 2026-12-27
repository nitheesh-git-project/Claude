"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";

// Settings -> Booking rules -> Languages. Whatever is saved here becomes the
// language chips on /book Step 1 -- nothing in the booking UI carries its
// own list. Edits are staged locally and committed with Save (rather than
// firing a write per keystroke/removal), so a mistaken removal can be
// abandoned by navigating away.
export default function BookingLanguagesSection({
  languages,
  onSave,
}: {
  languages: string[];
  onSave: (languages: string[]) => Promise<void>;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<string[]>(languages);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty =
    draft.length !== languages.length || draft.some((l, i) => l !== languages[i]);

  function addLanguage() {
    const trimmed = input.trim();
    setSaved(false);
    if (!trimmed) return;
    if (draft.some((l) => l.toLowerCase() === trimmed.toLowerCase())) {
      setError(`"${trimmed}" is already in the list.`);
      return;
    }
    setError(null);
    setDraft((prev) => [...prev, trimmed]);
    setInput("");
  }

  function removeLanguage(language: string) {
    setSaved(false);
    setError(null);
    setDraft((prev) => prev.filter((l) => l !== language));
  }

  function handleSave() {
    setError(null);
    setSaved(false);
    // Mirrors the server's own guard -- caught here too so admin gets the
    // message without a round trip.
    if (draft.length === 0) {
      setError("Keep at least one language - booking needs something to offer.");
      return;
    }
    startTransition(async () => {
      try {
        await onSave(draft);
        setSaved(true);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div>
      <p className="text-sm font-semibold text-slate-900">Languages a patient can ask for</p>
      <p className="mt-0.5 text-sm text-slate-600">Shown when they book.</p>

      <div className="flex flex-wrap gap-2 mt-3">
        {draft.length === 0 ? (
          <p className="text-sm text-slate-500">
            No languages yet - add at least one before saving.
          </p>
        ) : (
          draft.map((language) => (
            <span
              key={language}
              className="inline-flex items-center gap-2 bg-slate-100 border border-slate-200 rounded-lg pl-3 pr-1.5 py-1.5 text-sm font-semibold text-slate-800"
            >
              {language}
              <button
                type="button"
                onClick={() => removeLanguage(language)}
                aria-label={`Remove ${language}`}
                className="size-9 rounded-md pointer-coarse:size-11 text-slate-500 hover:text-red-600 hover:bg-red-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                <i className="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
              </button>
            </span>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <input
          type="text"
          value={input}
          maxLength={40}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            // Enter adds rather than submitting anything -- this section
            // isn't inside a form, and typing a language then hitting Enter
            // is the obvious expectation.
            if (e.key === "Enter") {
              e.preventDefault();
              addLanguage();
            }
          }}
          placeholder="e.g. Hindi"
          aria-label="Add a booking language"
          className="h-11 w-44 text-sm px-3 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
        />
        <button
          type="button"
          onClick={addLanguage}
          disabled={!input.trim()}
          className="bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-800 text-sm font-semibold px-4 min-h-11 rounded-xl transition"
        >
          Add
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={isPending || !dirty}
          className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold px-4 min-h-11 rounded-xl transition"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
        {saved && !dirty && (
          <span className="text-sm text-teal-700 font-semibold">Saved.</span>
        )}
      </div>

      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </div>
  );
}
