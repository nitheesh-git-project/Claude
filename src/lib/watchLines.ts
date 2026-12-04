// The lines a physiotherapist adds to the session note's "Anything to watch"
// during a guided check (a safety yes, a stop for symptoms or a near-fall).
//
// QA G9 / L4: they used to live only in the cockpit's memory, so a refresh
// (the note's own save refreshes the page) lost them before the wrap-up form
// could start from them. They are now kept in the browser's own storage, keyed
// by the run, as they are added, and read back by both the cockpit and the
// wrap-up the server draws after a refresh. Browser storage on purpose: these
// are the physiotherapist's own reminders for their own note, they are not a
// clinical record (the note is, once saved), and a failed or unavailable
// store must never stop the run -- so every call here swallows storage errors
// and answers "no lines" rather than throwing.
//
// Dependency-free: the storage is passed in, so the maths is testable without
// a browser.

export type WatchStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "mr:watch-lines:";
/** A run's lines are for the wrap-up of that run; nothing is kept for ever. */
const MAX_LINES = 12;
const MAX_LINE_CHARS = 300;

export function watchStorageKey(runId: string): string {
  return `${PREFIX}${runId}`;
}

function clean(lines: unknown): string[] {
  if (!Array.isArray(lines)) return [];
  const out: string[] = [];
  for (const raw of lines) {
    if (typeof raw !== "string") continue;
    const line = raw.trim().slice(0, MAX_LINE_CHARS);
    if (line && !out.includes(line)) out.push(line);
    if (out.length >= MAX_LINES) break;
  }
  return out;
}

export function readWatchLines(storage: WatchStorage | null | undefined, runId: string): string[] {
  if (!storage || !runId) return [];
  try {
    const raw = storage.getItem(watchStorageKey(runId));
    return raw ? clean(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** Adds one line (once) and returns the lines now kept. */
export function addWatchLine(storage: WatchStorage | null | undefined, runId: string, line: string): string[] {
  const next = clean([...readWatchLines(storage, runId), line]);
  if (!storage || !runId) return next;
  try {
    storage.setItem(watchStorageKey(runId), JSON.stringify(next));
  } catch {
    // Full or blocked: the in-page copy still carries the line.
  }
  notifyWatchLines();
  return next;
}

/** The run's lines once its note is saved: nothing left to restore. */
export function clearWatchLines(storage: WatchStorage | null | undefined, runId: string): void {
  if (!storage || !runId) return;
  try {
    storage.removeItem(watchStorageKey(runId));
  } catch {
    // Nothing to do: a stale line is only ever a suggestion in a blank field.
  }
  notifyWatchLines();
}

/** The note's "Anything to watch" starting text, from the lines kept. */
export function watchPrefill(lines: readonly string[]): string | null {
  const text = clean([...lines]).join(" ");
  return text ? text : null;
}

// --- The browser's store, readable as an external store (useSyncExternalStore) ----------

const listeners = new Set<() => void>();
function notifyWatchLines() {
  listeners.forEach((l) => l());
}

/** A store that lives only in this page, for a browser that blocks storage:
 *  the lines then survive adding and wrap-up, though not a refresh. */
const memory = new Map<string, string>();
const memoryStorage: WatchStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
  removeItem: (k) => void memory.delete(k),
};

/** The browser's storage when there is one that works, else this page's own. */
export function browserWatchStorage(): WatchStorage {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const probe = "mr:watch-lines:probe";
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    // Blocked or full: fall through to the page's own store.
  }
  return memoryStorage;
}

/** For useSyncExternalStore: re-read when a line is added or cleared here, or in another tab. */
export function subscribeWatchLines(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith(PREFIX)) onChange();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** A stable string for useSyncExternalStore: the run's lines as JSON. */
export function watchLinesSnapshot(runId: string): string {
  return JSON.stringify(readWatchLines(browserWatchStorage(), runId));
}

export function parseWatchSnapshot(snapshot: string): string[] {
  try {
    return clean(JSON.parse(snapshot));
  } catch {
    return [];
  }
}
