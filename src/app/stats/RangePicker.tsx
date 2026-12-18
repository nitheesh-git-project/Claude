"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  BENTO_PICKER_PRESETS,
  bentoDayPreset,
  bentoFilterPreviousBounds,
  bentoFiltersLabel,
  customRangeLimits,
  type BentoFilters,
  type BentoRangeKey,
} from "@/lib/statsBento";
import {
  DAY_END_TIME,
  DAY_START_TIME,
  addMonths,
  dayName,
  dayShort,
  draftFromFilters,
  draftParams,
  draftProblem,
  draftSummary,
  monthCells,
  monthOf,
  monthTitle,
  parseTimeKey,
  pickDay,
  shiftDay,
  type RangeDraft,
} from "@/lib/statsRangePicker";
import { useDialogChrome } from "@/lib/useDialogChrome";

// The one time range button for every widget, as the chosen design (Option 2:
// quick ranges in a rail, two months beside them). A quick range applies at
// once; a stretch of one's own is picked on the calendar or typed into the
// day and time fields, then applied. Everything is IST, inside the last 90
// days, and checked by the same reading the server makes of the address.

const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const WEEK_ALOUD = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type RangeChoice = { range: Exclude<BentoRangeKey, "custom"> } | { range: "custom"; from: string; to: string };

type Props = {
  filters: BentoFilters;
  nowMs: number;
  onPick: (choice: RangeChoice) => void;
};

export default function RangePicker({ filters, nowMs, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const label = bentoFiltersLabel(filters);
  return (
    <>
      <button
        type="button"
        className="bx-pillbtn bx-rangebtn"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="stats-range"
      >
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
        <span className="bx-srnote">Time range: </span>
        <span className="bx-rangebtn-text">{label}</span>
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <RangePanel
          filters={filters}
          nowMs={nowMs}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            setOpen(false);
            onPick(c);
          }}
        />
      )}
    </>
  );
}

