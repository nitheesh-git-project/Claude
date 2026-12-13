import { describe, expect, it } from "vitest";
import { googleErrorWords } from "./googleErrorWords";

describe("googleErrorWords", () => {
  it("says nothing for no error", () => {
    expect(googleErrorWords(null)).toBeNull();
    expect(googleErrorWords("  ")).toBeNull();
  });

  it.each([
    ["invalid_grant", /no longer accepts/],
    ["Request had insufficient authentication scopes.", /permission is missing/],
    ["Rate Limit Exceeded", /slow down/],
    ["Not Found", /couldn't find/],
    ["fetch failed: ETIMEDOUT", /didn't answer in time/],
    ["something new", /turned the request down/],
  ])("%s", (raw, plain) => {
    expect(googleErrorWords(raw)!.plain).toMatch(plain);
  });

  it("names the row's own button, or who to ask when there is none", () => {
    expect(googleErrorWords("invalid_grant", "Retry")!.next).toMatch(/Then press Retry\.$/);
    expect(googleErrorWords("Not Found", null)!.next).toMatch(/^Ask an admin who manages Settings/);
  });
});
