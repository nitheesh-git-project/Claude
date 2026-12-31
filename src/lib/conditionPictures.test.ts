import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { CONDITION_PICTURE_DIR, CONDITION_PICTURES, conditionCardPicture } from "@/lib/conditionPictures";

const cover = { imageUrl: "https://example.test/cover.jpg", focalX: 20, focalY: 80 };

describe("condition card pictures", () => {
  it("shows the close-up with its own position, whatever the cover's focal point", () => {
    expect(conditionCardPicture("spine-and-back-conditions", cover)).toEqual({
      imageUrl: "/photos/conditions/spine.webp",
      focalX: null,
      focalY: null,
    });
  });

  it("keeps the uploaded cover, and its position, for a condition added later", () => {
    expect(conditionCardPicture("sports-injuries", cover)).toBe(cover);
    expect(conditionCardPicture("00000000-0000-0000-0000-000000000009", cover)).toBe(cover);
  });

  it("ships every listed picture, light enough not to hold back the page's videos", () => {
    for (const { file } of Object.values(CONDITION_PICTURES)) {
      const path = join(process.cwd(), "public", CONDITION_PICTURE_DIR, file);
      expect(existsSync(path), file).toBe(true);
      expect(statSync(path).size, file).toBeGreaterThan(4_000);
      expect(statSync(path).size, file).toBeLessThan(60_000);
    }
  });
});
