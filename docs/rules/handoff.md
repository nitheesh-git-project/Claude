# Session handoff and how to talk to the user

`HANDOFF.md` carries a session's context across a new session, `/clear` and auto-compact, and how Claude talks to the user in chat.

**Mostly lives in:** .claude/settings.json (SessionStart hook) · scripts/ci/lib/contextBudget.mjs · HANDOFF.md (repo root, working branch only)

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

## The handoff file

- **A `SessionStart` hook prints `HANDOFF.md` when it exists.** It is set in `.claude/settings.json` for `startup|resume|compact|clear`, so a new session, a resumed one, `/clear` and an auto-compact all start with it. The context-budget gate allows this one hook and no other: it must `cat` `HANDOFF.md` and nothing else.
- **Keep it to about one page, under ~40 lines.** It is printed at every session start, so its size is paid for every time. Rewrite sections; do not append history.
- **Sections, in this order:** Goal, Current state, Files involved, What changed, What failed and why (do not repeat), Next step.
- **Update it after every milestone**, not at the end: a cause found, a fix tried and failed, a decision made, a change finished. Auto-compact can fire at any moment, so a file updated only at the end is already stale.
- **Commit and push it on the working branch** with each update, so it survives the container being reclaimed. It is never committed to `staging`.
- **`git rm HANDOFF.md` before the pull request merges to `staging`.** A merged session has no use for it, and it must not land on the default branch. Check the PR diff for it.
- **On session start, read it, then check the real files before acting.** The code wins over the file. Continue from Next step and do not retry anything under "What failed".

## How to talk to the user

- **Talk like a friend: simple English, short.** Say only what changed, what is next, and what Claude suggests. No long background and no repeating what the user already knows.
- **Start every session in caveman lite mode** (`.claude/skills/caveman/SKILL.md`): no filler or hedging, but keep articles and full sentences so it reads as simple, friendly English. Technical terms stay exact. Stop only on "stop caveman" or "normal mode".
- **Code, commit messages, docs and security warnings stay normal, clear prose.** The short style is for chat only.
- **Ask a question only when truly blocked.**
