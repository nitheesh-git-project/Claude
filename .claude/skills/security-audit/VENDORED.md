# Vendored: security-audit

Copied from <https://github.com/cloudflare/security-audit-skill>, directory
`skills/security-audit`, at commit `b76cf16b6b6b9d386f37ca15dbc8b4d292c9a7f6`
(2026-12-09). MIT licence: `LICENSE` in this directory. The files are
unmodified apart from this note and the copied `LICENSE`.

Copied (links resolved), not linked: upstream warns that a skill that changes
during an audit mixes two versions.

## Use in this repository

The full audit has a runbook with the owner's decisions:
`docs/audit/SECURITY-AUDIT-RUNBOOK.md`. The threat model every mode reads is
`THREAT-MODEL.md` at the repository root.

Ask Claude Code, at the repository root:

- `security review of this branch against staging` (diff review, one agent)
- `write a threat model file for this repository` (one draft file)
- `security audit this codebase` (full unit review; `advise.cjs` first shows
  agents, hours and questions, and the skill asks before starting agents)
- `security audit of ./src/app/api only` (a scoped audit)

Keep audit output outside the repository (the skill defaults to
`~/security-audit-skill/<repo>/run-<N>`): reports list defects that are not
fixed yet. The dependency check sends public package names and versions to
OSV only after you approve it.

The skill reads source only. It never touches Supabase, Razorpay or any
deployed site; the non-negotiables in `CLAUDE.md` still apply to any fix it
suggests.

## Update

```bash
git clone --depth 1 https://github.com/cloudflare/security-audit-skill /tmp/sas
rm -rf .claude/skills/security-audit.new
cp -rL /tmp/sas/skills/security-audit .claude/skills/security-audit.new
cp /tmp/sas/LICENSE .claude/skills/security-audit.new/
cp .claude/skills/security-audit/VENDORED.md .claude/skills/security-audit.new/
rm -rf .claude/skills/security-audit && mv .claude/skills/security-audit.new .claude/skills/security-audit
(cd .claude/skills/security-audit && node --test $(find . -name '*.test.cjs'))
```

Then update the commit hash above.
