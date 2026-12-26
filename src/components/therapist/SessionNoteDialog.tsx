"use client";

import { lockPageScroll } from "@/lib/pageScrollLock";
import { homeExerciseInitialValue } from "@/lib/exercisePlan";
import { fillEmptyOnly, type FinishProgress } from "@/lib/finishFromRun";
import { revealField } from "@/lib/revealField";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useToast } from "@/lib/toast";
import { debugNowHeaders } from "@/lib/debugNow";
import { MAX_COURSE_SESSIONS, MIN_COURSE_SESSIONS } from "@/lib/carePlans";
import { useRouter } from "@/lib/useRouter";
import { recordFinishedSession } from "@/lib/sessionChangeSignal";
import { AnimatePresence, motion } from "motion/react";
import {
  SESSION_NOTE_FIELDS,
  type SessionNoteField,
  SESSION_NOTE_FIELD_MAX_CHARS,
  SESSION_NOTE_FREE_TEXT_MAX_CHARS,
  missingRequiredNoteFields,
  draftIsNewer,
  noteDraftKey,
  noteVersion,
  parseNoteDraft,
  type SessionNoteData,
  type SessionNoteRow,
} from "@/lib/sessionNotes";
import CarePlanFields, {
  type CarePlanDraft,
  type RecommendableOption,
} from "@/components/therapist/CarePlanFields";
import SessionExamStep, { type SessionExamState } from "@/components/therapist/SessionExamStep";
import { sessionExamMissingMessage } from "@/lib/sessionCompletion";
import {
  SESSION_SUMMARY_FIELDS,
  SESSION_SUMMARY_MAX_CHARS,
  sameSummaryText,
  summaryTextOf,
  validateSessionSummary,
  type SessionSummaryText,
  type SummaryForDialog,
} from "@/lib/sessionSummary";
import { forgetDraft } from "@/lib/textDrafts";
import type { CarryForward } from "@/lib/noteCarryForward";
import { appendDictation } from "@/lib/dictation";
import DictateButton from "@/components/therapist/DictateButton";

/** How long one save may take before it is treated as lost. A phone on a
 *  weak signal can otherwise sit on "Saving the note..." with no answer. */
const SAVE_TIMEOUT_MS = 20_000;

type PostAnswer = { ok: true; body: Record<string, unknown> } | { ok: false; offline: boolean; error: string | null };

/**
 * One save, answered rather than thrown. A dropped connection used to throw
 * out of the save's transition, which React hands to the error page - the
 * "page didn't load" screen with the note still unsaved. Here it is a
 * sentence instead, the words stay on screen (and on the device), and the
 * same button tries again.
 */
async function postNote(url: string, payload: Record<string, unknown>, headers: Record<string, string> = {}): Promise<PostAnswer> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(SAVE_TIMEOUT_MS) : undefined,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, offline: false, error: typeof body.error === "string" ? body.error : null };
    return { ok: true, body };
  } catch {
    return { ok: false, offline: true, error: null };
  }
}

const OFFLINE_WORDS = "We couldn't reach the server - your words are kept on this device. Check the connection and tap the button again.";

/**
 * The post-session note, written in a pop-up straight after a session
 * rather than on a page of its own.
 *
 * Same reasoning as the patient's intake wizard: a therapist writing this
 * is between patients, often on a phone, and a form they have to navigate
 * to is a form that gets skipped. This opens on top of whatever they were
 * looking at and closes back to it.
 *
 * Unlike the intake wizard it is one screen, not one question per screen:
 * the writer here is a clinician filling in familiar fields, not a patient
 * being interviewed, and paging six fields would slow an expert down.
 */
