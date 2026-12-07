import { describe, expect, it } from "vitest";
import { NOTE_DRAFT_KEY_PREFIX } from "@/lib/sessionNotes";
import {
  NOTE_DRAFT_PREFIX_SHARED,
  TEXT_DRAFT_MAX_AGE_MS,
  draftWorthKeeping,
  draftsBelongToSomeoneElse,
  expiredDraftKeys,
  forgetAllDrafts,
  forgetDraft,
  isDraftKey,
  makeTextDraft,
  parseTextDraft,
  shouldRestoreDraft,
  textDraftKey,
} from "@/lib/textDrafts";

const NOW = Date.parse("2026-12-05T10:00:00Z");

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(seed));
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

describe("text kept on the device as it is typed", () => {
  it("is keyed by the field's own stable name", () => {
    expect(textDraftKey("feedback:abc")).toBe("mr.draft.feedback:abc");
    expect(textDraftKey("  ")).toBeNull();
    expect(textDraftKey(null)).toBeNull();
  });

  it("fills an empty box with its unsent text", () => {
    const d = makeTextDraft("My knee is better", "", NOW);
    expect(shouldRestoreDraft(d, "")).toBe(true);
  });

  it("never overwrites text that changed since the person started typing", () => {
    const d = makeTextDraft("Old bio, edited", "Old bio", NOW);
    expect(shouldRestoreDraft(d, "Old bio")).toBe(true);
    expect(shouldRestoreDraft(d, "A newer bio saved elsewhere")).toBe(false);
  });

  it("keeps nothing when typing went back to where it started", () => {
    expect(draftWorthKeeping("", "")).toBe(false);
    expect(draftWorthKeeping("Old bio ", "Old bio")).toBe(false);
    expect(shouldRestoreDraft(makeTextDraft("   ", "", NOW), "")).toBe(false);
  });

  it("is ignored when stale, from the future or malformed", () => {
    expect(parseTextDraft(JSON.stringify(makeTextDraft("x", "", NOW - TEXT_DRAFT_MAX_AGE_MS - 1)), NOW)).toBeNull();
    expect(parseTextDraft(JSON.stringify(makeTextDraft("x", "", NOW + 5 * 60_000)), NOW)).toBeNull();
    expect(parseTextDraft("{nope", NOW)).toBeNull();
    expect(parseTextDraft(JSON.stringify({ v: 1, base: "", at: NOW }), NOW)).toBeNull();
    expect(parseTextDraft(JSON.stringify(makeTextDraft("x", "", NOW - 1000)), NOW)?.v).toBe("x");
  });

  it("prunes only expired drafts, never other keys", () => {
    const fresh = JSON.stringify(makeTextDraft("a", "", NOW));
    const old = JSON.stringify(makeTextDraft("b", "", NOW - TEXT_DRAFT_MAX_AGE_MS - 1));
    expect(
      expiredDraftKeys(
        [
          ["mr.draft.a", fresh],
          ["mr.draft.b", old],
          ["mr.cookieConsent", "{}"],
        ],
        NOW
      )
    ).toEqual(["mr.draft.b"]);
  });
});

describe("drafts belong to one account on one device", () => {
  it("covers the session note's own drafts too", () => {
    expect(NOTE_DRAFT_PREFIX_SHARED).toBe(NOTE_DRAFT_KEY_PREFIX);
    expect(isDraftKey("mr.draft.x")).toBe(true);
    expect(isDraftKey(`${NOTE_DRAFT_KEY_PREFIX}abc`)).toBe(true);
    expect(isDraftKey("mr.finishedSessions")).toBe(false);
  });

  it("are wiped when another account signs in, kept for the same one", () => {
    expect(draftsBelongToSomeoneElse("user-a", "user-b")).toBe(true);
    expect(draftsBelongToSomeoneElse("user-a", "user-a")).toBe(false);
    expect(draftsBelongToSomeoneElse(null, "user-a")).toBe(false);
    expect(draftsBelongToSomeoneElse("user-a", null)).toBe(false);
  });

  it("sign-out forgets every draft and nothing else", () => {
    const s = memoryStorage({ "mr.draft.a": "1", [`${NOTE_DRAFT_KEY_PREFIX}x`]: "2", "mr.cookieConsent": "3" });
    forgetAllDrafts(s);
    expect(s.length).toBe(1);
    expect(s.getItem("mr.cookieConsent")).toBe("3");
  });

  it("a sent field forgets only its own draft", () => {
    const s = memoryStorage({ "mr.draft.a": "1", "mr.draft.b": "2" });
    forgetDraft("a", s);
    expect(s.getItem("mr.draft.a")).toBeNull();
    expect(s.getItem("mr.draft.b")).toBe("2");
  });
});
