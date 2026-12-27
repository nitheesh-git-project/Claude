# Branches: `staging` is the default, `main` is live

Two long-lived branches, and the difference between them is a real database
and real patients rather than a naming convention.

**`staging` is the default branch, and it is where everything lands.** A
feature branch opens its pull request against `staging`, and "merge" with no
branch named means merge to `staging`. It carries its own Supabase project, so
a mistake there costs a test fixture.

**`main` is live.** It is merged **by the owner, by hand, deliberately** --
never as part of finishing a piece of work, and never by an agent. A merge to
`main` is a release: it reaches the deployed site, the production Supabase
project and whatever real patients exist by then.

```
feature branch ──PR──▶ staging ──(owner, by hand)──▶ main
                          │                            │
                    staging Supabase              LIVE Supabase
```

Both branches carry a ruleset requiring changes to arrive through a pull
request, so neither takes a direct push -- a `git push` to either is refused
with `GH013`, which is the rule working rather than a credential problem.

## The two sites (the owner's standing instruction)

| | Staging | Production |
| --- | --- | --- |
| Address | `staging.moverestorephysio.com` | `moverestorephysio.com` |
| Branch | `staging` | `main` |
| Data | Test data only. Anything may be created, changed or reset for testing. | Real patients and real data. Never touched by testing. |
| Debug bar | On: `NEXT_PUBLIC_SHOW_DEBUG_NAV=true` in Vercel | Off: `NEXT_PUBLIC_SHOW_DEBUG_NAV=false` in Vercel |
| Reset data | Armed: `ALLOW_DEBUG_DATA_RESET=true` in Vercel (Preview target) | Disarmed: `ALLOW_DEBUG_DATA_RESET=false` in Vercel (Production target) |

**The debug bar stays.** It is how staging is tested -- the page jumper, the
simulated clock, the country override, test accounts, Reset data. Do not
remove it, change its default, or list deleting it as a launch task: the
Vercel variable is what keeps it out of production.

