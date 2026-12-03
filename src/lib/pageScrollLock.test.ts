import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A document with only what the lock touches, so the counting can be tested
// without a browser.
function fakeDocument() {
  const listeners: Record<string, number> = {};
  const doc = {
    documentElement: { style: { overflow: "" } },
    body: { style: { overflow: "" } },
    addEventListener: vi.fn((type: string) => {
      listeners[type] = (listeners[type] ?? 0) + 1;
    }),
    removeEventListener: vi.fn((type: string) => {
      listeners[type] = (listeners[type] ?? 0) - 1;
    }),
  };
  return { doc, listeners };
}

async function freshModule() {
  vi.resetModules();
  return await import("./pageScrollLock");
}

describe("lockPageScroll", () => {
  let fake: ReturnType<typeof fakeDocument>;
  beforeEach(() => {
    fake = fakeDocument();
    vi.stubGlobal("document", fake.doc);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("locks the page and puts back what was there", async () => {
    const { lockPageScroll } = await freshModule();
    fake.doc.body.style.overflow = "scroll";
    const release = lockPageScroll();
    expect(fake.doc.body.style.overflow).toBe("hidden");
    expect(fake.doc.documentElement.style.overflow).toBe("hidden");
    release();
    expect(fake.doc.body.style.overflow).toBe("scroll");
    expect(fake.doc.documentElement.style.overflow).toBe("");
  });

  it("stays locked until the LAST holder lets go, whichever order they close in", async () => {
    const { lockPageScroll } = await freshModule();
    const first = lockPageScroll();
    const second = lockPageScroll();
    first(); // the outer one closes first
    expect(fake.doc.body.style.overflow, "the inner overlay is still open").toBe("hidden");
    second();
    expect(fake.doc.body.style.overflow).toBe("");
    // and the other way round
    const a = lockPageScroll();
    const b = lockPageScroll();
    b();
    expect(fake.doc.body.style.overflow).toBe("hidden");
    a();
    expect(fake.doc.body.style.overflow).toBe("");
  });

  it("is harmless to release twice", async () => {
    const { lockPageScroll } = await freshModule();
    const a = lockPageScroll();
    const b = lockPageScroll();
    a();
    a();
    expect(fake.doc.body.style.overflow, "b still holds the page").toBe("hidden");
    b();
    expect(fake.doc.body.style.overflow).toBe("");
  });

  it("adds the touch guard once for any number of menus and removes it with the last", async () => {
    const { lockPageScroll } = await freshModule();
    const menu1 = lockPageScroll({ guardTouch: true });
    const menu2 = lockPageScroll({ guardTouch: true });
    expect(fake.listeners.touchmove).toBe(1);
    expect(fake.listeners.touchstart).toBe(1);
    menu1();
    expect(fake.listeners.touchmove, "one menu still open").toBe(1);
    menu2();
    expect(fake.listeners.touchmove).toBe(0);
    expect(fake.listeners.touchstart).toBe(0);
  });

  it("does not put the touch guard on a plain dialog", async () => {
    const { lockPageScroll } = await freshModule();
    const release = lockPageScroll();
    expect(fake.doc.addEventListener).not.toHaveBeenCalled();
    release();
  });

  it("does nothing on the server", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("document", undefined);
    const { lockPageScroll } = await freshModule();
    expect(() => lockPageScroll()()).not.toThrow();
  });
});
