import { describe, it, expect } from "vitest";
import { DEFAULT_PAGE_SIZE, pagerIsUseful } from "@/lib/usePagedList";

describe("pagerIsUseful", () => {
  it("draws no paging bar under a list that fits one default page", () => {
    expect(pagerIsUseful({ total: 1, pageCount: 1 })).toBe(false);
    expect(pagerIsUseful({ total: DEFAULT_PAGE_SIZE, pageCount: 1 })).toBe(false);
  });

  it("keeps it for a longer list even when a big page size fits it all", () => {
    // Otherwise choosing "50 per page" would remove the only way back to 10.
    expect(pagerIsUseful({ total: DEFAULT_PAGE_SIZE + 1, pageCount: 1 })).toBe(true);
  });

  it("keeps it whenever there is another page", () => {
    expect(pagerIsUseful({ total: 4, pageCount: 2 })).toBe(true);
  });
});
