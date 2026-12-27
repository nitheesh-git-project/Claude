// What a typed number must be before a group of settings is saved. The route
// checks again; this says which box, before anything is sent.
export function settingRowProblem(typed: string, min = 0, max?: number): string | null {
  const text = typed.trim();
  const n = Number(text);
  const ok = text !== "" && Number.isInteger(n) && n >= min && (max === undefined || n <= max);
  if (ok) return null;
  return max === undefined ? `Type a whole number, ${min} or more.` : `Type a whole number from ${min} to ${max}.`;
}
