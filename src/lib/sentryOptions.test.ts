import { afterEach, describe, expect, it, vi } from "vitest";
import { sharedSentryOptions } from "./sentryOptions";

afterEach(() => vi.unstubAllEnvs());

describe("sharedSentryOptions", () => {
  it("sends nothing without a DSN", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    const o = sharedSentryOptions();
    expect(o.enabled).toBe(false);
    expect(o.dsn).toBeUndefined();
  });

  it("is on with a DSN, errors only, and never sends personal data", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", " https://key@o0.ingest.sentry.io/0 ");
    const o = sharedSentryOptions();
    expect(o.enabled).toBe(true);
    expect(o.dsn).toBe("https://key@o0.ingest.sentry.io/0");
    expect(o.sendDefaultPii).toBe(false);
    expect(o.tracesSampleRate).toBe(0);
    expect(o.beforeSend({ user: { email: "a@b.co" }, message: "x a@b.co" })).toEqual({ message: "x [email]" });
    expect(o.beforeBreadcrumb({ category: "console", message: "x" })).toBeNull();
  });
});
