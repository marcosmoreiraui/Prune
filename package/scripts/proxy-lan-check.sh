#!/usr/bin/env bash
# The Vite proxy seen from the network: starts the app with `vite --host` and asks
# /__prune-dev/ from the machine's network address, with its natural Host and with a forged `Host: localhost`;
# neither may reach prune. From localhost it must.
#   package/scripts/proxy-lan-check.sh <vite app dir> <app port> <prune port> <out.json>
set -uo pipefail
[ $# -ge 4 ] || { echo "usage: package/scripts/proxy-lan-check.sh <vite app dir> <app port> <prune port> <out.json>" >&2; exit 2; }
mkdir -p "$(dirname "$4")"; OUT="$(cd "$(dirname "$4")" && pwd)/$(basename "$4")"; DIR="$(cd "$1" && pwd)"; PORT="$2"; PP="$3"
free() { for p in "$PORT" "$PP"; do pids=$(lsof -tiTCP:"$p" -sTCP:LISTEN 2>/dev/null); [ -n "$pids" ] && kill $pids; done; sleep 2; }
free
(cd "$DIR" && PRUNE_PORT="$PP" nohup npx vite --port "$PORT" --strictPort --host >/dev/null 2>&1 &)
for _ in $(seq 1 60); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 1; done
LAN="$(ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" {print $2; exit}')"
probe() { # url, extra curl args...: is the answer prune's?
  local body; body="$(curl -s -m 3 "$@")"
  case "$body" in *'"name":"prune-dev"'*|'['*) echo true ;; *) echo false ;; esac
}
lan_health="$(probe "http://$LAN:$PORT/__prune-dev/health")"
lan_forged_health="$(probe -H "Host: localhost:$PORT" "http://$LAN:$PORT/__prune-dev/health")"
lan_forged_comments="$(probe -H "Host: localhost:$PORT" -H 'sec-fetch-site: same-origin' "http://$LAN:$PORT/__prune-dev/comments")"
post_status="$(curl -s -m 3 -o /dev/null -w '%{http_code}' -X POST -H "Host: localhost:$PORT" -H 'content-type: application/json' -H 'sec-fetch-site: same-origin' --data '{"text":"from the network"}' "http://$LAN:$PORT/__prune-dev/comments")"
local_health="$(probe "http://localhost:$PORT/__prune-dev/health")"
stored="$(curl -s -m 3 -H "Origin: http://localhost:$PORT" "http://127.0.0.1:$PP/comments" | grep -c 'from the network')"
free
printf '{"lan":"%s","fromLan":{"health":%s,"healthWithForgedHost":%s,"commentsWithForgedHost":%s,"postWithForgedHostStatus":"%s","commentStored":%s},"fromLocalhost":{"health":%s}}\n' \
  "network address" "$lan_health" "$lan_forged_health" "$lan_forged_comments" "$post_status" "$([ "$stored" -gt 0 ] && echo true || echo false)" "$local_health" > "$OUT"
cat "$OUT"
