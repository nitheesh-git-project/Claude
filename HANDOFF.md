# HANDOFF — new home page (My Mix) + home page switch

Branch `claude/home-mix-179720095125243` (from staging e37a75e91). `git rm` this file
before the PR merges to `staging`.

## Done
- `/` renders `ClassicHome` (old `src/app/page.tsx`, unchanged) or `MixHome`
  from `site_settings.home_variant` (`classic` | `mix`, null = classic).
  Schema appended and applied to staging twice.
- Settings → Your website → Public site → **Home page** (`HomeVariantForm`):
  *Preview on this browser* (cookie `mr_home_preview` via
  `POST /api/admin/home-preview`; proxy rewrites `/` → dynamic `/home-preview`,
  which re-checks the admin) and *Make it live* (update-setting, confirm both
  ways). Mix is locked until videos: `MIX_HOME_VIDEOS_READY = false` →
  route 409, card explains.
- `src/components/home/mix/`: ConditionPicker (live catalogue tiles, radio
  group + arrows, phone swipe strip, quick-start card → `/book?category=` or
  `/book-home-visit?category=`), NumbersBand (real figures, count-up),
  MixSteps (video slots in preview only), ProgressCard (RecoveryGist sample),
  StoryBubbles (consented, ≤2), HomeFaq (first 4 of `readPublicFaqs`, shared
  with /faq), ClosingCta, Explore. Header shrink via `html[data-home="mix"]`.
- Tests: `homeMix.test.ts`, `homeVariant.test.ts`, sessionLengthCopy list;
  e2e `home-variant.spec.ts` (HOME-001..004, admin runner). Docs: public-site
  "The new home page", admin "Home page", index, e2e README, manifest.
- Verified locally against staging: verify green, axe clean on `/` (mix,
  desktop, phone, dark), picker clicks, header 64→56.

## Next step
1. PR into `staging` (owner merges); watch CI, fix red.
2. Task: page-by-page audit of the other public pages → list for approval,
   separate PR. Include: benefit numbers "01–06" fail contrast on phone
   (shared `RealBenefitsList`).
3. When the 3 Pexels links arrive (V7 booking on phone, V5 assessment
   close-up, V6 exercising at home): add as muted looping clips with posters
   in `MixSteps`, set `MIX_HOME_VIDEOS_READY = true`, update HOME-003/004.
