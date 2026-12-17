#!/usr/bin/env bash
# The negative production check of an app with prune-dev installed: build it and look for
# prune in everything the build emitted (npx prune-dev check-build). Next is built with webpack, and with
# Turbopack too from Next 16. The control (the scan and the build check do find prune when it is there) is
# build-check-control.sh.
#   package/scripts/prod-check.sh <app dir> <out.json>
set -uo pipefail
[ $# -ge 2 ] || { echo "usage: package/scripts/prod-check.sh <app dir> <out.json>" >&2; exit 2; }
mkdir -p "$(dirname "$2")"; OUT="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; DIR="$(cd "$1" && pwd)"
cd "$DIR"
NEXT="$(node -p "try{require('next/package.json').version}catch{''}" 2>/dev/null)"
rows=()
run() { # name, build command, output folder
  local name="$1" cmd="$2" out="$3" log status found
  rm -rf "$out"
  log="$(eval "$cmd" 2>&1)"; status=$?; log="${log//$DIR\//}"
  if [ $status -ne 0 ]; then rows+=("{\"build\":\"$name\",\"ok\":false,\"error\":$(printf '%s' "$log" | tail -5 | node -e 'process.stdout.write(JSON.stringify(require("fs").readFileSync(0,"utf8")))')}"); return; fi
  found="$(npx --no-install prune-dev check-build "$out" 2>&1)"; status=$?; found="${found//$DIR\//}"
  rows+=("{\"build\":\"$name\",\"ok\":true,\"prune\":$([ $status -ne 0 ] && echo true || echo false),\"files\":$(find "$out" -type f | grep -v '/cache/' | wc -l | tr -d ' '),\"check\":$(printf '%s' "$found" | node -e 'process.stdout.write(JSON.stringify(require("fs").readFileSync(0,"utf8").trim()))')}")
}
if [ -n "$NEXT" ]; then
  major="${NEXT%%.*}"
  if [ "$major" -ge 16 ]; then
    run "next $NEXT build (Turbopack)" "npx next build" .next
    run "next $NEXT build --webpack" "npx next build --webpack" .next
  else
    run "next $NEXT build (webpack)" "npx next build" .next
  fi
else
  # the app's own build script when it has one (it may type-check the config first: tsc -b && vite build)
  if node -e "process.exit(require('./package.json').scripts?.build ? 0 : 1)"; then run "npm run build" "npm run build" dist; else run "vite build" "npx vite build" dist; fi
fi
printf '{"app":"%s","rows":[%s]}\n' "$(basename "$DIR")" "$(IFS=,; echo "${rows[*]}")" > "$OUT"
cat "$OUT"
# a failed build or prune found in one: the check fails (a shell or CI reads the exit code, not the JSON)
if grep -q '"ok":false\|"prune":true' "$OUT"; then exit 1; fi
