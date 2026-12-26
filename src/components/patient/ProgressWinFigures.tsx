import type { ProgressWin } from "@/lib/patientProgress";

/**
 * Good news, given its own space: where the patient started and where they
 * are now, side by side, with one kind line under them (`progressWin`). The
 * sentence above already says the figures, so a screen reader is not read
 * them twice.
 */
export default function ProgressWinFigures({ win }: { win: ProgressWin }) {
  return (
    <div className="mt-5" data-testid="progress-win">
      <div aria-hidden="true" className="flex items-center gap-4 sm:gap-6">
        <span className="text-center">
          <span className="block font-display text-4xl font-bold leading-none text-slate-500 sm:text-5xl">{win.from}</span>
          <span className="mt-1.5 block text-sm text-slate-700">At first</span>
        </span>
        <i className="fa-solid fa-arrow-right text-2xl text-emerald-600" />
        <span className="fb-grow text-center">
          <span className="block font-display text-6xl font-extrabold leading-none text-emerald-700 sm:text-7xl">{win.to}</span>
          <span className="mt-1.5 block text-sm font-bold text-emerald-800">Now</span>
        </span>
      </div>
      <p className="mt-4 text-lg font-semibold leading-snug text-slate-900">{win.line}</p>
    </div>
  );
}
