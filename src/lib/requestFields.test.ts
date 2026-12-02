import { describe, expect, it } from "vitest";
import { firstNonTextField, optionalBoolean } from "./requestFields";

describe("firstNonTextField", () => {
  it("passes text, and fields that are missing or null", () => {
    expect(firstNonTextField({ a: "x", b: "", c: null }, ["a", "b", "c", "d"])).toBeNull();
  });

  it("names the first field that is not text", () => {
    for (const bad of [42, 0, true, false, {}, [], ["x"]]) {
      expect(firstNonTextField({ a: "ok", b: bad, c: 7 }, ["a", "b", "c"]), JSON.stringify(bad)).toBe("b");
    }
  });

  it("only looks at the fields it is asked about", () => {
    expect(firstNonTextField({ a: "ok", other: 42 }, ["a"])).toBeNull();
  });

  it("leaves a body that is not an object to the route's own checks", () => {
    for (const body of [null, undefined, "x", 3, []]) expect(firstNonTextField(body, ["a"])).toBeNull();
  });
});

describe("optionalBoolean", () => {
  it("reads true and false, and treats missing as missing", () => {
    expect(optionalBoolean(true)).toBe(true);
    expect(optionalBoolean(false)).toBe(false);
    expect(optionalBoolean(undefined)).toBeUndefined();
    expect(optionalBoolean(null)).toBeUndefined();
  });

  it("refuses text and numbers that only look like yes or no", () => {
    for (const bad of ["false", "true", "yes", 0, 1, {}, []]) expect(optionalBoolean(bad), JSON.stringify(bad)).toBeNull();
  });
});
