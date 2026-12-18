# HANDOFF: move hosting to Cloudflare Workers

Branch `claude/cloudflare-move` -> draft PR into `staging`. Goal: site on
Cloudflare before the Vercel Pro trial ends (~2026-12-31). Owner switches the
domain only after saying yes. Remove this file before the PR merges.

Done: Next 16.5.3, OpenNext adapter + wrangler, `wrangler.jsonc` (staging +
production Workers, R2/D1/Images), `open-next.config.ts`, cf-connecting-ip
rate-limit trust (+ tests), `docs/CLOUDFLARE.md`.

Not yet run here: `npm ci`, `npm run verify`, `npm run cf:build` (the session
had no installed packages). CI on the PR covers lint/test/build.

Next step: `npm run cf:build`, check worker size and that `src/proxy.ts`
bundles; then a staging Worker on workers.dev once the owner has a Cloudflare
account; test sign-in, booking, a test payment; then the domain (owner's yes).
