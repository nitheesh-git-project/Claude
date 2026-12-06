// Dictated words joined onto a note field (DictateButton.tsx). Pure, tested.

/** Joins dictated words onto what is already in the field. */
export function appendDictation(current: string, spoken: string): string {
  const words = spoken.trim();
  if (!words) return current;
  const before = current.replace(/\s+$/, "");
  if (!before) return words.charAt(0).toUpperCase() + words.slice(1);
  return `${before}${/[.!?]$/.test(before) ? " " : ", "}${words}`;
}
