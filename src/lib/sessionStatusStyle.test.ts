import { describe, expect, it } from "vitest";
import { sessionStatusStyle } from "./sessionStatusStyle";

describe("a session status's colour", () => {
  it("is different for every status, and a no-show never looks completed", () => {
    const all = ["requested", "confirmed", "completed", "cancelled"].map((s) => sessionStatusStyle(s));
    all.push(sessionStatusStyle("completed", true), sessionStatusStyle("something-new"));
    expect(new Set(all).size).toBe(all.length);
  });
});
