// One colour per session status, on every screen that shows one.
//
// "Confirmed" was purple to staff and teal to patients, and a no-show on the
// admin's screens wore the same teal as a session that happened. The same
// word now looks the same to everybody, and a no-show never looks like a
// finished session.
//
// Dependency-free: whole class names, so Tailwind's scan finds them here.

const STYLES: Record<string, string> = {
  requested: "text-amber-800 bg-amber-50",
  confirmed: "text-teal-800 bg-teal-50",
  completed: "text-emerald-800 bg-emerald-100",
  cancelled: "text-red-700 bg-red-50",
};
const NO_SHOW = "text-orange-800 bg-orange-100";
const UNKNOWN = "text-slate-600 bg-slate-100";

/** Badge colours for a session's status; a no-show wins over "completed". */
export function sessionStatusStyle(status: string, noShow?: boolean | null): string {
  if (noShow) return NO_SHOW;
  return STYLES[status] ?? UNKNOWN;
}
