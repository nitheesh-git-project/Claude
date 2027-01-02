# Handoff: the new stats page

**Goal.** Rebuild `/stats` as approved ("Stats page redesign"): who visited
today, from where, what they did, who registered; labelled graphs with dates;
the settings in use; the same on a phone.

**Done, on `claude/epic-volta-kwvfxm`.**
- Visit record: `site_visits`, `/api/visit`, `VisitRecorder.tsx`,
  `src/lib/visitRecord.ts`. Only people who accept analytics cookies are
  followed; 90 days; cookie policy version `2027-01-02`.
- Today, Visitors, Registrations, Dashboard, Reports, Settings in use; phone
  bottom bar; one way of counting visits (`statsVisits.ts`).
- Docs, unit tests, `stats-door` (SD-001 to SD-025) and `analytics-consent`
  (AC-012) updated. `supabase/schema.sql` is applied to staging, twice.
- Also carries the fix for six condition films missing on the live site.

**Next step.** Open the PR into `staging` when the owner asks. Remove this
file in that PR. CI there is the regression run.

**After release.** Production gets the table with the owner's merge to `main`.
Everybody is asked about cookies once more.
