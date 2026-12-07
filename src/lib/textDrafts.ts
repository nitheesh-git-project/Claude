/**
 * Text kept on the device while it is being typed, so a dropped signal, a
 * reload, a closed tab or a crash never costs a person what they wrote.
 *
 * One mechanism for every free-text box in the app: a field opts in with
 * `data-draft="<stable key>"` and `DraftKeeper` (mounted once in the root
 * layout) does the rest - saves as the person types, brings it back when the
 * same box appears again, and forgets it once it was sent (`forgetDraft`).
 *
 * The rules, here so they are tested without rendering:
 *
 * 1. **A draft only fills a box still showing what it showed when the person
 *    started typing** (`base`). An empty box gets its unsent text back; a box
 *    editing saved text gets the edit back only if the saved text has not
 *    changed since - a draft never overwrites somebody else's newer save.
 * 2. **Drafts expire** after `TEXT_DRAFT_MAX_AGE_MS`, and are capped in size.
 * 3. **Drafts belong to one account on one device.** Signing out, or a
 *    different account signing in, wipes them all (`isDraftKey`), because a
 *    draft can hold health details and phones are shared.
 *
 * Dependency-free: storage is passed in.
 */

export const TEXT_DRAFT_PREFIX = "mr.draft.";
/** The session note keeps its own richer draft (several fields at once). */
export const NOTE_DRAFT_PREFIX_SHARED = "mr.sessionNoteDraft.";
/** Whose drafts these are, so another account on this device never sees them. */
export const DRAFT_OWNER_KEY = "mr.draftOwner";
export const TEXT_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const TEXT_DRAFT_MAX_CHARS = 20_000;
/** How long typing must pause before the draft is written. */
export const TEXT_DRAFT_SAVE_DELAY_MS = 400;

export type TextDraft = {
  /** What the person typed. */
  v: string;
  /** What the box showed before they started; the draft only fills a box that still shows it. */
  base: string;
  /** When it was written, ms since epoch. */
  at: number;
};

/** The storage key for a field's `data-draft` value; null for one unusable as a key. */
export function textDraftKey(field: string | null | undefined): string | null {
  const k = (field ?? "").trim();
  if (!k || k.length > 200) return null;
  return TEXT_DRAFT_PREFIX + k;
}

export function isDraftKey(key: string): boolean {
  return key.startsWith(TEXT_DRAFT_PREFIX) || key.startsWith(NOTE_DRAFT_PREFIX_SHARED);
}

export function makeTextDraft(value: string, base: string, nowMs: number): TextDraft {
  return { v: value.slice(0, TEXT_DRAFT_MAX_CHARS), base: base.slice(0, TEXT_DRAFT_MAX_CHARS), at: nowMs };
}

/** A stored draft, or null when it is missing, malformed or stale. */
export function parseTextDraft(raw: string | null, nowMs: number): TextDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<TextDraft>;
    if (typeof d?.v !== "string" || typeof d.base !== "string" || typeof d.at !== "number") return null;
    if (!Number.isFinite(d.at) || nowMs - d.at > TEXT_DRAFT_MAX_AGE_MS || d.at - nowMs > 60_000) return null;
    return { v: d.v, base: d.base, at: d.at };
  } catch {
    return null;
  }
}

/** Whether typing has left anything worth keeping: back to where it started is nothing. */
export function draftWorthKeeping(value: string, base: string): boolean {
  return value !== base && value.trim() !== base.trim();
}

/** Whether a draft should be put back into a box now showing `current`. */
export function shouldRestoreDraft(draft: TextDraft | null, current: string): draft is TextDraft {
  if (!draft) return false;
  if (!draftWorthKeeping(draft.v, draft.base)) return false;
  if (current === draft.v) return false;
  return current === draft.base;
}

/** The keys to delete: every expired or unreadable draft. */
export function expiredDraftKeys(entries: Iterable<[string, string | null]>, nowMs: number): string[] {
  const out: string[] = [];
  for (const [key, raw] of entries) {
    if (!key.startsWith(TEXT_DRAFT_PREFIX)) continue;
    if (!parseTextDraft(raw, nowMs)) out.push(key);
  }
  return out;
}

/** Whether a newly signed-in account should start with no drafts. */
export function draftsBelongToSomeoneElse(storedOwner: string | null, userId: string | null): boolean {
  if (!userId) return false;
  return storedOwner !== null && storedOwner !== userId;
}

// --- Browser helpers (storage passed in by the caller or read lazily) --------------------------------

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Forget a field's draft once what it held has been sent. Safe to call anywhere. */
export function forgetDraft(field: string, storage: Storage | null = browserStorage()): void {
  const key = textDraftKey(field);
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Storage refused (private mode, quota): nothing was kept, nothing to forget.
  }
}

/** Forget every draft on this device: sign-out, or another account signing in. */
export function forgetAllDrafts(storage: Storage | null = browserStorage()): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && isDraftKey(k)) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    // Nothing readable, nothing to clear.
  }
}
