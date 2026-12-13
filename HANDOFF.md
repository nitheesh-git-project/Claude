# Handoff

**Branch:** `claude/risk-cases-179714625513789` (from staging b090ccecf). PR to staging opened after the
owner's go-ahead.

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

## Done: admin audit fixes (7 items, commit 2)
- Risk pattern rules explained (`explainPatternRule`), with anchor links to
  the flagged-messages / contact-reveal lists.
- Refunds "Need a look": `refundAttention.ts` steps + link; Transactions
  "Refund failed" chip links there.
- Money overview names whose share is missing (`unsplitGroups`).
- Email / WhatsApp failed rows say what to do; WhatsApp shows friendly names.
- System Health: Google errors in plain words (`googleErrorWords.ts`), raw
  under Details; balance mismatches name the patient.
- Specs: `admin-refund-steps.spec.ts`, RSK-007. Staging walk passed.

## Next step
- PR to staging is open (owner OK'd). Watch CI; fix reds from the failure
  bundle. `git rm HANDOFF.md` before it merges.
