# Handoff

**Branch:** `claude/risk-cases-179714625513789` (from staging b090ccecf). No PR yet: the
owner asked to be consulted before one is opened.

## Done: Risk signals as cases
- `src/lib/riskCases.ts` (+ test): group a subject's signals into one case,
  plain-English explanation, fix links to owning screens, close reasons,
  `resolutionFor` re-check.
- `src/lib/riskAutoResolve.ts`: sweep's first step closes fixed cases
  (`resolved`, review row with null reviewer). Schema widened at the end of
  `schema.sql`; applied twice on staging. Production gets it via the owner's
  main merge (schema-apply workflow).
- Risk tab redesigned (`RiskSignalsTab.tsx`), review route takes `reason`,
  close form renders for full scope only, System Health findings carry hints
  and links.
- `e2e/risk-cases.spec.ts` (RSK-004..006, disposable stack only); a staging
  screen walk passed with a throwaway admin (deleted).

## Next step
- Admin-dashboard audit the owner asked for: list every warning/flag that
  doesn't say what's wrong or how to fix it. Report the list; fix after OK.
- Ask the owner before opening the PR to staging. `git rm HANDOFF.md` before
  it merges.