export default function SessionNoteDialog({
  appointmentId,
  patientName,
  sessionLabel,
  existing,
  locked,
  hoursLeft,
  patientId,
  sessionCompleted,
  recommendable,
  recommendationCategoryId = null,
  recommendationNeedsApproval,
  recommendationAwaitingClinic,
  summary,
  homeExercisePrefill = null,
  completeOnSave = false,
  sessionStartIso = null,
  prefill,
  carryForward = null,
  onProgress,
  onClose,
  inline = false,
}: {
  appointmentId: string;
  patientName: string;
  patientId: string;
  /** Whether this session has actually been marked complete. A plan is
   *  written after seeing someone, so the recommend section only appears
   *  once it has -- and the submit route re-checks, which is the real
   *  enforcement. */
  sessionCompleted: boolean;
  /** The programmes admin has cleared for recommendation. Empty means the
   *  section stays hidden rather than showing an empty picker. */
  recommendable: RecommendableOption[];
  /** The session's own condition, which the recommendation starts on. */
  recommendationCategoryId?: string | null;
  recommendationNeedsApproval: boolean;
  recommendationAwaitingClinic: boolean;
  /** The patient's summary of this session -- the one part of this dialog
   *  the patient reads. Its own record (session_summaries), never part of
   *  the note. */
  summary: SummaryForDialog;
  /** The patient's active Home exercises as one line, for a NEW note's empty
   *  home-exercise field only (never over text already there). */
  homeExercisePrefill?: string | null;
  /** When the session was, for the dialog's own subtitle. */
  sessionLabel: string;
  existing: SessionNoteRow | null;
  /** Past its 24-hour edit window -- decided server-side (see
   *  SessionNoteButton) so it cannot disagree with the submit route. */
  locked: boolean;
  hoursLeft: number | null;
  /** Opened from Done: saving the note also finishes the session, and the
   *  condition type's exam (Pain Map or neurological examination) must be
   *  recorded first. The route enforces both. */
  completeOnSave?: boolean;
  /** The session's start, for "updated during this session". */
  sessionStartIso?: string | null;
  /** Words to start from (the end of a guided check): written only into
   *  fields that are blank, never over the physiotherapist's own text, and the
   *  summary only when none was shared yet (fillEmptyOnly). */
  prefill?: { note?: Partial<Record<string, string | null>>; summary?: Partial<SessionSummaryText> };
  /** What the patient's last note carries into a new one (noteCarryForward.ts),
   *  offered as one button on a new note; blank fields only. */
  carryForward?: CarryForward | null;
  /** What has been saved so far: the note, the summary, the session closed. */
  onProgress?: (progress: FinishProgress) => void;
  onClose: () => void;
  /** Drawn in the page rather than over it (the guided check's one wrap-up
   *  form, T8): no backdrop, no close button, no Cancel, no focus trap. The
   *  same fields, the same three saves in the same order. */
  inline?: boolean;
}) {
  const { show } = useToast();
  // The draft this device kept as the note was typed (a save that failed on a
  // weak signal, a reload, a tab the phone threw away). Read once, on open,
  // and offered only when it is newer than the saved note and differs from it.
  const [restored] = useState(() => {
    if (locked || typeof window === "undefined") return null;
    try {
      const draft = parseNoteDraft(window.localStorage.getItem(noteDraftKey(appointmentId)), Date.now());
      if (!draft) return null;
      const savedData: SessionNoteData = { ...(existing?.data ?? {}) };
      const newer = draftIsNewer(draft, {
        versionMs: existing ? Date.parse(noteVersion(existing)) : null,
        data: savedData,
        freeText: existing?.free_text ?? "",
        summary: summary.row ? summaryTextOf(summary.row) : { whatWeDid: null, beforeNextTime: null },
      });
      return newer ? draft : null;
    } catch {
      return null;
    }
  });
  const [values, setValues] = useState<SessionNoteData>(() => {
    const initial: SessionNoteData = {};
    for (const f of SESSION_NOTE_FIELDS) initial[f.key] = existing?.data?.[f.key] ?? "";
    initial.home_exercise = homeExerciseInitialValue({ existingText: initial.home_exercise, isNewNote: !existing, prefill: homeExercisePrefill });
    if (restored) return { ...initial, ...restored.values };
    return prefill?.note && !locked ? fillEmptyOnly(initial, prefill.note) : initial;
  });
  const [freeText, setFreeText] = useState(restored?.freeText ?? existing?.free_text ?? "");
  const [carried, setCarried] = useState(false);
  // Both decided as the form opens, so a field never moves while it is typed in.
  const [watchShown] = useState(() => !!(values.red_flags ?? "").trim());
  const [moreOpen, setMoreOpen] = useState(
    () => (!!existing || !!restored) && (!!freeText.trim() || SESSION_NOTE_FIELDS.some((f) => !f.required && f.key !== "red_flags" && !!(values[f.key] ?? "").trim()))
  );
  const offerCarry = !existing && !locked && !carried && !!carryForward;
  // The version the next save is made against. It moves on with every save
  // that lands, so a second save (the summary failed, the session did not
  // close, a tap after a lost answer) is not refused as "another window".
  const baseVersion = useRef<string | null>(existing ? noteVersion(existing) : null);
  // Set after a save confirms, so the autosave below does not write back the
  // draft that was just cleared.
  const draftCleared = useRef(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(restored?.savedAt ?? null);
  // The patient's half. Locked with the note, or on its own window -- and
  // never offered at all when the read behind it failed, since a blank box
  // over a summary that exists would invite the therapist to overwrite it.
  const savedSummary: SessionSummaryText | null = summary.row ? summaryTextOf(summary.row) : null;
  const [summaryValues, setSummaryValues] = useState<SessionSummaryText>(() =>
    (restored && !locked && !summary.loadFailed && summary.editable !== false
      ? { whatWeDid: restored.summary.whatWeDid, beforeNextTime: restored.summary.beforeNextTime }
      : null) ??
    savedSummary ??
    (prefill?.summary && !locked && !summary.loadFailed
      ? fillEmptyOnly<SessionSummaryText>({ whatWeDid: null, beforeNextTime: null }, prefill.summary)
      : { whatWeDid: null, beforeNextTime: null })
  );
  const summaryLocked = locked || summary.loadFailed || !summary.editable;
  const firstName = patientName.split(" ")[0] || "the patient";
  // The plan is optional and lives beside the note rather than after it:
  // the therapist is already here, having just written what happened, and
  // "what should happen next" is the same thought. A separate screen for it
  // is a screen that gets skipped.
  const [plan, setPlan] = useState<CarePlanDraft | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  // This condition type's examination for this session (the Pain Map or
  // the neurological chart; nothing for paediatrics) -- what Done requires.
  const [exam, setExam] = useState<SessionExamState>({ kind: null, recorded: false });
  const onExamStateChange = useCallback((state: SessionExamState) => setExam(state), []);
  const canRecommend = sessionCompleted || completeOnSave;
  const [isPending, startTransition] = useTransition();
  // Which of the saves is running, so the button says so. A note, its
  // summary, closing the session and the recommendation are separate calls
  // made one after another, and a bare "Saving..." for all of them read as
  // stuck.
  const [stage, setStage] = useState<"note" | "summary" | "finish" | "plan" | null>(null);
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  // Held in a ref so `close` is stable and the open/close effect below runs
  // once per mount. Keyed on `onClose`, it re-ran whenever the parent
  // re-rendered with a fresh inline handler, and its cleanup moved focus
  // back to the opener -- out of a field mid-typing, so only one letter
  // landed at a time. Same pattern as `useDialogChrome`.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const close = useCallback(() => onCloseRef.current(), []);

  // A written note is not thrown away by a stray tap: Cancel, the cross, the
  // backdrop and Escape all ask first when anything differs from how the
  // dialog opened (prefilled words included - they are the starting point).
  const [opened, setOpened] = useState(() => JSON.stringify({ values, freeText, summaryValues }));
  // The note has reached the server (the save succeeded, a later step may not
  // have). Closing then must not say "nothing is saved".
  const [noteSaved, setNoteSaved] = useState(false);
  const dirty = !locked && (plan !== null || JSON.stringify({ values, freeText, summaryValues }) !== opened);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  // Kept on this device as it is typed: a short pause after the last
  // keystroke writes the whole draft locally. Nothing leaves the device until
  // Save, so a weak signal never costs a word and never makes a half note.
  useEffect(() => {
    if (locked || !dirty) return;
    draftCleared.current = false;
    const timer = window.setTimeout(() => {
      if (draftCleared.current) return;
      const at = Date.now();
      try {
        window.localStorage.setItem(
          noteDraftKey(appointmentId),
          JSON.stringify({ savedAt: at, values, freeText, summary: summaryValues })
        );
        setDraftSavedAt(at);
      } catch {
        // Storage full or refused (private mode): the words are still on
        // screen; only the safety net is missing.
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [appointmentId, locked, dirty, values, freeText, summaryValues]);

  function clearDraft() {
    draftCleared.current = true;
    setDraftSavedAt(null);
    try {
      window.localStorage.removeItem(noteDraftKey(appointmentId));
    } catch {
      // Nothing to clear.
    }
    forgetDraft(`care-plan:${appointmentId}:rationale`);
    forgetDraft(`care-plan:${appointmentId}:instructions`);
  }

  function requestClose() {
    if (isPending) return;
    if (dirty && !confirmingDiscard) {
      setConfirmingDiscard(true);
      return;
    }
    close();
  }
  // Escape reads the latest of it (the key handler below is set up once).
  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });

  useEffect(() => {
    if (inline) return;
    lastFocused.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const unlockPageScroll = lockPageScroll();
    return () => {
      document.removeEventListener("keydown", onKey);
      unlockPageScroll();
      lastFocused.current?.focus?.();
    };
  }, [close, inline]);

  function showError(message: string, field?: string) {
    setError(message);
    // The banner, or the first field it names, scrolled into view and focused.
    requestAnimationFrame(() => {
      if (!field || !revealField(`note-${field}`)) revealField(document.querySelector<HTMLElement>("[data-session-note-error]"));
    });
  }

  function handleSubmit() {
    setConfirmingDiscard(false);
    setError(null);
    const missingKeys = missingRequiredNoteFields(values);
    if (missingKeys.length > 0) {
      setMissing(new Set(missingKeys));
      showError("Fill in what you treated, how they responded, and the plan for next time.", missingKeys[0]);
      return;
    }
    // Checked before anything is saved: a bad count found after the note
    // (and the session) went through would leave a half-done finish.
    if (
      plan &&
      (!Number.isInteger(plan.sessionCount) ||
        plan.sessionCount < MIN_COURSE_SESSIONS ||
        plan.sessionCount > MAX_COURSE_SESSIONS)
    ) {
      showError(`Recommend between ${MIN_COURSE_SESSIONS} and ${MAX_COURSE_SESSIONS} sessions, or remove the recommendation.`);
      return;
    }
    // The summary is checked before the note is saved, for the same reason
    // as the plan: a refusal found halfway through would leave half a save.
    const summaryCheck = validateSessionSummary(summaryValues);
    if (!summaryLocked) {
      if (!summaryCheck.ok) {
        showError(summaryCheck.error);
        return;
      }
      if (savedSummary && summaryCheck.empty) {
        showError(`${firstName} may already have read the summary, so it can be corrected but not removed.`);
        return;
      }
    }
    const summaryToSend =
      !summaryLocked &&
      summaryCheck.ok &&
      !summaryCheck.empty &&
      !(savedSummary && sameSummaryText(savedSummary, summaryCheck.value))
        ? summaryCheck.value
        : null;
    if (completeOnSave && !exam.recorded) {
      showError(
        exam.kind
          ? sessionExamMissingMessage(exam.kind)
          : "Checking which examination this session needs - try again in a moment."
      );
      return;
    }
    setMissing(new Set());
    startTransition(async () => {
      setStage("note");
      // The debug bar's clock, which the route's "has it started" gate
      // reads while the bar is on -- the same clock Done was judged by.
      const res = await postNote(
        "/api/therapist/session-notes/submit",
        {
          appointmentId,
          data: values,
          freeText,
          // The version this editor last saw, so a save over a newer edit
          // from another window is refused rather than silently erasing it.
          baseUpdatedAt: baseVersion.current,
        },
        debugNowHeaders()
      );
      if (!res.ok) {
        setStage(null);
        showError(res.offline ? OFFLINE_WORDS : res.error ?? "Could not save the note. Please try again.");
        return;
      }
      if (typeof res.body.version === "string") baseVersion.current = res.body.version;
      setNoteSaved(true);
      // What is on screen is now what is saved, so only edits after this count.
      setOpened(JSON.stringify({ values, freeText, summaryValues }));
      onProgress?.({ noteSaved: true, summarySaved: false, sessionClosed: false });

      // Finishing: the note is saved, so the session can close now. A refusal
      // here leaves the note safely stored and says why the session is still
      // open -- the route is what binds (note + this condition type's exam +
      // the clock).
      // The patient's summary, before the session closes: a refusal here
      // leaves the note stored and the session still open, so trying again
      // repeats nothing that already happened.
      if (summaryToSend) {
        setStage("summary");
        const summaryRes = await postNote(
          "/api/therapist/session-summary/submit",
          {
            appointmentId,
            whatWeDid: summaryToSend.whatWeDid,
            beforeNextTime: summaryToSend.beforeNextTime,
            baseUpdatedAt: summary.row ? summary.row.updated_at ?? summary.row.created_at : null,
          },
          debugNowHeaders()
        );
        if (!summaryRes.ok) {
          setStage(null);
          showError(
            `Your note was saved, but the summary for ${firstName} wasn't: ${
              summaryRes.offline ? "we couldn't reach the server. Tap the button again." : summaryRes.error ?? "please try again."
            }${completeOnSave ? " The session is still open." : ""}`
          );
          router.refresh();
          return;
        }
        onProgress?.({ noteSaved: true, summarySaved: true, sessionClosed: false });
      }

      if (completeOnSave) {
        setStage("finish");
        const doneRes = await postNote("/api/appointments/complete-session", { appointmentId }, debugNowHeaders());
        if (!doneRes.ok) {
          setStage(null);
          showError(
            `Your note was saved, but the session isn't finished yet: ${
              doneRes.offline ? "we couldn't reach the server. Tap the button again." : doneRes.error ?? "please try again."
            }`
          );
          router.refresh();
          return;
        }
        recordFinishedSession(appointmentId);
        onProgress?.({ noteSaved: true, summarySaved: !!summaryToSend || !!savedSummary, sessionClosed: true });
      }

      // The plan is submitted after the note, and its failure is reported
      // separately: the note is already saved by this point, and telling a
      // therapist their note failed because the recommendation did would
      // send them back to rewrite work that is safely stored.
      // Whether the patient can already see the recommendation: with review
      // on it waits for the clinic, unless it was fast-tracked
      // (carePlanFastTrack.ts). Said, so the therapist knows which.
      let planPublished = false;
      if (plan) {
        setStage("plan");
        const planRes = await postNote("/api/therapist/care-plan/submit", {
          patientId,
          appointmentId,
          categoryId: plan.categoryId,
          sessionCount: plan.sessionCount,
          handsOnRequired: plan.handsOnRequired,
          frequencyPerWeek: plan.frequencyPerWeek,
          clinicalRationale: plan.clinicalRationale,
          instructions: plan.instructions,
        });
        if (!planRes.ok) {
          setStage(null);
          clearDraft();
          setPlanError(
            planRes.offline
              ? "Your note was saved, but we couldn't reach the server to send the recommendation. Tap the button again."
              : planRes.error ?? "Your note was saved, but the recommendation could not be sent."
          );
          router.refresh();
          return;
        }
        planPublished = planRes.body.published === true;
      }
      const planSent = planPublished
        ? "your recommendation is with the patient"
        : "your recommendation is with the clinic to approve";

      // The plan half, when there was one, is named separately -- a
      // clinician who wrote both wants to know both landed.
      const shared = summaryToSend ? ` ${firstName} can read your summary.` : "";
      show(
        (completeOnSave
          ? plan
            ? `Session finished, note saved and ${planSent}.`
            : "Session finished and note saved. Rate it below."
          : plan
            ? `Note saved and ${planSent}.`
            : "Session note saved.") + shared
      );
      setStage(null);
      clearDraft();
      router.refresh();
      onClose();
    });
  }

  // Folded: every optional field, except "Anything to watch" when something is
  // already in it - a caution is never behind a fold.
  const inFold = (key: string) => SESSION_NOTE_FIELDS.some((f) => f.key === key && !f.required) && !(key === "red_flags" && watchShown);
  const foldNames = [...SESSION_NOTE_FIELDS.filter((f) => inFold(f.key)).map((f) => f.shortLabel), "Anything else"];
  const foldFilled = [
    ...SESSION_NOTE_FIELDS.filter((f) => inFold(f.key) && (values[f.key] ?? "").trim()).map((f) => f.shortLabel),
    ...(freeText.trim() ? ["Anything else"] : []),
  ];

  function noteField(field: SessionNoteField) {
    const isMissing = missing.has(field.key);
    const inputClass = `w-full rounded-xl border p-3 text-sm focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 ${
      isMissing ? "border-red-400" : "border-slate-300 focus:border-teal-500"
    }`;
    return (
      <div key={field.key}>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <label htmlFor={`note-${field.key}`} className="block text-sm font-bold text-slate-800">
            {field.label}
            {field.required && <span className="text-red-500"> *</span>}
          </label>
          {field.type === "textarea" && !locked && (
            <DictateButton
              label={field.shortLabel ?? field.label}
              onText={(spoken) => setValues((v) => ({ ...v, [field.key]: appendDictation(v[field.key] ?? "", spoken).slice(0, SESSION_NOTE_FIELD_MAX_CHARS) }))}
            />
          )}
        </div>
        {inline && field.key === "treated" && !!prefill?.note?.treated && values.treated === prefill.note.treated && (
          <p data-testid="note-from-check" className="mt-0.5 text-[13px] text-slate-600">
            Filled in from the check. Change anything you like.
          </p>
        )}
        {/* At the end of a guided check the form is worked through between two
            calls: the reasons for each field are left to the session card. */}
        {!inline && field.help && <p className="mt-0.5 text-[13px] leading-relaxed text-slate-600">{field.help}</p>}
        <div className="mt-2">
          {field.type === "select" ? (
            <div id={`note-${field.key}`} role="group" aria-label={field.label} className="flex flex-wrap gap-2">
              {(field.options ?? []).map((option) => {
                const selected = values[field.key] === option;
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={locked}
                    aria-pressed={selected}
                    onClick={() => setValues((v) => ({ ...v, [field.key]: option }))}
                    className={`min-h-[44px] rounded-xl px-3.5 py-2 text-sm font-semibold transition disabled:opacity-60 ${
                      selected
                        ? "bg-teal-700 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          ) : field.type === "textarea" ? (
            <textarea
              id={`note-${field.key}`}
              value={values[field.key]}
              maxLength={SESSION_NOTE_FIELD_MAX_CHARS}
              placeholder={field.placeholder}
              disabled={locked}
              rows={3}
              onChange={(e) => setValues((v) => ({ ...v, [field.key]: e.target.value }))}
              className={`field-sizing-content max-h-80 min-h-[86px] ${inputClass}`}
            />
          ) : (
            <input
              id={`note-${field.key}`}
              type="text"
              value={values[field.key]}
              maxLength={SESSION_NOTE_FIELD_MAX_CHARS}
              placeholder={field.placeholder}
              disabled={locked}
              onChange={(e) => setValues((v) => ({ ...v, [field.key]: e.target.value }))}
              className={inputClass}
            />
          )}
        </div>
      </div>
    );
  }

  const body = (
    <>
          <div className="border-b border-slate-100 px-6 pt-5 pb-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-700">
                  {inline ? "Wrap up" : completeOnSave ? "Finish session · write the note" : "Session note · clinician only"}
                </p>
                <h2 id="session-note-title" className="font-display text-lg font-bold text-slate-800">
                  {patientName}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">{sessionLabel}</p>
              </div>
              {!inline && (
              <button
                type="button"
                onClick={requestClose}
                aria-label="Close"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl leading-none text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                &times;
              </button>
              )}
            </div>
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[13px] leading-relaxed text-slate-600">
              <i aria-hidden className="fa-solid fa-lock mt-0.5 text-[10px] text-slate-500" />
              <span>
                {inline
                  ? `Only you and the clinic read this note. ${firstName} reads only the part marked Shared with the patient.`
                  : "Only you and the clinic can read the note. The patient never sees it - write it the way you would for a colleague covering your next session. The one part they read is marked Shared with the patient, below."}
              </span>
            </p>
            {existing && !locked && hoursLeft !== null && (
              <p className="mt-2 text-[11px] font-semibold text-amber-600">
                Editable for another {hoursLeft} hour{hoursLeft === 1 ? "" : "s"}, then it locks.
              </p>
            )}
            {locked && (
              <p className="mt-2 text-[11px] font-semibold text-slate-500">
                This note is locked - it was written more than 24 hours ago.
              </p>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {!locked && (
              <SessionExamStep
                patientId={patientId}
                patientName={patientName}
                sessionStartIso={sessionStartIso}
                required={completeOnSave}
                onStateChange={onExamStateChange}
                // At the end of a guided check the pain step has usually just
                // recorded it: one line saying so, not the whole map again.
                compactWhenRecorded={inline}
              />
            )}

            {offerCarry && (
              <button
                type="button"
                data-testid="note-carry-forward"
                onClick={() => {
                  setValues((v) => fillEmptyOnly(v, carryForward ?? {}));
                  setCarried(true);
                  setMoreOpen(true);
                }}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 text-left text-sm font-semibold text-teal-800 transition hover:border-teal-400"
              >
                <i aria-hidden className="fa-solid fa-copy text-xs" />
                Start from last session&apos;s note
                <span className="ml-auto text-xs font-normal text-teal-700">Fills only empty boxes</span>
              </button>
            )}

            {SESSION_NOTE_FIELDS.filter((f) => !inFold(f.key)).map(noteField)}

            {/* What a note can do without, folded: what is already in it is
                named, so nothing prefilled goes in unseen. */}
            <details
              data-testid="note-more"
              open={moreOpen}
              onToggle={(e) => setMoreOpen(e.currentTarget.open)}
              className="group rounded-xl border border-slate-200 px-3.5"
            >
              <summary className="flex min-h-[48px] cursor-pointer items-center justify-between gap-2 py-2 text-sm font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
                <span className="min-w-0">
                  More for the note <span className="font-normal text-slate-600">(optional)</span>
                  <span className="block text-[13px] font-normal text-slate-600">
                    {foldFilled.length > 0 ? `Filled in: ${foldFilled.join(", ")}` : foldNames.join(", ")}
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-slate-600 group-open:rotate-180">▾</span>
              </summary>
              <div className="space-y-4 pb-3.5 pt-1">
                {SESSION_NOTE_FIELDS.filter((f) => inFold(f.key)).map(noteField)}
                <div>
                  <label htmlFor="note-free" className="block text-sm font-bold text-slate-800">
                    Anything else
                  </label>
                  <p className="mt-0.5 text-[13px] text-slate-600">
                    Free text, for whatever the fields above don&apos;t cover.
                  </p>
                  <textarea
                    id="note-free"
                    value={freeText}
                    maxLength={SESSION_NOTE_FREE_TEXT_MAX_CHARS}
                    disabled={locked}
                    rows={3}
                    onChange={(e) => setFreeText(e.target.value)}
                    className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-teal-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>
            </details>

            <PatientSummaryFields
              firstName={firstName}
              values={summaryValues}
              onChange={setSummaryValues}
              locked={summaryLocked}
              loadFailed={summary.loadFailed}
              hasSaved={!!savedSummary}
              recommending={!!plan}
            />

            {!locked && canRecommend && recommendable.length > 0 && (
              <CarePlanFields
                options={recommendable}
                defaultCategoryId={recommendationCategoryId}
                needsApproval={recommendationNeedsApproval}
                awaitingClinic={recommendationAwaitingClinic}
                draftKey={`care-plan:${appointmentId}`}
                value={plan}
                onChange={(next) => {
                  setPlan(next);
                  setPlanError(null);
                }}
              />
            )}

            {error && (
              <p role="alert" data-form-error data-session-note-error className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                {error}
              </p>
            )}
            {planError && (
              <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                {planError}
              </p>
            )}
          </div>

          {confirmingDiscard ? (
            <div role="alertdialog" aria-label="Discard this note?" data-testid="note-discard-confirm" className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <p className="mr-auto text-sm font-semibold text-slate-800">
                {noteSaved
                  ? "Your note is saved. Close without sending what is left (the summary, the recommendation or finishing the session)?"
                  : "Discard what you have written? Nothing is saved."}
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmingDiscard(false)}
                className="min-h-[44px] rounded-xl px-4 text-sm font-semibold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                Keep writing
              </button>
              <button
                type="button"
                onClick={() => {
                  // Thrown away on purpose: the copy kept on this device goes too.
                  clearDraft();
                  close();
                }}
                className="min-h-[44px] rounded-xl border border-red-200 px-4 text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                {noteSaved ? "Close" : "Discard"}
              </button>
            </div>
          ) : (
          <>
          {!locked && draftSavedAt !== null && (
            <p data-testid="note-draft-kept" role="status" className="border-t border-slate-100 px-6 pt-3 text-xs font-semibold text-slate-600">
              <i aria-hidden="true" className="fa-solid fa-cloud-arrow-down mr-1.5 text-teal-700" />
              {restored && draftSavedAt === restored.savedAt
                ? "We brought back what you typed earlier on this device. Save to send it."
                : "Kept on this device as you type. Save sends it."}
            </p>
          )}
          <div className={`flex items-center gap-3 border-t border-slate-100 px-6 py-4 ${inline ? "justify-end" : "justify-between"}`}>
            {!inline && (
            <button
              type="button"
              onClick={requestClose}
              className="min-h-[44px] text-sm font-semibold text-slate-600 transition hover:text-slate-800"
            >
              {locked ? "Close" : "Cancel"}
            </button>
            )}
            {!locked && (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isPending}
                className="min-h-[44px] rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
              >
                {isPending
                  ? stage === "summary"
                    ? "Sending the summary..."
                    : stage === "finish"
                      ? "Finishing the session..."
                      : stage === "plan"
                        ? "Sending your recommendation..."
                        : "Saving your note..."
                  : completeOnSave
                    ? plan
                      ? "Save, finish & recommend"
                      : inline
                        ? "Save and close session"
                        : "Save note & finish session"
                    : plan
                    ? "Save note & recommend"
                    : existing
                      ? "Save changes"
                      : "Save note"}
              </button>
            )}
          </div>
          </>
          )}
    </>
  );

  if (inline) {
    return (
      <section
        aria-labelledby="session-note-title"
        data-testid="wrap-up-form"
        className="flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white"
      >
        {body}
      </section>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        onClick={requestClose}
      >
        <motion.div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="session-note-title"
          initial={{ opacity: 0, y: 40, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.25 }}
          onClick={(e) => e.stopPropagation()}
          className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl outline-none sm:max-h-[88vh] sm:rounded-2xl"
        >
          {body}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * The patient's half of the dialog: what we did, and what to do before
 * next time, in the patient's words. Drawn as its own band -- teal, with an
 * eye rather than the lock -- so a therapist can never be unsure which of
 * the boxes on this screen the patient will read.
 */
function PatientSummaryFields({
  firstName,
  values,
  onChange,
  locked,
  loadFailed,
  hasSaved,
  recommending,
}: {
  firstName: string;
  values: SessionSummaryText;
  onChange: (next: SessionSummaryText) => void;
  locked: boolean;
  loadFailed: boolean;
  hasSaved: boolean;
  recommending: boolean;
}) {
  return (
    <section
      aria-labelledby="patient-summary-heading"
      className="rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-4"
    >
      <p
        id="patient-summary-heading"
        className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-teal-800"
      >
        <i aria-hidden className="fa-solid fa-eye text-[10px]" />
        Shared with the patient
      </p>
      <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
        {`Optional. ${firstName} reads this on their session card, with your name and the date - plain words, no clinical shorthand. Nothing else in this dialog reaches them.`}
      </p>
      {recommending && (
        <p className="mt-2 text-[13px] leading-relaxed text-teal-800">
          Your recommendation reaches them on its own, with its instructions - no need to repeat it here.
        </p>
      )}
      {loadFailed ? (
        <p role="status" className="mt-3 text-xs font-semibold text-amber-700">
          {`We couldn't load this session's summary just now, so it is left as it is. Close this and reopen it to write one for ${firstName}.`}
        </p>
      ) : locked && !hasSaved ? (
        <p className="mt-3 text-xs text-slate-500">{`No summary was shared with ${firstName} for this session.`}</p>
      ) : (
        <div className="mt-3 space-y-3">
          {locked && hasSaved && (
            <p className="text-[11px] font-semibold text-slate-500">
              This summary is locked - it was written more than 24 hours ago.
            </p>
          )}
          {SESSION_SUMMARY_FIELDS.map((field) => {
            const value = values[field.bodyKey] ?? "";
            return (
              <div key={field.key}>
                <label htmlFor={`summary-${field.key}`} className="block text-sm font-bold text-slate-800">
                  {field.label}
                </label>
                <textarea
                  id={`summary-${field.key}`}
                  value={value}
                  placeholder={field.placeholder}
                  disabled={locked}
                  rows={2}
                  maxLength={SESSION_SUMMARY_MAX_CHARS}
                  onChange={(e) => onChange({ ...values, [field.bodyKey]: e.target.value })}
                  className="mt-1.5 field-sizing-content max-h-80 min-h-[66px] w-full rounded-xl border border-teal-200 bg-white p-3 text-sm focus:border-teal-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                />
                <p className="mt-0.5 text-right text-[10px] text-slate-500">
                  {value.length}/{SESSION_SUMMARY_MAX_CHARS}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
