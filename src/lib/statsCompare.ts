// How a stats-page figure compares with the stretch before it: "▲ 12%
// vs the 7 days before". A number on its own does not say whether things are
// going well; the same number beside last week's does.
//
// Dependency-free so the rounding and the edge cases (nothing before, nothing
// now, a tiny change) are tested without rendering.

/** Which way is good for a figure: more money in is good, more refunds is not. */
export type BetterWay = "up" | "down" | "none";

export type BentoDelta = {
  /** `new`: nothing in the stretch before, something now. */
  dir: "up" | "down" | "flat" | "new";
  /** Whole-percent change, or null when there is nothing to divide by. */
  pct: number | null;
  /** The short form drawn beside the figure: "▲ 12%", "New", "No change". */
  text: string;
  /** What it is compared with: "vs the 7 days before". */
  against: string;
  /** Green, red or neither: told in words as well, never by colour alone. */
  sense: "good" | "bad" | "neutral";
  /** The whole sentence for a screen reader and the report. */
  aria: string;
};

/** A change smaller than this many percent reads as no change. */
const FLAT_BELOW_PCT = 0.5;

/**
 * `now` against `before` for one stretch. `against` is the comparison's own
 * label (bentoPreviousBounds' `label`). Both zero is "No change", not "New".
 */
export function compareFigures(now: number, before: number, against: string, better: BetterWay): BentoDelta {
  const n = Number.isFinite(now) ? now : 0;
  const b = Number.isFinite(before) ? before : 0;
  // Below zero on either side (more went back than came in) there is no honest
  // percentage, only which way it moved.
  if (n !== b && (n < 0 || b < 0)) {
    const dir = n > b ? "up" : "down";
    const word = dir === "up" ? "Higher" : "Lower";
    const sense = better === "none" ? "neutral" : dir === better ? "good" : "bad";
    return { dir, pct: null, text: `${dir === "up" ? "▲" : "▼"} ${word}`, against, sense, aria: `${word} ${against}` };
  }
  if (b <= 0) {
    if (n <= 0) return { dir: "flat", pct: null, text: "No change", against, sense: "neutral", aria: `No change ${against}` };
    const sense = better === "none" ? "neutral" : better === "up" ? "good" : "bad";
    return { dir: "new", pct: null, text: "New", against, sense, aria: `New: none ${against.replace(/^vs /, "in ")}` };
  }
  const raw = ((n - b) / b) * 100;
  if (Math.abs(raw) < FLAT_BELOW_PCT) return { dir: "flat", pct: 0, text: "No change", against, sense: "neutral", aria: `No change ${against}` };
  const pct = Math.max(1, Math.round(Math.abs(raw)));
  const dir = raw > 0 ? "up" : "down";
  const sense = better === "none" ? "neutral" : dir === better ? "good" : "bad";
  // Past ten-fold a percentage stops reading as a size: say how many times.
  const shown = pct >= 1000 ? `${Math.round(n / b)}×` : `${pct}%`;
  return {
    dir,
    pct: dir === "up" ? pct : -pct,
    text: `${dir === "up" ? "▲" : "▼"} ${shown}`,
    against,
    sense,
    aria: `${dir === "up" ? "Up" : "Down"} ${shown} ${against}`,
  };
}
