# HANDOFF

**Branch:** `claude/epic-volta-kwvfxm` -> PR to `staging` (stats piece 3).

## Done
- `/stats` gains Catalog, Trust and Health tabs behind the door (8 tabs).
- Maths in `src/lib/statsCatalogTrustHealth.ts` (tested): catalogue use,
  home visits by area, waitlist, promo use; risk flags, complaints, data
  requests, deletions, trusted codes, consents; six health checks with a
  status word (emails, WhatsApp, checkout errors, video links, checkout
  speed, safety scan).
- Each tab reads its own tables only when shown, only counted columns
  (`loadStats{Catalog,Trust,Health}Inputs` in `statsDataServer.ts`).
- e2e: SD-005 walks the new tabs; SD-010 covers them for no names/emails.
- Docs: ops-security "The stats page door", PRODUCT-GUIDE stats paragraph.

## Next
- CI green -> `git rm HANDOFF.md` -> owner merges.
- Later: point stats.moverestorephysio.com at `/stats`.
