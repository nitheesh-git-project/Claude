"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  BOOKING_DAY_CELL,
  BOOKING_DAY_CELL_COMPACT,
  bookingCellClass,
} from "@/lib/bookingCellStyles";
import {
  WEEKDAY_HEADERS,
  buildCalendarMonth,
  formatDateKeyLong,
  fromDateKey,
  isMonthEntirelyUnbookable,
  type DateBounds,
  type SlotOpenCheck,
} from "@/lib/bookingSlots";

// Month-grid date picker for Step 1. Replaces the old <input type="date">,
// whose native picker happily offered dates the 12-hour lead-time rule
// would then reject on Continue -- here an ineligible date is simply not
// clickable, so the rule is visible instead of being a post-hoc error.
export default function BookingCalendar({
  selectedDateKey,
  onSelect,
  nowMs,
  autoSelected,
  leadTimeMs,
  compact = false,
  markedDateKeys,
  gridLabel = "Choose a date",
  bounds,
  isSlotOpen,
  loading = false,
}: {
  selectedDateKey: string;
  onSelect: (dateKey: string) => void;
  nowMs: number;
  // True while `selectedDateKey` is still the earliest-eligible date we
  // picked automatically, so the cue only plays for our choice.
  autoSelected: boolean;
  // Home visits use a longer lead time than online sessions. Omitted by the
  // online wizard, which keeps the 12-hour default.
  leadTimeMs?: number;
  // A mode, not a second calendar. The admin back office needs this control
  // inline inside a referral card rather than as the main event of a booking
  // step, and the patient-sized version filled that card on its own. Same
  // component, same lead-time rule, smaller cells -- forking it would be how
  // the two quietly grow different ideas of which dates are bookable.
  compact?: boolean;
  // Days carrying a dot because something is already chosen on them. The bulk
  // schedulers pick several slots across several dates, so the grid has to say
  // which days are spoken for while only one is open for editing -- they had
  // their own copy of this month grid for exactly that one difference.
  markedDateKeys?: string[];
  gridLabel?: string;
  /** Which slot starts a therapist can take (openHours.ts). Absent or null:
   *  not checked, and every date that clears the lead time is offered. */
  isSlotOpen?: SlotOpenCheck;
  // Picking a plain date rather than a bookable slot -- a report filter, a
  // leave range, the day a cost was incurred. When present the lead-time rule
  // is not applied and the day is judged by these bounds alone, which is what
  // lets the same grid reach into the past. See `DateBounds` in bookingSlots.
  // A prop rather than a second calendar, the same reasoning `compact` is a
  // mode: this is the only month grid in the app and forking it is how the
  // two come to disagree about which days exist.
  bounds?: DateBounds;
  /** The open hours are still on their way (useOpenSlots): the grid keeps
   *  its space but is covered by a "Checking available times…" panel,
   *  rather than offering every date and taking most of them back a moment
   *  later. Covered, not dimmed: a faded grid is text below the contrast
   *  line, which the accessibility scan caught on /book. Every session
   *  picker passes it, so they all wait the same way. */
  loading?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  // Open on the selected date's month so the preselection is on screen
  // without the patient navigating to it.
  const [view, setView] = useState(() => {
    const base = selectedDateKey ? fromDateKey(selectedDateKey) : new Date(nowMs);
    return { year: base.getFullYear(), month: base.getMonth() };
  });

  // And follow it when it changes from outside -- a picker's Today button, a
  // wizard re-selecting the earliest date. The view used to be set once, so
  // Today pressed while another month was showing selected a date the grid
  // never moved to. A selection inside the month on screen leaves it alone.
  const [followedKey, setFollowedKey] = useState(selectedDateKey);
  if (selectedDateKey !== followedKey) {
    setFollowedKey(selectedDateKey);
    if (selectedDateKey) {
      const target = fromDateKey(selectedDateKey);
      if (target.getFullYear() !== view.year || target.getMonth() !== view.month) {
        setView({ year: target.getFullYear(), month: target.getMonth() });
      }
    }
  }

  const calendar = buildCalendarMonth(view.year, view.month, nowMs, leadTimeMs, bounds, isSlotOpen);

  function shiftMonth(delta: number) {
    setView((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  // Nothing bookable ever lies in the past, so stop the back arrow at the
  // first month that still has an eligible date rather than letting the
  // patient wander through empty grids.
  const previousMonth = new Date(view.year, view.month - 1, 1);
  const canGoBack = !isMonthEntirelyUnbookable(
    previousMonth.getFullYear(),
    previousMonth.getMonth(),
    nowMs,
    leadTimeMs,
    bounds,
    isSlotOpen
  );

  // Forward stops at the last month with anything to choose. A bounded date
  // picker ends at `maxDateKey`; a patient's booking picker ends at the
  // booking window (booking_horizon_days, applied through isSlotOpen by
  // useOpenSlots). Walking past either would show month after month with
  // every cell disabled, which reads as broken. Where nothing bounds the
  // picker (the roster could not be read and no window applies), every
  // month stays reachable, as before.
  const nextMonth = new Date(view.year, view.month + 1, 1);
  const canGoForward = !isMonthEntirelyUnbookable(
    nextMonth.getFullYear(),
    nextMonth.getMonth(),
    nowMs,
    leadTimeMs,
    bounds,
    isSlotOpen
  );

  return (
    <div className="relative" aria-busy={loading || undefined}>
    {/* Tight padding on phones: a 7-column month grid only has ~55px of
        viewport per column at 390px, so every px of chrome comes straight
        out of the day cells' width. */}
    <div
      aria-hidden={loading || undefined}
      className={`rounded-2xl border border-slate-200 bg-white ${
        compact ? "p-2" : "p-2 sm:p-4"
      } ${loading ? "invisible" : ""}`}
    >
      <div className={`flex items-center justify-between ${compact ? "mb-1.5" : "mb-3"}`}>
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          disabled={!canGoBack}
          aria-label="Previous month"
          className={`${
            compact ? "w-7 h-7 text-xs" : "w-11 h-11"
          } rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600`}
        >
          <i className="fa-solid fa-chevron-left" aria-hidden="true"></i>
        </button>
        {/* aria-live so keyboard/screen-reader users hear the month change,
            which is otherwise a silent repaint of the grid below. */}
        <span
          aria-live="polite"
          className={`font-bold text-slate-900 ${compact ? "text-xs" : "text-base"}`}
        >
          {calendar.label}
        </span>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          disabled={!canGoForward}
          aria-label="Next month"
          className={`${
            compact ? "w-7 h-7 text-xs" : "w-11 h-11"
          } rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600`}
        >
          <i className="fa-solid fa-chevron-right" aria-hidden="true"></i>
        </button>
      </div>

      <div className={`grid grid-cols-7 mb-1 ${compact ? "gap-1" : "gap-1.5 sm:gap-2"}`}>
        {WEEKDAY_HEADERS.map((day) => (
          <div
            key={day}
            aria-hidden="true"
            className={`text-center font-bold uppercase tracking-wide text-slate-500 ${
              compact ? "text-[9px]" : "text-[13px] py-1"
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* The selected cell's halo extends ~4px past its box. Only one day
          is ever selected, so a 6px gap on phones is enough for the ring to
          sit in clear space without stealing width from the cells; desktop
          has room for a full 8px. */}
      {/* A group of buttons, not `role="grid"`.
          
          It used to claim grid, and a grid promises two-dimensional arrow-key
          navigation -- which this component has never implemented: there is no
          keydown handler, no roving tabindex, and every cell is a real button
          that Tab reaches and Enter activates. Claiming the role told a screen
          reader to expect arrow keys that do nothing, and put `role="gridcell"`
          children under a grid with no `role="row"` between them, which axe
          reports as two separate critical failures.
          
          A group of toggle buttons is what this actually is, so that is what it
          says now. Selection moves from `aria-selected` (only meaningful inside
          grid/listbox roles) to `aria-pressed`, which is what a toggle button
          uses. Nothing about the keyboard behaviour changes, because nothing
          about it was ever grid-like. */}
      <div
        role="group"
        aria-label={gridLabel}
        className={`grid grid-cols-7 ${compact ? "gap-1" : "gap-1.5 sm:gap-2"}`}
      >
        {calendar.cells.map((cell, index) => {
          if (!cell) return <div key={`pad-${index}`} aria-hidden="true" />;

          const selected = cell.dateKey === selectedDateKey;
          const marked = markedDateKeys?.includes(cell.dateKey) ?? false;
          const showCue = selected && autoSelected && !reduceMotion;

          return (
            <motion.button
              key={cell.dateKey}
              type="button"
              disabled={!cell.bookable}
              aria-pressed={selected}
              aria-label={formatDateKeyLong(cell.dateKey)}
              onClick={() => onSelect(cell.dateKey)}
              // Shares the exact state palette of the time/language cells
              // (see lib/bookingCellStyles). Fixed height rather than
              // aspect-square: the columns get wide on desktop and square
              // cells would stretch each row to ~80px, pushing the time
              // slots below the fold.
              className={`relative ${bookingCellClass({
                selected,
                disabled: !cell.bookable,
              })} ${compact ? BOOKING_DAY_CELL_COMPACT : BOOKING_DAY_CELL}`}
              initial={showCue ? { scale: 0.85 } : false}
              animate={showCue ? { scale: 1 } : undefined}
              whileTap={cell.bookable && !reduceMotion ? { scale: 0.94 } : undefined}
              transition={{ duration: 0.28, ease: "easeOut" }}
            >
              {cell.dayOfMonth}
              {/* A day holding a chosen slot outranks the today marker: the
                  two dots look identical, and "something is booked here" is
                  the more useful of the two on a screen where several days
                  are being filled. */}
              {(marked || cell.isToday) && !selected && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-teal-600"
                />
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
    {loading && (
      <p
        role="status"
        data-testid="booking-hours-checking"
        className={`absolute inset-0 m-0 flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 font-semibold text-slate-700 ${
          compact ? "text-[11px]" : "text-sm"
        }`}
      >
        <i className="fa-solid fa-circle-notch fa-spin text-teal-700" aria-hidden="true"></i>
        Checking available times…
      </p>
    )}
    </div>
  );
}
