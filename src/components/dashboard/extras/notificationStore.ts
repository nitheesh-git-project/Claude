"use client";

import { useSyncExternalStore } from "react";

/**
 * What this person has done with their notifications in this tab: closed
 * (dismissed) and read. One store for the three things that draw them --
 * the bell (there are two on a page: the phone top bar and the page header,
 * one hidden by CSS), the Home banner and the pop-up -- so dismissing in one
 * takes it out of all of them at once.
 *
 * The receipt route is the record. This bridges the moment between a tap and
 * the receipt landing: every dashboard link is a full page load, and the very
 * next page can be rendered before the write is in, so without it a closed
 * notice comes back once and reads as "the X did nothing". It is kept in
 * sessionStorage for that reason and never treated as the truth -- a fresh
 * tab starts from the server's receipts.
 */

// The banner's key from before the bell, kept so a close made a moment ago
// in an open tab still holds across the deploy.
const CLOSED_KEY = "dpp.announcements.closed";
const READ_KEY = "dpp.announcements.read";
const KEEP = 60;

type Snapshot = { closed: ReadonlySet<string>; read: ReadonlySet<string> };

let snapshot: Snapshot = { closed: new Set(), read: new Set() };
let hydrated = false;
const listeners = new Set<() => void>();
const SERVER_SNAPSHOT: Snapshot = { closed: new Set(), read: new Set() };

function readList(key: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string").slice(-KEEP) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, ids: Iterable<string>) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify([...ids].slice(-KEEP)));
  } catch {
    // Private mode or a full store: the receipt still does the real work.
  }
}

function emit(next: Snapshot) {
  snapshot = next;
  writeList(CLOSED_KEY, next.closed);
  writeList(READ_KEY, next.read);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // After hydration, never during it: storage is something the server's
  // render could not have read.
  if (!hydrated) {
    hydrated = true;
    window.setTimeout(() => {
      emit({
        closed: new Set([...snapshot.closed, ...readList(CLOSED_KEY)]),
        read: new Set([...snapshot.read, ...readList(READ_KEY)]),
      });
    }, 0);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function useNotificationState(): Snapshot {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => SERVER_SNAPSHOT
  );
}

/**
 * "refused" is the server saying no. "unreachable" is the request not
 * getting an answer back -- which is also what a tap followed straight away
 * by leaving the page looks like, since the browser drops the page's wait
 * while the keepalive request itself still arrives. Only a refusal undoes
 * anything.
 */
async function postReceipt(
  body: { id: string; action: "dismiss" | "seen" | "read" } | { ids: string[]; action: "read" }
): Promise<"ok" | "refused" | "unreachable"> {
  try {
    const res = await fetch("/api/announcements/receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      // A person taps and moves on in the same breath: the request must
      // outlive the page that sent it.
      keepalive: true,
    });
    return res.ok ? "ok" : "refused";
  } catch {
    return "unreachable";
  }
}

/** Opened, or its button followed. Nothing is undone on a refusal: being
 *  counted as new once more is not worth a message. */
export function markRead(ids: string[]) {
  const fresh = ids.filter((id) => !snapshot.read.has(id));
  if (fresh.length === 0) return;
  emit({ closed: snapshot.closed, read: new Set([...snapshot.read, ...fresh]) });
  void postReceipt(fresh.length === 1 ? { id: fresh[0], action: "read" } : { ids: fresh, action: "read" });
}

/** The pop-up opened by itself: seen, and so read. */
export function markSeen(id: string) {
  emit({ closed: snapshot.closed, read: new Set([...snapshot.read, id]) });
  void postReceipt({ id, action: "seen" });
}

/**
 * Dismissed: gone from the bell and the banner for this person. Resolves
 * false when the server refused it, after putting it back -- it would come
 * back on the next page anyway, and one that keeps returning reads as a bug.
 */
export async function dismiss(id: string): Promise<boolean> {
  emit({ closed: new Set([...snapshot.closed, id]), read: new Set([...snapshot.read, id]) });
  const outcome = await postReceipt({ id, action: "dismiss" });
  if (outcome !== "refused") return true;
  const closed = new Set(snapshot.closed);
  closed.delete(id);
  emit({ closed, read: snapshot.read });
  return false;
}