function RangePanel({ filters, nowMs, onClose, onPick }: Props & { onClose: () => void }) {
  const headId = useId();
  const { panelRef, dialogProps } = useDialogChrome({ onClose, labelledBy: headId });
  const limits = customRangeLimits(nowMs);
  const [mode, setMode] = useState<"preset" | "custom">(filters.range === "custom" ? "custom" : "preset");
  const [draft, setDraft] = useState<RangeDraft>(() => draftFromFilters(filters, nowMs));
  // The right-hand month: the picked end, or today; the left one is the month before.
  const [view, setView] = useState(() => monthOf(draft.untilNow || !draft.endDay ? limits.max : draft.endDay));
  const [focusDay, setFocusDay] = useState(draft.startDay || limits.max);
  const grid = useRef<HTMLDivElement>(null);

  // Beside the button the panel fits the screen below it, scrolling inside
  // when the window is short (the page behind is held still while it is open).
  // A phone shows it as a sheet from the bottom instead, sized by its CSS.
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || window.matchMedia("(max-width: 639px)").matches) return;
    const top = el.getBoundingClientRect().top;
    if (top > window.innerHeight * 0.55) el.scrollIntoView({ block: "nearest" });
    const room = window.innerHeight - el.getBoundingClientRect().top - 16;
    el.style.maxHeight = `${Math.max(320, room)}px`;
  }, [panelRef]);
  // Open on the range in force, after the dialog has placed focus inside.
  useLayoutEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        const on = panelRef.current?.querySelector<HTMLElement>('.bx-rp-rail [aria-pressed="true"]');
        on?.focus();
        // In the phone's row of chips, bring the one in force into view.
        on?.scrollIntoView({ block: "nearest", inline: "center" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [panelRef]);

  const months = [addMonths(view, -1), view];
  const minMonth = monthOf(limits.min);
  const maxMonth = monthOf(limits.max);
  // Back as far as the month the 90 days start in (a narrow panel shows only the right-hand month).
  const canBack = view.year * 12 + view.month0 > minMonth.year * 12 + minMonth.month0;
  const canOn = view.year * 12 + view.month0 < maxMonth.year * 12 + maxMonth.month0;

  const edit = (next: RangeDraft) => {
    setMode("custom");
    setDraft(next);
  };
  const problem = mode === "custom" ? draftProblem(draft, nowMs) : "";
  const summary = mode === "custom" ? draftSummary(draft, nowMs) : null;
  const presetOn = mode === "preset" ? filters.range : null;
  const shownLabel = mode === "preset" ? bentoFiltersLabel(filters) : summary?.label ?? "";
  const shownVs = mode === "preset" ? bentoFilterPreviousBounds(filters, nowMs)?.label ?? "" : summary?.vs ?? "";
  // Google's reports are whole days: say so before it surprises anyone.
  const googleNote = mode === "custom" || !bentoDayPreset(filters);

  const apply = () => {
    if (mode === "preset") {
      onClose();
      return;
    }
    const p = draftParams(draft);
    if (!p || problem) return;
    onPick({ range: "custom", from: p.from, to: p.to });
  };

  // Days in the band, and the ends.
  const end = draft.untilNow ? limits.max : draft.endDay;
  const inBand = (day: string) => !!draft.startDay && !!end && day >= draft.startDay && day <= end;
  const isEnd = (day: string) => day === draft.startDay || (!draft.untilNow && day === draft.endDay);
  const enabled = (day: string) => day >= limits.min && day <= limits.max;

  // Arrow keys walk the days, Page Up / Down the months; the grid keeps one stop in the Tab order.
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: string | null = null;
    if (step[e.key] !== undefined) next = shiftDay(focusDay, step[e.key]);
    else if (e.key === "PageUp" || e.key === "PageDown") next = shiftDay(focusDay, e.key === "PageUp" ? -28 : 28);
    else if (e.key === "Home") next = limits.min;
    else if (e.key === "End") next = limits.max;
    if (!next) return;
    e.preventDefault();
    if (next < limits.min) next = limits.min;
    if (next > limits.max) next = limits.max;
    setFocusDay(next);
    const at = monthOf(next);
    const index = at.year * 12 + at.month0;
    if (index > view.year * 12 + view.month0) setView(at);
    else if (index < months[0].year * 12 + months[0].month0) setView(addMonths(at, 1));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
  };
  // A day box steers the calendar to its day and puts the keyboard there.
  const showDay = (day: string) => {
    const at = monthOf(day);
    const index = at.year * 12 + at.month0;
    if (index > view.year * 12 + view.month0 || index < months[0].year * 12 + months[0].month0) setView(at);
    setFocusDay(day);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]:not([disabled])`)?.focus());
  };
  // The stop in the Tab order: the focused day where it is shown, else the first day that can be picked.
  const shownDays = months.flatMap((m) => monthCells(m.year, m.month0)).filter((d): d is string => !!d && enabled(d));
  const tabDay = shownDays.includes(focusDay) ? focusDay : shownDays[shownDays.length - 1];

  return (
    <>
      <div className="bx-rp-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} {...dialogProps} tabIndex={-1} className="bx-rp" data-testid="stats-range-panel">
        <div className="bx-rp-in">
        <div className="bx-rp-head">
          <h2 id={headId}>Time range</h2>
          <button type="button" className="bx-iconbtn" aria-label="Close the time range" onClick={onClose}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="bx-rp-rail" role="group" aria-label="Quick ranges">
          {BENTO_PICKER_PRESETS.map((p) => (
            <button key={p.key} type="button" aria-pressed={presetOn === p.key} onClick={() => onPick({ range: p.key })}>
              {p.label}
            </button>
          ))}
          <button
            type="button"
            className="bx-rp-custom"
            aria-pressed={mode === "custom"}
            onClick={() => {
              setMode("custom");
              requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("#bx-rp-start-day")?.focus());
            }}
          >
            Custom range
          </button>
        </div>

        <div className="bx-rp-body">
          <div className="bx-rp-fields">
            <fieldset>
              <legend>Start</legend>
              <div className="bx-rp-pair">
                <button type="button" className="bx-rp-daybox" id="bx-rp-start-day" onClick={() => showDay(draft.startDay || limits.max)}>
                  <span className="bx-srnote">Start day: </span>
                  {draft.startDay ? dayShort(draft.startDay) : "Pick a day"}
                </button>
                <TimeBox label="Start time" placeholder={DAY_START_TIME} value={draft.startTime} onChange={(v) => edit({ ...draft, startTime: v })} fallback={DAY_START_TIME} />
              </div>
            </fieldset>
            <span className="bx-rp-arrow" aria-hidden="true">→</span>
            <fieldset disabled={draft.untilNow}>
              <legend>End</legend>
              <div className="bx-rp-pair">
                <button type="button" className="bx-rp-daybox" onClick={() => showDay(draft.endDay || limits.max)}>
                  <span className="bx-srnote">End day: </span>
                  {draft.untilNow ? "Now" : draft.endDay ? dayShort(draft.endDay) : "Pick a day"}
                </button>
                <TimeBox label="End time" placeholder={DAY_END_TIME} value={draft.untilNow ? "" : draft.endTime} onChange={(v) => edit({ ...draft, endTime: v })} fallback={DAY_END_TIME} />
              </div>
            </fieldset>
            <label className="bx-rp-now">
              <input
                type="checkbox"
                checked={draft.untilNow}
                onChange={(e) => edit({ ...draft, untilNow: e.target.checked, endDay: e.target.checked ? "" : draft.endDay || limits.max })}
              />
              Until now
            </label>
            <p className="bx-rp-hint">Times are IST, on the 24-hour clock. Leave a time empty for the whole day.</p>
          </div>

          <div className="bx-rp-months" ref={grid} onKeyDown={onGridKey}>
            <button type="button" className="bx-iconbtn bx-rp-prev" aria-label="Show the month before" disabled={!canBack} onClick={() => setView(addMonths(view, -1))}>
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <button type="button" className="bx-iconbtn bx-rp-next" aria-label="Show the month after" disabled={!canOn} onClick={() => setView(addMonths(view, 1))}>
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
            {months.map((m, i) => (
              <div key={`${m.year}-${m.month0}`} className={`bx-rp-month${i === 0 ? " first" : ""}`} role="group" aria-label={monthTitle(m)}>
                <p className="bx-rp-mtitle" aria-hidden="true">
                  {monthTitle(m)}
                </p>
                <div className="bx-rp-days">
                  {WEEK.map((w, k) => (
                    <span key={w} className="bx-rp-dow" title={WEEK_ALOUD[k]} aria-hidden="true">
                      {w}
                    </span>
                  ))}
                  {monthCells(m.year, m.month0).map((day, k) =>
                    day ? (
                      <button
                        key={day}
                        type="button"
                        data-day={day}
                        className={`bx-rp-day${inBand(day) ? " band" : ""}${isEnd(day) ? " end" : ""}${day === limits.max ? " today" : ""}`}
                        disabled={!enabled(day)}
                        aria-pressed={isEnd(day)}
                        aria-label={`${dayName(day)}${day === limits.max ? ", today" : ""}${day === draft.startDay ? ", start" : ""}${!draft.untilNow && day === draft.endDay ? ", end" : ""}`}
                        tabIndex={day === tabDay ? 0 : -1}
                        onClick={() => {
                          setFocusDay(day);
                          edit(pickDay(mode === "custom" ? draft : { ...draft, untilNow: false, startDay: "", endDay: "" }, day));
                        }}
                      >
                        {Number(day.slice(8))}
                      </button>
                    ) : (
                      <span key={`b${k}`} aria-hidden="true" />
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bx-rp-foot">
          <div className="bx-rp-say" aria-live="polite">
            {problem ? (
              <p className="bx-rp-problem">{problem}</p>
            ) : (
              <p>
                Shows <strong>{shownLabel}</strong>
                {shownVs ? <span className="bx-rp-vs">{` · ${shownVs}`}</span> : null}
                <span className="bx-rp-ist"> · IST</span>
              </p>
            )}
            {googleNote && <p className="bx-rp-note">Google Analytics and Search Console widgets need Today, the last 7, 30 or 90 days, or All time.</p>}
          </div>
          <div className="bx-rp-btns">
            <button type="button" className="bx-pillbtn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="bx-pillbtn dark" onClick={apply} disabled={mode === "custom" && !!problem} data-testid="stats-range-apply">
              Apply
            </button>
          </div>
        </div>
        </div>
      </div>
    </>
  );
}

/**
 * A time typed as text, never the browser's own time picker (the app draws
 * every date and time control itself): "9:30", "0930" or "6pm", tidied to
 * "HH:MM" when the field is left. Empty means the start or end of the day.
 */
function TimeBox({ label, placeholder, value, fallback, onChange }: { label: string; placeholder: string; value: string; fallback: string; onChange: (v: string) => void }) {
  const bad = parseTimeKey(value, fallback) === null;
  return (
    <span className="bx-rp-time">
      <input
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={8}
        aria-label={`${label}, 24-hour`}
        aria-invalid={bad || undefined}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const tidy = parseTimeKey(value, fallback);
          if (tidy !== null && tidy !== value && value.trim()) onChange(tidy);
        }}
      />
      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </svg>
    </span>
  );
}
