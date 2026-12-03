import { describe, expect, it } from "vitest";
import { firstNonTextField, numberFromRequest, optionalBoolean } from "./requestFields";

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

describe("numberFromRequest", () => {
  it("reads numbers and the text of numbers", () => {
    expect(numberFromRequest(15)).toBe(15);
    expect(numberFromRequest(12.5)).toBe(12.5);
    expect(numberFromRequest(" 40 ")).toBe(40);
    expect(numberFromRequest("-3")).toBe(-3);
    expect(numberFromRequest("0")).toBe(0);
  });

  it("refuses what Number() would have quietly turned into one", () => {
    for (const bad of [true, false, null, undefined, "", "  ", [], ["60"], {}, "1e2", "12abc", "Infinity", Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(numberFromRequest(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
