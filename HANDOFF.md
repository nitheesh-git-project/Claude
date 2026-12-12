# HANDOFF

## Goal
Stats page (/stats) Phase 1 UX: loading skeleton + progress bar, Edit mode for Overview,
PDF report in the data-export format, refresh button, distinct empty/error/off states,
GA freshness + "All times IST", drop the bell/mail buttons. One PR into staging.

## Current state
Code written on `claude/epic-volta-kwvfxm` (from staging d1cc3e30); tsc + eslint clean.
Release PR nitheesh-git-project/Claude#217 (staging -> main, GA OAuth) is open and watched;
the owner merges it. Live /stats says "GA isn't connected" until it merges.

## Files involved
src/app/stats/{page,BentoBoard,BentoBlocks,BoardSkeleton}.tsx, stats-bento.css,
src/lib/statsBento.ts (HomeLayout fns), statsBentoBlocks.ts (empty tone, statsReportRows),
statsBentoLive.ts (GA subtitle), googleAnalytics{Report,Server}.ts (asOfMs),
statsDoorServer.ts (checkStatsDoorPass), rateLimit.ts (statsReport),
src/app/api/stats-report/route.ts (new).

## What changed
- Skeleton is a Suspense fallback INSIDE page.tsx, after the door checks: a loading.tsx
  would start streaming and turn the requireAdmin 404 into a 200 (SD spec asserts 404).
- PDF = buildTablePdf (same letterhead/table as admin exports); route re-reads figures from
  filters, initials only. CSV stays client-side.
- Home layout in localStorage `mr-stats-home`; old `mr-stats-pins` migrated.

## What failed and why (do not repeat)
- (none yet)

## Next step
Unit tests (statsBento.test.ts layout + report rows), e2e stats-door.spec.ts additions,
docs (ops-security.md stats section, e2e/README, coverage manifest if needed), run
npm run lint && npm test, screen-walk on local stack, push, PR to staging.
