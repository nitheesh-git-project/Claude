import { describe, expect, it } from "vitest";
import { ADDRESS_LIMIT_ERROR, MAX_SAVED_ADDRESSES, canAddAddress } from "./savedAddresses";

describe("saved addresses", () => {
  it("keeps five", () => {
    expect(MAX_SAVED_ADDRESSES).toBe(5);
    expect(canAddAddress(0)).toBe(true);
    expect(canAddAddress(4)).toBe(true);
    expect(canAddAddress(5)).toBe(false);
    expect(canAddAddress(9)).toBe(false);
  });

  it("says how to make room", () => {
    expect(ADDRESS_LIMIT_ERROR).toBe("You can save up to 5 addresses. Remove one to add another.");
  });
});
