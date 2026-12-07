import { describe, expect, it } from "vitest";
import {
  NOTE_DRAFT_MAX_AGE_MS,
  draftIsNewer,
  noteDraftKey,
  noteVersion,
  parseNoteDraft,
  sameNoteContent,
} from "@/lib/sessionNotes";

const NOW = Date.parse("2026-12-05T10:00:00Z");

describe("a retried note save", () => {
  it("is the same save when only whitespace or blank fields differ", () => {
    expect(
      sameNoteContent(
        { data: { treated: "Neck mobilisation ", response: "Better", plan: "Progress" }, freeText: "" },
        { data: { treated: "Neck mobilisation", response: "Better", plan: "Progress", techniques: "" }, freeText: null }
      )
    ).toBe(true);
  });

  it("is a real edit when any word changed", () => {
    expect(
      sameNoteContent(
        { data: { treated: "Neck mobilisation", plan: "Progress" }, freeText: "" },
        { data: { treated: "Neck mobilisation", plan: "Review" }, freeText: "" }
      )
    ).toBe(false);
    expect(sameNoteContent({ data: { treated: "a" }, freeText: "x" }, { data: { treated: "a" }, freeText: "y" })).toBe(false);
  });

  it("answers with the latest version, so the next save is made against it", () => {
    expect(noteVersion({ created_at: "2026-12-05T09:00:00Z", updated_at: null })).toBe("2026-12-05T09:00:00Z");
    expect(noteVersion({ created_at: "2026-12-05T09:00:00Z", updated_at: "2026-12-05T09:30:00Z" })).toBe("2026-12-05T09:30:00Z");
  });
});

describe("the note kept on the device as it is typed", () => {
  const draft = {
    savedAt: NOW - 60_000,
    values: { treated: "Neck mobilisation", response: "Less stiff", unknown_field: "dropped" },
    freeText: "",
    summary: { whatWeDid: "We loosened your neck.", beforeNextTime: null },
  };

  it("is keyed per session", () => {
    expect(noteDraftKey("abc")).not.toBe(noteDraftKey("abd"));
  });

  it("reads back, dropping fields the note does not have", () => {
    const read = parseNoteDraft(JSON.stringify(draft), NOW);
    expect(read?.values).toEqual({ treated: "Neck mobilisation", response: "Less stiff" });
    expect(read?.summary.whatWeDid).toBe("We loosened your neck.");
  });

  it("is ignored when stale or malformed", () => {
    expect(parseNoteDraft(JSON.stringify({ ...draft, savedAt: NOW - NOTE_DRAFT_MAX_AGE_MS - 1 }), NOW)).toBeNull();
    expect(parseNoteDraft("{not json", NOW)).toBeNull();
    expect(parseNoteDraft(null, NOW)).toBeNull();
  });

  it("is offered only when typed after the saved note and different from it", () => {
    const read = parseNoteDraft(JSON.stringify(draft), NOW)!;
    const blankSummary = { whatWeDid: null, beforeNextTime: null };
    // No note saved yet: the draft is the only copy.
    expect(draftIsNewer(read, { versionMs: null, data: {}, freeText: "", summary: blankSummary })).toBe(true);
    // The note was saved after the draft was typed: that save sent it.
    expect(draftIsNewer(read, { versionMs: NOW, data: {}, freeText: "", summary: blankSummary })).toBe(false);
    // Saved before, with exactly these words: nothing to bring back.
    expect(
      draftIsNewer(read, {
        versionMs: NOW - 120_000,
        data: { treated: "Neck mobilisation", response: "Less stiff" },
        freeText: "",
        summary: { whatWeDid: "We loosened your neck.", beforeNextTime: null },
      })
    ).toBe(false);
  });
});
