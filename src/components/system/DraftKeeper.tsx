"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/lib/toast";
import {
  DRAFT_OWNER_KEY,
  TEXT_DRAFT_SAVE_DELAY_MS,
  draftWorthKeeping,
  draftsBelongToSomeoneElse,
  expiredDraftKeys,
  forgetAllDrafts,
  makeTextDraft,
  parseTextDraft,
  shouldRestoreDraft,
  textDraftKey,
} from "@/lib/textDrafts";

type DraftField = HTMLTextAreaElement | HTMLInputElement;

const SELECTOR = "textarea[data-draft], input[data-draft]";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Sets a React-controlled field's value the way typing would, so its state follows. */
function setFieldValue(el: DraftField, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Keeps what a person types in any `data-draft` field on this device, and
 * gives it back when that field shows again (src/lib/textDrafts.ts has the
 * rules). Mounted once, beside the toast viewport; it renders nothing.
 */
export default function DraftKeeper() {
  const { show } = useToast();

  useEffect(() => {
    const store = storage();
    if (!store) return;

    // What each box showed before the person started typing in it.
    const bases = new WeakMap<DraftField, string>();
    const seen = new WeakSet<DraftField>();
    const timers = new Map<string, number>();
    const pending = new Map<string, () => void>();

    try {
      const entries: [string, string | null][] = [];
      for (let i = 0; i < store.length; i += 1) {
        const k = store.key(i);
        if (k) entries.push([k, store.getItem(k)]);
      }
      expiredDraftKeys(entries, Date.now()).forEach((k) => store.removeItem(k));
    } catch {
      // Unreadable storage: nothing to prune.
    }

    function adopt(el: DraftField): boolean {
      if (seen.has(el)) return false;
      seen.add(el);
      const key = textDraftKey(el.dataset.draft);
      if (!key || el.disabled || el.readOnly) return false;
      let draft = null;
      try {
        draft = parseTextDraft(store!.getItem(key), Date.now());
      } catch {
        draft = null;
      }
      if (shouldRestoreDraft(draft, el.value)) {
        bases.set(el, draft.base);
        setFieldValue(el, draft.v);
        return true;
      }
      bases.set(el, el.value);
      return false;
    }

    let frame = 0;
    function scan() {
      frame = 0;
      let restored = 0;
      document.querySelectorAll<DraftField>(SELECTOR).forEach((el) => {
        if (adopt(el)) restored += 1;
      });
      if (restored > 0) show("We brought back what you typed earlier on this device.", "info");
    }
    function scheduleScan() {
      if (!frame) frame = window.requestAnimationFrame(scan);
    }

    function write(key: string, el: DraftField) {
      const base = bases.get(el) ?? "";
      try {
        if (draftWorthKeeping(el.value, base)) store!.setItem(key, JSON.stringify(makeTextDraft(el.value, base, Date.now())));
        else store!.removeItem(key);
      } catch {
        // Quota or private mode: typing still works, it just is not kept.
      }
    }

    function onInput(e: Event) {
      const el = e.target;
      if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) return;
      if (!el.dataset.draft) return;
      if (!seen.has(el)) {
        seen.add(el);
        bases.set(el, "");
      }
      const key = textDraftKey(el.dataset.draft);
      if (!key) return;
      const run = () => {
        timers.delete(key);
        pending.delete(key);
        write(key, el);
      };
      const t = timers.get(key);
      if (t) window.clearTimeout(t);
      pending.set(key, run);
      timers.set(key, window.setTimeout(run, TEXT_DRAFT_SAVE_DELAY_MS));
    }

    // The tab going away must not lose the last 400 ms of typing.
    function flush() {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      const runs = [...pending.values()];
      pending.clear();
      runs.forEach((r) => r());
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flush();
    }

    document.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleScan();

    // Drafts belong to one account on this device.
    let unsubscribe: (() => void) | null = null;
    try {
      const { data } = createClient().auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          forgetAllDrafts(store);
          try {
            store.removeItem(DRAFT_OWNER_KEY);
          } catch {}
          return;
        }
        const userId = session?.user?.id ?? null;
        if (!userId) return;
        try {
          if (draftsBelongToSomeoneElse(store.getItem(DRAFT_OWNER_KEY), userId)) forgetAllDrafts(store);
          store.setItem(DRAFT_OWNER_KEY, userId);
        } catch {}
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // No auth client (public page without config): nothing to scope to.
    }

    return () => {
      flush();
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      unsubscribe?.();
    };
  }, [show]);

  return null;
}
