import { describe, expect, it } from "vitest";
import { appendDictation } from "./dictation";

describe("dictated words", () => {
  it("start a blank field with a capital, and join on after a comma or a full stop", () => {
    expect(appendDictation("", "lumbar mobilisation")).toBe("Lumbar mobilisation");
    expect(appendDictation("Lumbar mobilisation", "glute activation")).toBe("Lumbar mobilisation, glute activation");
    expect(appendDictation("Pain eased.", "walked better")).toBe("Pain eased. walked better");
    expect(appendDictation("Kept", "   ")).toBe("Kept");
  });
});
