# HANDOFF

**Branch:** `claude/epic-volta-kwvfxm` -> PR to `staging` (stats piece 2).

## Done
- `/stats` gains People, Sessions and Live tabs behind the door.
- Maths in `src/lib/statsPeopleSessions.ts` (tested): people counts, booking
  states, weekday/time-of-day in IST, top treatments, today's timeline (rows
  for overlapping sessions), a nameless activity feed.
- Shared chart parts moved to `src/app/stats/StatsParts.tsx`; colours pass
  axe (dark text on teal/amber, white only on indigo-600).
- Live re-reads every 60 s while visible (`StatsLiveRefresh.tsx`).
- e2e: SD-005 walks the new tabs; SD-010 checks no QA name/email leaks.
- Docs: ops-security "The stats page door", PRODUCT-GUIDE stats paragraph.

## Next
- CI green -> `git rm HANDOFF.md` -> owner merges.
- Piece 3: Catalog / Trust / Health tabs.
- Later: point stats.moverestorephysio.com at `/stats`.
