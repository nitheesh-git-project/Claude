#!/usr/bin/env node
// PreToolUse hook for the Supabase MCP tools.
//
// Staging (project hqhhnkjkrpyhudmgmawm) holds throwaway test data and the
// owner has approved it for any SQL or tool call (CLAUDE.md, Environments),
// so calls aimed at it are allowed without a permission prompt.
// Production (project cfyduzcvrnpmwfnoawuv) holds real patients: calls aimed
// at it always ask, whatever the permission mode. Anything else (no
// project_id, an unknown project) falls through to the normal rules.
const STAGING = "hqhhnkjkrpyhudmgmawm";
const PRODUCTION = "cfyduzcvrnpmwfnoawuv";

let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let projectId = "";
  try {
    projectId = String(JSON.parse(raw)?.tool_input?.project_id ?? "");
  } catch {
    process.exit(0);
  }
  let decision = null;
  if (projectId === STAGING) {
    decision = ["allow", "Staging Supabase is a throwaway test database; approved for SQL without asking."];
  } else if (projectId === PRODUCTION) {
    decision = ["ask", "Production Supabase holds real patients; never write to it."];
  }
  if (decision) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: decision[0],
          permissionDecisionReason: decision[1],
        },
      }),
    );
  }
  process.exit(0);
});