**`ALLOW_DEBUG_DATA_RESET` is set in both, on purpose (owner's standing
setup -- settled, not a launch task).** Production holds it as `false`,
staging (Vercel's Preview target, so PR previews too) as `true`. The route
arms only on exactly `"true"`, so the production variable existing is not a
risk and is not to be deleted or flagged. Production's copy is a Vercel
"sensitive" variable whose value the API never returns: "I could not read
it" is expected there, not a finding. Checked 2026-12-12: Preview reads
`true`; Production is sensitive, confirmed `false` by the owner. The one
change that matters is that value: production must never be set to `true`.

**Fixing wording seen on the live site.** Production shows what `main` holds.
When a tester reports wrong wording on `moverestorephysio.com`:

1. Check `staging` says the same as production; if it has drifted, bring it
   in line first, so the fix lands on the text production really shows.
2. Fix it on a branch off `staging`, PR into `staging`, check it on
   `staging.moverestorephysio.com`.
3. The owner merges `staging` to `main` by hand, and production picks it up.

Never edit production, `main` or the production database directly.

## The schema is the part that does not follow the merge

`supabase/schema.sql` is applied to a database by
`.github/workflows/schema-apply.yml`, and that workflow fires on **`main`
only** and runs inside the **`Production`** GitHub environment, whose secrets
point at the live project.

That is deliberate and must stay: adding `staging` to its trigger would take a
staging merge and apply its schema to the **production** database, which is
the one outcome this split exists to prevent.

So a schema change merged to `staging` reaches staging's database **only when
somebody applies it** -- `node scripts/run-schema.mjs` against the staging
project, or the file pasted into that project's SQL editor. Until then the
staging app is running code whose policies and functions are simply absent,
which fails in ways that read as code bugs rather than as a missing migration.
Apply it **before** exercising the app there, not after.

Automating that would mean a second GitHub environment (`Staging`) holding
that project's own `SUPABASE_ACCESS_TOKEN` and `NEXT_PUBLIC_SUPABASE_URL`, and
a trigger naming it. That is a credentials decision rather than a code one, so
it is left to a person; the manual step is the honest default until then.

## Emails on staging go to one inbox

Staging and production are separate databases, so each has its own
**Settings -> Emails** switches (`email_controls`). The schema creates them
"on, no test inbox" -- right for production, where complaint and deletion
receipts must go out. **After applying the schema to staging, open Settings
-> Emails there and set Test mode to your own inbox** (or switch Send emails
off), so testing never emails a real person. Test addresses such as
`@example.test` are never mailed on either. The email package's tables
(`email_controls`, `email_log`, `appointment_emails`) can also be applied on
their own with `scripts/email-package-2026-11.sql`, the same statements as the
end of `schema.sql`, short enough for the SQL editor. WhatsApp's tables are in
`scripts/whatsapp-2026-11.sql` the same way; WhatsApp starts switched off and
sends nothing until the steps in `docs/whatsapp/TEMPLATES.md` are done. Phone
sign-in's switch is in `scripts/phone-login-2026-11.sql`; it starts off and
needs an SMS provider on the Supabase project first (`docs/auth/PHONE-SIGN-IN.md`).

## Only production is in search engines

Staging is full of test patients and fake bookings, so it must never be
indexed. `src/lib/seo.ts` decides from one signal, `VERCEL_ENV`: only
`production` is indexable, and anything else -- staging (a Vercel Preview
deployment), a PR preview, a local or CI build -- is hidden three ways:
`/robots.txt` refuses every crawler (`Disallow: /`) and names no sitemap,
`/sitemap.xml` is empty, and every page carries
`<meta name="robots" content="noindex, nofollow">`. A missing variable
therefore hides the site rather than exposing it. Nothing to set by hand;
`e2e/search-and-previews.spec.ts` proves the hidden half on every run.

## Supabase's own sign-in emails are set per project, by hand

Password-reset emails are sent by Supabase Auth, not by the app, so their
settings live in each Supabase project's dashboard and do not travel with a
merge. Both projects need the same four things:

| | Staging | Production |
| --- | --- | --- |
| Custom SMTP (Authentication -> Emails -> SMTP) | `smtp.resend.com`, port 465, user `resend`, sender `hello@moverestorephysio.com`, name "MoveRestore Staging" (set 2026-12-12) | same, sender name "MoveRestore Physiotherapy", the production Resend key (set 2026-12-13) |
| Site URL | `https://staging.moverestorephysio.com` | `https://moverestorephysio.com` (set 2026-12-13) |
| Redirect URLs | `https://staging.moverestorephysio.com/**` | `https://moverestorephysio.com/**` (set 2026-12-13; add `www.` if it is served) |
| "Reset password" template | `supabase/templates/recovery.html` (set 2026-12-13) | `supabase/templates/recovery.html` (set 2026-12-13, verified with a real reset) |

**The template is the part that breaks silently.** Supabase's default link
(`{{ .ConfirmationURL }}`) is a PKCE link: it only works in the browser that
asked for the reset, because that browser holds the code verifier. A patient
who asks on a laptop and taps the email on a phone, or taps it inside the
Gmail app, lands on "expired or already used". The repo's template links to
`{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery`
instead, which the page verifies itself (`verifyOtp`) in any browser. It
also survives mail scanners that open links, since nothing is spent until
the page runs. Paste the file's contents into Authentication -> Emails ->
Templates -> Reset password; the subject stays "Reset your password".
"Confirm email" stays **off** on both (sign-up depends on it, `README.md`).

## A new Supabase project needs table grants, which the schema does not carry

Applying `supabase/schema.sql` to a fresh project (staging or production) is
not always enough. The file creates tables, RLS policies and functions but
relies on the platform's default table privileges for `anon`, `authenticated`
and `service_role`, and a project created with automatic Data API table
exposure off has none. Every signed-in read then fails with
`permission denied for table ...`, and the app reports it as a role problem:
a correctly promoted admin lands on `/get-started` instead of the dashboard.

After applying the schema to a new project, confirm no table has RLS off and
then apply the grant block in `docs/rules/data-schema.md` (the "new Supabase
project may hold no table privileges" bullet under Schema conventions). It is
safe to re-run. Do this **before** the first sign-in, not after.

## The 30-minute maintenance timer lives in each database's Vault

The housekeeping sweep (`/api/cron/maintenance`: session reminders, Meet
retries and waiting rooms, expiry, the risk scan) is called every 30 minutes
by pg_cron inside each Supabase project: the `maintenance-sweep` job at the
end of `supabase/schema.sql`. The schema creates the job; it cannot carry the
target or the secret, so each project needs two Vault entries, set once by a
person in its SQL editor:

| | Staging | Production |
| --- | --- | --- |
| `maintenance_url` | `https://staging.moverestorephysio.com` (already set, 2026-12-12) | `https://moverestorephysio.com` |
| `cron_secret` | the Vercel **Preview** `CRON_SECRET` | the Vercel **Production** `CRON_SECRET` |

```sql
select vault.create_secret('<value>', 'cron_secret');
select public.call_maintenance_sweep();  -- "queued: ..." once both exist
select status_code, content from net._http_response order by created desc limit 1;  -- 200 {"ok":true,...}
```

Until both exist the job runs and does nothing. The same two entries serve the
`stats-widget` job (the owner's phone widget, every 5 minutes); its sheet is set
up on production only, so on staging it answers "not-set-up". `.github/workflows/maintenance.yml`
remains as a backup timer; GitHub delays its schedule (13 runs instead of
~336 in the week to 2026-12-12), which is why it is not the main one.

## What else keys on the default branch

- **`docs-freshness.yml`** warns on a pull request that changes the app and
  leaves the docs alone. It listened on `main` alone, so the moment pull
  requests started targeting `staging` it stopped firing at all -- a reminder
  that is silent is worse than no reminder, because its absence reads as
  approval. It covers both branches now.
- **`graphify.yml`** rebuilds the committed knowledge graph where code lands,
  which is `staging`. Its pull request is opened against whichever branch the
  push was on (`github.ref_name`), so the trigger is the only thing that
  decides this. It deliberately does **not** also fire on `main`: the graph
  travels there with the release merge, and a second trigger would open a
  duplicate pull request to rebuild something already current.
- **A new cloud session's clone.** A Claude Code session clones the
  repository its environment names, at the source revision if one is pinned
  and otherwise at the **default branch**. Nothing pins one here, so a
  session started now begins on `staging` -- with every merged change
  already in the checkout -- where a session started before the change began
  on `main`. Worth knowing because it is silent: the first session that
  comes up on the older branch looks like a session whose work has
  disappeared. `git branch --show-current && git log --oneline -1` in the
  first turn settles it, and `git fetch origin staging && git checkout
  staging` is the whole fix.

## Releasing to `main`

The owner's own step, by hand, deliberately. A merge to `main` is a release
to the deployed site **and** to the production Supabase project: pushing
`supabase/schema.sql` there triggers `schema-apply.yml`, which applies it to
the live database. That is not something to arrive at as the last step of
finishing a piece of work, which is the whole reason it is not automated and
the reason no agent takes it.

Before taking it, the two things worth checking are that the full e2e suite
was run on `staging` as it stands (see `e2e/README.md` for what a legitimate
red looks like) and that any schema change in the merge is one you intend to
apply to production the moment it lands.
