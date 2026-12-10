# Handoff: stats page, piece 1 (Overview + Money)

Branch `claude/epic-volta-kwvfxm`, off `staging` after PR #202 (the door) merged.

## Done
- `/stats` behind its door now shows the real page: Overview and Money tabs,
  ranges 7d / 30d / 90d / 12m, all plain links (`?tab=&range=`).
- Maths: `src/lib/statsOverview.ts` (+ test) reuses `moneyByBucketFor`,
  `packageRevenueInRange`, `gatewayFeePaise`, `operatingResult`, no-show and
  cancellation rates. Rows: `src/lib/statsDataServer.ts`, prepared the way the
  admin dashboard prepares them. Any failed read -> "We couldn't read the figures".
- UI: `src/app/stats/StatsBoard.tsx`, `StatsBars.tsx`, `StatsCloseDoor.tsx`
  (`StatsComingSoon` is gone).
- lint, 4130 unit tests and the build pass. A standalone check against staging
  passed: axe on every tab and range, links, the table view, closing the door,
  and the figures matched SQL.
- e2e `stats-door.spec.ts` SD-005 updated, SD-009 added; docs updated.

## Next step
- Open a PR to `staging`, watch CI, merge when green, and `git rm` this file first.
- Later pieces: People / Sessions / Live, then Catalog / Trust / Health.
