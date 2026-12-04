#!/bin/bash
# Runs every check on the repo: lint, syntax and tests.
# GitHub Actions runs it on each pull request. Run it yourself before you push:
#
#   ./scripts/check.sh
#
# It needs git, python3, node and shellcheck.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
export PYTHONDONTWRITEBYTECODE=1

# Sort the repo's files by type. New files count before you commit them. The list
# is NUL-separated, so Git does not quote names that contain odd characters.
sh_files=() py_files=() js_files=() json_files=()
while IFS= read -r -d '' f; do
  # A leading ./ stops a name that starts with a dash from being read as an option.
  f="./$f"
  [ -f "$f" ] || continue
  case "$f" in
    *.js) js_files+=("$f"); continue ;;
    *.json) json_files+=("$f"); continue ;;
    *.py) py_files+=("$f"); continue ;;
  esac
  case "$(head -n 1 "$f")" in
    '#!/bin/sh'* | '#!/bin/bash'* | '#!/usr/bin/env sh'* | '#!/usr/bin/env bash'*) sh_files+=("$f") ;;
    '#!/usr/bin/env python3'*) py_files+=("$f") ;;
  esac
done < <(git ls-files -z --cached --others --exclude-standard)

check_shell() {
  [ ${#sh_files[@]} -eq 0 ] || shellcheck "${sh_files[@]}"
}

# Each check below prints "<file>: <problem>" for every file that fails.
check_python() {
  python3 - "${py_files[@]}" <<'EOF'
import sys
bad = 0
for path in sys.argv[1:]:
    try:
        compile(open(path).read(), path, "exec")
    except SyntaxError as e:
        print(f"{path}: {e}")
        bad = 1
sys.exit(bad)
EOF
}

check_json() {
  python3 - "${json_files[@]}" <<'EOF'
import json, sys
bad = 0
for path in sys.argv[1:]:
    try:
        json.load(open(path))
    except ValueError as e:
        print(f"{path}: {e}")
        bad = 1
sys.exit(bad)
EOF
}

check_js() {
  local f bad=0
  for f in "${js_files[@]}"; do node --check "$f" || bad=1; done
  return $bad
}

run_tests() {
  python3 -m unittest discover --start-directory tests 2>&1 &&
    node --test 'mods/**/*.test.mjs' 2>&1
}

failed=()
step() {
  local name=$1 out
  printf '%-22s' "$name"
  if out=$("$2" 2>&1); then
    echo "ok"
  else
    echo "FAILED"
    printf '%s\n' "$out" | sed 's/^/    /'
    failed+=("$name")
  fi
}

step "Shell scripts" check_shell
step "Python syntax" check_python
step "JSON files" check_json
step "JavaScript syntax" check_js
step "Tests" run_tests

echo
if [ ${#failed[@]} -eq 0 ]; then
  echo "All checks passed."
else
  echo "Failed: ${failed[*]}"
  exit 1
fi
