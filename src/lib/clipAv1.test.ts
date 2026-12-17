import { describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AV1_TYPE, H264_TYPE, av1File, preferAv1, withAv1 } from "@/lib/clipPlayback";

describe("AV1 clip files", () => {
  it("names the AV1 copy beside the H.264 file", () => {
    expect(av1File("/videos/scenes/consult-talk-1080.mp4")).toBe("/videos/scenes/consult-talk-1080.av1.mp4");
  });

  it("lists each file's AV1 copy just before it, under the same media query", () => {
    expect(withAv1([{ src: "/v/a-720.mp4", media: "(max-width: 767.98px)" }, { src: "/v/a-1080.mp4" }])).toEqual([
      { src: "/v/a-720.av1.mp4", media: "(max-width: 767.98px)", type: AV1_TYPE },
      { src: "/v/a-720.mp4", media: "(max-width: 767.98px)", type: H264_TYPE },
      { src: "/v/a-1080.av1.mp4", type: AV1_TYPE },
      { src: "/v/a-1080.mp4", type: H264_TYPE },
    ]);
  });

  it("picks the AV1 copy in the browser only when it says it plays AV1", () => {
    expect(preferAv1("/v/a-720.mp4", () => "probably")).toBe("/v/a-720.av1.mp4");
    expect(preferAv1("/v/a-720.mp4", () => "maybe")).toBe("/v/a-720.mp4");
    expect(preferAv1("/v/a-720.mp4", () => "")).toBe("/v/a-720.mp4");
    expect(preferAv1("", () => "probably")).toBe("");
  });

  it("ships a smaller AV1 copy of every clip file on the site", () => {
    // A <source> that 404s falls through to the next one, so a missing copy
    // would not break a page -- it would quietly cost the visitor the wait.
    const root = join(process.cwd(), "public", "videos");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
      (f) => f.endsWith(".mp4") && !f.endsWith(".av1.mp4")
    );
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) {
      const h264 = statSync(join(root, f)).size;
      const av1 = statSync(join(root, av1File(f)), { throwIfNoEntry: false })?.size;
      expect(av1, `${f} has no AV1 copy`).toBeDefined();
      expect(av1!, `${f}: AV1 copy is not smaller`).toBeLessThan(h264);
    }
  });
});
