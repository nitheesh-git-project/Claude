import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// docs/rules/frontend.md, "A form says `method=\"post\"`".
const SRC = join(__dirname, "..");

function tsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsx(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []
  );
}

// These name their own input, so a form using one sends it.
const NAMED_FIELD = /\bname=["{]|<(PasswordField|ConfirmPasswordField|EmailField|PhoneNumberField)\b/;

describe("a form submitted before its page has loaded", () => {
  it("never puts what was typed in the address bar", () => {
    const withForms = tsx(SRC)
      .map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }))
      .filter((f) => /<form\b/.test(f.text) && NAMED_FIELD.test(f.text));
    expect(withForms.length).toBeGreaterThan(10);
    const offenders = withForms.filter((f) =>
      (f.text.match(/<form\b[^>]*/g) ?? []).some((tag) => !/method="post"/.test(tag))
    );
    expect(offenders.map((f) => f.name)).toEqual([]);
  });
});
