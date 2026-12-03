#!/bin/bash
# Links the Jira cards mod, the tasks layout and the Dracula theme into the
# Herdr app's home folder. Safe to run more than once: a link that is already right is left
# alone. A real file in the way moves to <herdr home>/backup-<timestamp>/,
# never into mods/, where Herdr would load it as a mod.
#
# Usage:
#   ./install.sh
#
# HERDR_APP_HOME picks another Herdr home folder. The default is
# ~/.config/herdr-app.
set -eu

repo=$(cd "$(dirname "$0")" && pwd)
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
stamp=$(date +%Y%m%d-%H%M%S)

for arg in "$@"; do
  case "$arg" in
    -h | --help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "install.sh: unknown option $arg" >&2; exit 1 ;;
  esac
done

# link <source> <destination> <backup folder>
link() {
  local src=$1 dest=$2 backup=$3
  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    echo "ok       $dest"
    return
  fi
  if [ -L "$dest" ]; then
    rm "$dest"
  elif [ -e "$dest" ]; then
    mkdir -p "$backup"
    mv "$dest" "$backup/"
    echo "backup   $dest -> $backup/"
  fi
  ln -s "$src" "$dest"
  echo "linked   $dest"
}

mkdir -p "$app/mods" "$app/layouts" "$app/themes"
for path in "$repo"/mods/*; do
  link "$path" "$app/mods/$(basename "$path")" "$app/backup-$stamp/mods"
done
for path in "$repo"/layouts/*.json; do
  link "$path" "$app/layouts/$(basename "$path")" "$app/backup-$stamp/layouts"
done
for path in "$repo"/themes/*.json; do
  link "$path" "$app/themes/$(basename "$path")" "$app/backup-$stamp/themes"
done

# Tools the mod calls.
echo
missing=""
check() {
  command -v "$1" >/dev/null 2>&1 || missing="$missing
  $1: $2"
}
check acli "Atlassian CLI. Jira cards reads Jira with it. Run acli jira auth login."
check gh "GitHub CLI. Jira cards reads pull requests with it. Run gh auth login."
if [ -n "$missing" ]; then
  echo "Missing tools:$missing"
else
  echo "All tools found."
fi

echo
echo "Next steps:"
echo "  1. Restart Herdr, press cmd-alt-l and pick the tasks layout."
echo "  2. Optional: set JIRA_CARDS_GH_ORG and JIRA_CARDS_REPOS. See README.md."
