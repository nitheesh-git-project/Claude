import { describe, expect, it } from "vitest";
import { addWatchLine, clearWatchLines, readWatchLines, watchPrefill, watchStorageKey, type WatchStorage } from "./watchLines";

function memory(): WatchStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("lines added to Anything to watch (QA G9 / L4)", () => {
  it("keeps a line across a refresh, once, in the order added", () => {
    const store = memory();
    addWatchLine(store, "run-1", "Safety question answered yes: chest pain.");
    addWatchLine(store, "run-1", "Stopped for a near-fall.");
    addWatchLine(store, "run-1", "Safety question answered yes: chest pain.");
    expect(readWatchLines(store, "run-1")).toEqual(["Safety question answered yes: chest pain.", "Stopped for a near-fall."]);
  });

  it("keeps each run's lines apart and clears only the run asked", () => {
    const store = memory();
    addWatchLine(store, "run-1", "one");
    addWatchLine(store, "run-2", "two");
    clearWatchLines(store, "run-1");
    expect(readWatchLines(store, "run-1")).toEqual([]);
    expect(readWatchLines(store, "run-2")).toEqual(["two"]);
  });

  it("never throws: a missing, full or garbled store reads as no lines and still returns the line added", () => {
    expect(readWatchLines(null, "run-1")).toEqual([]);
    expect(addWatchLine(null, "run-1", "kept in the page")).toEqual(["kept in the page"]);
    const broken: WatchStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readWatchLines(broken, "run-1")).toEqual([]);
    expect(addWatchLine(broken, "run-1", "still returned")).toEqual(["still returned"]);
    expect(() => clearWatchLines(broken, "run-1")).not.toThrow();
    const garbled = memory();
    garbled.data.set(watchStorageKey("run-1"), "{not json");
    expect(readWatchLines(garbled, "run-1")).toEqual([]);
    garbled.data.set(watchStorageKey("run-1"), JSON.stringify([1, null, "ok", "  "]));
    expect(readWatchLines(garbled, "run-1")).toEqual(["ok"]);
  });

  it("bounds what is kept and builds the note's starting text", () => {
    const store = memory();
    for (let i = 0; i < 30; i++) addWatchLine(store, "run-1", `line ${i}`);
    expect(readWatchLines(store, "run-1")).toHaveLength(12);
    expect(addWatchLine(memory(), "run-2", "x".repeat(900))[0]).toHaveLength(300);
    expect(watchPrefill([])).toBeNull();
    expect(watchPrefill(["a.", "b."])).toBe("a. b.");
  });
});
