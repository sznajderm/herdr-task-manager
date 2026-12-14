#!/bin/bash
# Saves Claude's usage limits for the Jira cards panel. Call it from your Claude Code
# status line script, with the status line's JSON on stdin:
#
#   echo "$input" | ~/code/herdr-task-manager/scripts/save-claude-usage.sh
#
# It writes ~/.cache/claude-usage.json and prints nothing. Input without rate_limits
# changes nothing. It needs jq.
#
# Each account has its own file. An account that runs with CLAUDE_CONFIG_DIR set, for
# example ~/.claude-personal, writes ~/.cache/claude-usage-personal.json.
set -u
account=$(basename "${CLAUDE_CONFIG_DIR:-.claude}")
account=${account#.}
account=${account#claude}
account=${account#[-_.]}
out="$HOME/.cache/claude-usage${account:+-$account}.json"
mkdir -p "$(dirname "$out")" || exit 0
tmp=$(mktemp "$out.XXXXXX") || exit 0
# Write a whole file, then move it: the panel never reads half a file.
if jq -c 'select(.rate_limits != null)
  | {at: (now | floor), five_hour: .rate_limits.five_hour, seven_day: .rate_limits.seven_day}' \
  >"$tmp" 2>/dev/null && [ -s "$tmp" ]; then
  mv "$tmp" "$out"
else
  rm -f "$tmp"
fi
