#!/bin/bash
# Saves Claude's usage limits for the Jira cards panel. Call it from your Claude Code
# status line script, with the status line's JSON on stdin:
#
#   echo "$input" | ~/code/herdr-task-manager/scripts/save-claude-usage.sh
#
# It writes ~/.cache/claude-usage.json and prints nothing. Input without rate_limits
# changes nothing. It needs jq.
#
# Each account has its own file, named by the email it is logged in with, for example
# ~/.cache/claude-usage-you@example.com.json. Two config dirs that log in to the same
# account share one file. The email comes from .claude.json in CLAUDE_CONFIG_DIR, or
# ~/.claude.json without it. Without an email, the file takes the config dir's name.
set -u
config="${CLAUDE_CONFIG_DIR:+$CLAUDE_CONFIG_DIR/.claude.json}"
email=$(jq -r '.oauthAccount.emailAddress // empty' "${config:-$HOME/.claude.json}" 2>/dev/null)
account=$(basename "${CLAUDE_CONFIG_DIR:-.claude}")
account=${account#.}
account=${account#claude}
account=${account#[-_.]}
account=${email:-$account}
out="$HOME/.cache/claude-usage${account:+-$account}.json"
mkdir -p "$(dirname "$out")" || exit 0
tmp=$(mktemp "$out.XXXXXX") || exit 0
# Write a whole file, then move it: the panel never reads half a file.
if jq -c --arg email "$email" 'select(.rate_limits != null)
  | {at: (now | floor), email: ($email | select(. != "") // null), five_hour: .rate_limits.five_hour, seven_day: .rate_limits.seven_day}' \
  >"$tmp" 2>/dev/null && [ -s "$tmp" ]; then
  mv "$tmp" "$out"
else
  rm -f "$tmp"
fi
