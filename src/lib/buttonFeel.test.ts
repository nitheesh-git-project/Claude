import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// docs/rules/frontend.md, "One way for a button to look, move and answer".
const SRC = join(__dirname, "..");

function tsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsx(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []
  );
}
const files = tsx(SRC).map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }));

describe("how a button answers", () => {
  it("draws on/off with SwitchButton, never by hand", () => {
    // The weekly schedule's switch is a word ("Working" / "Off"), and the
    // cookie card's sits on its own dark ground. The tutorial scene is a
    // drawing of the screen, not a control.
    const own = ["components/SwitchButton.tsx", "components/roster/WeeklyScheduleEditor.tsx", "components/system/Analytics.tsx", "components/tutorial/therapistScenes.tsx"];
    const drawn = files
      .filter((f) => !own.includes(f.name))
      .filter((f) => f.text.includes('role="switch"') || /absolute top-0\.5 (h-\d w-\d|size-\d) rounded-full bg-white/.test(f.text));
    expect(drawn.map((f) => f.name)).toEqual([]);
  });

  it("never lifts or grows a control under the pointer", () => {
    // The team page is the owner's to finish; the others move something that
    // is not itself the control, or a round button that only grows in place.
    const allowed = ["components/TeamTherapistPopup.tsx", "components/ScrollHint.tsx", "components/Navbar.tsx"];
    const lifts = files
      .filter((f) => !allowed.includes(f.name))
      .filter((f) => /whileHover=/.test(f.text) || /(?<![\w-])hover:-translate-y-/.test(f.text));
    expect(lifts.map((f) => f.name)).toEqual([]);
  });

  it("gives every button the hand cursor, a fade and a press in the base layer", () => {
    const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
    expect(css).toMatch(/@custom-variant hover/);
    expect(css).toMatch(/cursor: pointer/);
    expect(css).toMatch(/:active \{\s*scale: 0\.98/);
  });
});
