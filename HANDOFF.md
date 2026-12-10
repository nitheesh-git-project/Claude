# HANDOFF: Bento /stats rebuild

Branch `claude/epic-volta-kwvfxm`, PR to `staging`. `git rm` this file before merge.

## Done (this PR)
- `/stats` behind the door is now the chosen "Final 4 · Bento" canvas: labelled
  sidebar of 9 sections with badges, Staging/Production label + "Test data"
  chip, Live pill, dark mode, range/mode/country filters for every widget,
  per-widget funnel override (`?f_<id>=mode.country`), Add widget (pins in
  localStorage), Create report (PDF via print, CSV zip one file per section).
- 56 widgets as pure builders (`src/lib/statsBento*.ts`), one renderer
  (`src/app/stats/BentoBlocks.tsx`), shell `BentoBoard.tsx`.
- Each source reads alone; only its widgets grey out when unreadable.
- Names are initials (server-side). GA-only widgets say GA read access is missing.
- Old tab components and `statsPeopleSessions` / `statsCatalogTrustHealth` removed.
- Tests: `statsBento.test.ts`; e2e `stats-door.spec.ts` SD-005/009/010 rewritten.
- Docs: ops-security "The stats page door", PRODUCT-GUIDE, COVERAGE, e2e README.

## Next
1. Watch CI on the PR, fix reds, `git rm HANDOFF.md`, report green; owner merges.
2. Follow-up PR: admin-only, logged name reveal (append-only reveal table with
   RLS + trigger, API behind `requireAdminScope`, eye buttons on name widgets).
3. Optional: GA4 Data API for visitor locations/sources (needs a server-only
   key and property id from the owner).
