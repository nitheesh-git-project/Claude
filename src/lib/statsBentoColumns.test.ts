import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A column the stats page asks for that is not in schema.sql fails the whole
// read, and the card then says "we couldn't read this one" for ever: two money
// cards did exactly that. So every column named in a `.from().select()` there
// has to exist in the file the database is built from.

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const schema = read("supabase/schema.sql").replace(/--.*$/gm, "");
const source = read("src/lib/statsBentoServer.ts");

/** Every column a table is given: its create block, then each `add column`. */
function columnsOf(table: string): Set<string> {
  const out = new Set<string>();
  const create = new RegExp(`create table (?:if not exists )?(?:public\\.)?${table}\\s*\\(([\\s\\S]*?)\\n\\s*\\);`, "gi");
  for (const m of schema.matchAll(create)) for (const line of m[1].split("\n")) {
    const name = /^\s*"?([a-z_][a-z0-9_]*)"?\s+[a-z]/i.exec(line)?.[1];
    if (name) out.add(name);
  }
  const alter = new RegExp(`alter table (?:if exists )?(?:only )?(?:public\\.)?${table}\\b([\\s\\S]*?);`, "gi");
  for (const m of schema.matchAll(alter)) for (const c of m[1].matchAll(/add column (?:if not exists )?"?([a-z_][a-z0-9_]*)"?/gi)) out.add(c[1]);
  return out;
}

const apptSelect = /const APPT_SELECT =\s*"([^"]+)"/.exec(source)![1];
const selects = [...source.matchAll(/\.from\("([a-z_]+)"\)\s*\.select\((?:"([^"]+)"|(APPT_SELECT))/g)].map((m) => ({ table: m[1], columns: (m[3] ? apptSelect : m[2]).split(",").map((c) => c.trim()) }));

describe("the stats page's reads", () => {
  it("finds them", () => {
    expect(selects.length).toBeGreaterThan(30);
    expect(selects.some((s) => s.table === "appointments")).toBe(true);
  });

  it.each(selects)("every column asked of $table is in schema.sql", ({ table, columns }) => {
    const known = columnsOf(table);
    expect(known.size, `${table} is not in schema.sql`).toBeGreaterThan(0);
    expect(columns.filter((c) => !known.has(c))).toEqual([]);
  });
});
