#!/usr/bin/env bash
# Control of the build check: put prune's marker in the app's code on purpose and check
# that the production build fails, with webpack and Turbopack for Next. The app's file is put back after.
#   package/scripts/build-check-control.sh <app dir> <file to touch, relative> <out.json>
set -uo pipefail
[ $# -ge 3 ] || { echo "usage: package/scripts/build-check-control.sh <app dir> <source file every page loads, relative to the app> <out.json>" >&2; exit 2; }
mkdir -p "$(dirname "$3")"; OUT="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")"; DIR="$(cd "$1" && pwd)"; FILE="$2"
cd "$DIR"
cp "$FILE" "$FILE.prune-bak"
printf '\n;(globalThis as any).__pruneBridge = { forced: true };\n' >> "$FILE"
NEXT="$(node -p "try{require('next/package.json').version}catch{''}" 2>/dev/null)"
rows=()
try() { local name="$1" cmd="$2" log st; log="$(eval "$cmd" 2>&1)"; st=$?; rows+=("{\"build\":\"$name\",\"failed\":$([ $st -ne 0 ] && echo true || echo false),\"saysPrune\":$(printf '%s' "$log" | grep -q 'this production build carries prune' && echo true || echo false)}"); }
if [ -n "$NEXT" ]; then
  if [ "${NEXT%%.*}" -ge 16 ]; then try "next $NEXT build (Turbopack)" "npx next build"; try "next $NEXT build --webpack" "npx next build --webpack"; else try "next $NEXT build (webpack)" "npx next build"; fi
else
  try "vite build" "npx vite build"
fi
mv "$FILE.prune-bak" "$FILE"
printf '{"app":"%s","touched":"%s","rows":[%s]}\n' "$(basename "$DIR")" "$FILE" "$(IFS=,; echo "${rows[*]}")" > "$OUT"
cat "$OUT"
