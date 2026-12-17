#!/usr/bin/env bash
# PRUNE=0 and loopback: the app's dev server with PRUNE=0 starts no prune server and its
# page has no loader; with prune on, prune's server listens on 127.0.0.1 only.
#   package/scripts/off-check.sh <app dir> <app port> <prune port> <out.json>
set -uo pipefail
[ $# -ge 4 ] || { echo "usage: package/scripts/off-check.sh <app dir> <app port> <prune port> <out.json>" >&2; exit 2; }
mkdir -p "$(dirname "$4")"; OUT="$(cd "$(dirname "$4")" && pwd)/$(basename "$4")"; DIR="$(cd "$1" && pwd)"; PORT="$2"; PP="$3"
W="$(cd "$(dirname "$0")/../.." && pwd)"
free() { for p in "$PORT" "$PP"; do pids=$(lsof -tiTCP:"$p" -sTCP:LISTEN 2>/dev/null); [ -n "$pids" ] && kill $pids; done; sleep 2; }
start() { # env...
  cd "$DIR"
  if node -e "require.resolve('next/package.json')" 2>/dev/null; then env "$@" PRUNE_PORT="$PP" nohup npx next dev -p "$PORT" >/dev/null 2>&1 &
  else env "$@" PRUNE_PORT="$PP" nohup npx vite --port "$PORT" --strictPort >/dev/null 2>&1 & fi
  for _ in $(seq 1 90); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 1; done
  cd "$W"
}
free; start PRUNE=0
node "$W/package/scripts/smoke.mjs" "http://localhost:$PORT" "$OUT.off.json" >/dev/null 2>&1
off_listen="$(lsof -iTCP:"$PP" -sTCP:LISTEN -n -P 2>/dev/null | tail -n +2 | wc -l | tr -d ' ')"
free; start PRUNE=1
node "$W/package/scripts/smoke.mjs" "http://localhost:$PORT" "$OUT.on.json" >/dev/null 2>&1
on_addr="$(lsof -iTCP:"$PP" -sTCP:LISTEN -n -P 2>/dev/null | awk 'NR>1{print $9}' | sort -u | tr '\n' ' ')"
lan="$(ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" {print $2; exit}')"
lan_answers=false; [ -n "$lan" ] && curl -s -m 2 -o /dev/null "http://$lan:$PP/health" && lan_answers=true
free
node -e '
const [out, offListen, onAddr, lanAnswers] = process.argv.slice(1);
const fs = require("fs");
const off = JSON.parse(fs.readFileSync(out + ".off.json", "utf8")), on = JSON.parse(fs.readFileSync(out + ".on.json", "utf8"));
const pick = (s) => ({ bridge: s.bridge, prune: s.prune, script: s.script ? new URL(s.script).pathname : null });
const r = { off: { ...pick(off), pruneServerListening: +offListen > 0 }, on: { ...pick(on), listensOn: onAddr.trim(), answersOnLanAddress: lanAnswers === "true" } };
fs.writeFileSync(out, JSON.stringify(r, null, 2) + "\n"); fs.rmSync(out + ".off.json"); fs.rmSync(out + ".on.json");
console.log(JSON.stringify(r));
' "$OUT" "$off_listen" "$on_addr" "$lan_answers"
