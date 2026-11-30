#!/usr/bin/env bash
# SessionStart hook: make sure the `rtk` CLI (https://github.com/rtk-ai/rtk) is
# installed so the PreToolUse hook in .claude/settings.json can shorten
# command output. Installs the Apache-2.0 "oss" edition (no BUSL engine/proxy).
#
# Never blocks or fails a session: the install runs in the background and every
# error is swallowed. Until it finishes, commands simply run unfiltered.
export PATH="$HOME/.local/bin:$PATH"
command -v rtk >/dev/null 2>&1 && exit 0

LOG="${TMPDIR:-/tmp}/rtk-install.log"
(
  # 1) Prebuilt, checksum-verified release binary.
  if curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh \
       | RTK_EDITION=oss sh; then
    exit 0
  fi
  # 2) Fallback (e.g. release downloads blocked by a proxy): build from source.
  command -v cargo >/dev/null 2>&1 &&
    cargo install --git https://github.com/rtk-ai/rtk --locked \
      --no-default-features --root "$HOME/.local" rtk
) >"$LOG" 2>&1 &

exit 0
