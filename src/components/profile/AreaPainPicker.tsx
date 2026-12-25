"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PAIN_MAP_REGIONS, painMapPointLabel, type PainMapRegionKey, type PainMapSide } from "@/lib/painMap";
import { parseAreaPain, serializeAreaPain } from "@/lib/conditionIntake";
import BodyMapDiagram from "@/components/profile/BodyMapDiagram";

const regionLabel = (key: PainMapRegionKey) => PAIN_MAP_REGIONS.find((r) => r.key === key)?.label ?? key;

// The patient's (or therapist/admin-on-behalf) own self-reported pain
// areas -- a different dataset from the therapist's clinical Pain Map
// (pain_assessments), reusing the same BodyMapDiagram and region list so
// the two can be compared later. Tapping a dot toggles it into/out of the
// list; each included area gets its own 0-10 slider.
export default function AreaPainPicker({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** The question this answers, as the group's accessible name -- a
   *  <label htmlFor> cannot point at a figure, so the wizard's question
   *  heading named nothing here. */
  label?: string;
}) {
  const entries = parseAreaPain(value);
  // The area just tapped. Its slider sits below the figure, often off the
  // screen on a phone, so a tap used to record 5 out of 10 without anyone
  // seeing it: bring the slider into view, put the focus on it, and say so.
  // Only for a tap. From the keyboard the focus stays on the point, so a
  // second press still means the same area, and Tab leads to the slider.
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const byKeyboard = useRef(false);
  const baseId = useId();
  const sliderId = (key: string) => `${baseId}-${key.replace(":", "-")}`;
  useEffect(() => {
    if (!justAdded || byKeyboard.current) return;
    const slider = document.getElementById(`${baseId}-${justAdded.replace(":", "-")}`);
    slider?.scrollIntoView({ block: "center" });
    slider?.focus({ preventScroll: true });
  }, [justAdded, baseId]);
  const includedKeys = new Set(entries.map((e) => `${e.region}:${e.side}`));

  function toggle(region: PainMapRegionKey, side: PainMapSide) {
    if (disabled) return;
    const key = `${region}:${side}`;
    if (includedKeys.has(key)) {
      onChange(serializeAreaPain(entries.filter((e) => `${e.region}:${e.side}` !== key)));
    } else {
      onChange(serializeAreaPain([...entries, { region, side, pain: 5 }]));
      setJustAdded(key);
    }
  }

  function updatePain(region: PainMapRegionKey, side: PainMapSide, pain: number) {
    setJustAdded(null);
    onChange(
      serializeAreaPain(entries.map((e) => (e.region === region && e.side === side ? { ...e, pain } : e)))
    );
  }

  function updateNote(region: PainMapRegionKey, side: PainMapSide, note: string) {
    onChange(
      serializeAreaPain(entries.map((e) => (e.region === region && e.side === side ? { ...e, note } : e)))
    );
  }

  function remove(region: PainMapRegionKey, side: PainMapSide) {
    onChange(serializeAreaPain(entries.filter((e) => !(e.region === region && e.side === side))));
  }

  return (
    <div
      role="group"
      aria-label={label}
      onPointerDownCapture={() => {
        byKeyboard.current = false;
      }}
      onKeyDownCapture={() => {
        byKeyboard.current = true;
      }}
    >
      <BodyMapDiagram
        latestByKey={new Map()}
        includedKeys={includedKeys}
        interactive={!disabled}
        onSelect={toggle}
      />
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">
          Tap a point above for each area that hurts - or Tab to a point and press Space.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {entries.map((e) => {
            const where = painMapPointLabel(e.region, e.side);
            return (
              <div key={`${e.region}:${e.side}`} className="rounded-lg border border-slate-100 p-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1 basis-full text-sm font-semibold text-slate-800 sm:basis-32 sm:flex-none">
                    {regionLabel(e.region)}
                    {e.side !== "na" ? ` (${e.side})` : ""}
                  </span>
                  <input
                    id={sliderId(`${e.region}:${e.side}`)}
                    type="range"
                    min={0}
                    max={10}
                    value={e.pain}
                    disabled={disabled}
                    aria-label={`Pain in ${where.toLowerCase()}, 0 to 10`}
                    aria-valuetext={`${e.pain} out of 10`}
                    onChange={(ev) => updatePain(e.region, e.side, Number(ev.target.value))}
                    className="h-11 min-w-0 flex-1 accent-teal-700"
                  />
                  <span className="w-11 shrink-0 text-right text-sm font-bold text-slate-800">{e.pain}/10</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => remove(e.region, e.side)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm text-slate-600 hover:bg-slate-100 hover:text-red-700"
                      aria-label={`Remove ${where}`}
                    >
                      ✕
                    </button>
                  )}
                </div>
                {justAdded === `${e.region}:${e.side}` && (
                  <p role="status" className="mt-1 text-sm text-teal-800">
                    We started it at 5. Slide it to how much it hurts.
                  </p>
                )}
                <input
                  type="text"
                  value={e.note ?? ""}
                  disabled={disabled}
                  onChange={(ev) => updateNote(e.region, e.side, ev.target.value)}
                  aria-label={`Note about ${where.toLowerCase()} (optional)`}
                  placeholder="Add a note (optional) - e.g. started after a fall"
                  className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
