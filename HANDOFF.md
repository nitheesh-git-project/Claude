# Handoff

## Goal
Keep context across sessions: reload this file on every session start, resume, /clear and auto-compact.

## Current state
SessionStart hook and CLAUDE.md rules are in and pushed. This file is now committed on the working branch.

## Files involved
- .claude/settings.json (SessionStart hook, matcher startup|resume|compact|clear)
- CLAUDE.md (handoff rule, chat-style rule)
- .gitignore (HANDOFF.md entry removed)

## What changed
- Hook prints HANDOFF.md when present.
- Rules: update after milestones, commit and push it, git rm before merge to staging.
- Chat style: friendly, short, simple English.

## What failed and why (do not repeat)
- Nothing failed. Note: the hook may need /hooks opened once or a restart to go live.

## Next step
Check the hook fires in a fresh session. No PR opened; none requested.
