import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_MESSAGE, SERVICE_DOWN_MESSAGE, signInErrorMessage, UNREACHABLE_MESSAGE } from "./networkError";
import { AUTH_DEADLINE_MS, fetchWithAuthDeadline } from "./supabase/authDeadline";

type Fetch = typeof fetch;

/** A page whose requests are answered by `answer`, with the guard installed. */
async function page(answer: (url: string) => Promise<Response>, onLine = true) {
  vi.resetModules();
  const win = { fetch: vi.fn((url: string) => answer(url)) as unknown as Fetch, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", { onLine });
  const status = await import("./networkStatus");
  status.installNetworkGuard();
  return { win, status };
}
const dead = () => Promise.reject(new TypeError("Failed to fetch"));

describe("the network guard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does not call a person offline when our own site still answers", async () => {
    const { win, status } = await page((url) => (url === "/icon.png" ? Promise.resolve(new Response()) : dead()));
    await expect(win.fetch("https://db.test/auth/v1/token")).rejects.toThrow(UNREACHABLE_MESSAGE);
    expect(status.isOfflineNow()).toBe(false);
  });

  it("says offline when our own site does not answer either, until a request gets through", async () => {
    let up = false;
    const { win, status } = await page(() => (up ? Promise.resolve(new Response()) : dead()));
    await expect(win.fetch("https://db.test/x")).rejects.toThrow(OFFLINE_MESSAGE);
    expect(status.isOfflineNow()).toBe(true);
    up = true;
    await win.fetch("/anything");
    expect(status.isOfflineNow()).toBe(false);
  });

  it("asks our site once for requests that die together", async () => {
    let asked = 0;
    const { win } = await page((url) => {
      if (url !== "/icon.png") return dead();
      asked++;
      return Promise.resolve(new Response());
    });
    await Promise.allSettled([1, 2, 3].map((n) => win.fetch(`https://db.test/${n}`)));
    expect(asked).toBe(1);
  });
});

describe("the sign-in deadline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("gives up on an auth request nobody answers, in our words", async () => {
    const stop = new AbortController();
    const limit = vi.spyOn(AbortSignal, "timeout").mockReturnValue(stop.signal);
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_r, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason))));
    const wait = expect(fetchWithAuthDeadline("https://db.test/auth/v1/token")).rejects.toThrow(UNREACHABLE_MESSAGE);
    stop.abort(new DOMException("signal timed out", "TimeoutError"));
    await wait;
    expect(limit).toHaveBeenCalledWith(AUTH_DEADLINE_MS);
  });

  it("puts no limit on anything else, such as a photo upload", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", async () => new Response("ok"));
    await fetchWithAuthDeadline("https://db.test/storage/v1/object/avatars/a.png");
    expect(limit).not.toHaveBeenCalled();
  });
});

describe("signInErrorMessage", () => {
  it("keeps Supabase's own refusals and hides a server failure's code", () => {
    expect(signInErrorMessage({ message: "Invalid login credentials", status: 400 })).toBe("Invalid login credentials");
    expect(signInErrorMessage({ message: "HTTP 504", status: 504 })).toBe(SERVICE_DOWN_MESSAGE);
    expect(signInErrorMessage({ message: "{}", status: 503 })).toBe(SERVICE_DOWN_MESSAGE);
  });
});
