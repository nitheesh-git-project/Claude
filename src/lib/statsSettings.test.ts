import { describe, expect, it } from "vitest";
import { parseAdminSettings } from "./adminSettings";
import { buildSettingsInUse } from "./statsSettings";

const off = { state: "not-set-up" };
const inputs = (more: Record<string, unknown> = {}) => ({ settings: parseAdminSettings(null), goals: null, ga: off, gsc: off, visits: [], ...more }) as unknown as Parameters<typeof buildSettingsInUse>[0];

describe("settings in use", () => {
  it("gives every setting a name, a value and what it changes", () => {
    const groups = buildSettingsInUse(inputs())!;
    const rows = groups.flatMap((g) => g.rows);
    expect(rows.length).toBeGreaterThan(8);
    for (const r of rows) for (const text of [r.name, r.value, r.changes]) expect(text, r.name).toMatch(/\S/);
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
    expect(JSON.stringify(groups)).not.toMatch(/undefined|NaN|null/);
  });

  it("says a source failed apart from one that was never connected", () => {
    const value = (ga: unknown) => JSON.stringify(buildSettingsInUse(inputs({ ga })));
    expect(value({ state: "unreadable" })).not.toBe(value(off));
  });

  it("is unknown when the settings could not be read, never the defaults passed off as the clinic's", () => {
    expect(buildSettingsInUse(inputs({ settings: null }))).toBeNull();
  });
});
