#!/usr/bin/env bash
# Playwright under each runtime, against the static build.
#   1. install deps + build the SPA
#   2. serve build/ with a tiny node:http server (Node or Bun runtime)
#   3. run Playwright (npx under Node, bunx under Bun) from /opt/pw
# Playwright itself is preinstalled in /opt/pw in the image.
set -u

variant="${1:?variant (node|bun)}"
run="${2:-1}"

rm -rf /work/* /work/.[!.]* 2>/dev/null || true
cp -a /src/. /work/
find /work -name '._*' -type f -delete 2>/dev/null || true
cd /work

export CI=1 NO_COLOR=1 FORCE_COLOR=0 NO_UPDATE_NOTIFIER=1
export BENCH_URL="http://127.0.0.1:4174"

if [ "$variant" = "node" ]; then
  INSTALL_CMD="npm ci --no-audit --no-fund"
  BUILD_CMD="node ./node_modules/vite/bin/vite.js build"
  SERVE_CMD="node scripts/serve.mjs build 4174"
  PLAYWRIGHT_CMD="npx playwright test --config bench-e2e/playwright.config.ts"
else
  INSTALL_CMD="bun install --frozen-lockfile"
  BUILD_CMD="bun ./node_modules/vite/bin/vite.js build"
  SERVE_CMD="bun scripts/serve.mjs build 4174"
  PLAYWRIGHT_CMD="bunx playwright test --config bench-e2e/playwright.config.ts"
fi

printf 'VERSION\t%s\t%s\t%s\n' "$variant" "$run" "$( [ "$variant" = node ] && echo "node $(node --version)" || echo "bun $(bun --version)" )"

bash -c "$INSTALL_CMD" >/tmp/pw-install.log 2>&1 || { echo "install failed"; tail -20 /tmp/pw-install.log; exit 1; }
bash -c "$BUILD_CMD" >/tmp/pw-build.log 2>&1 || { echo "build failed"; tail -20 /tmp/pw-build.log; exit 1; }

rm -rf /opt/pw/bench-e2e
mkdir -p /opt/pw/bench-e2e
cp -a /work/e2e /work/playwright.config.ts /opt/pw/bench-e2e/

setsid bash -c "$SERVE_CMD" >/tmp/pw-server.log 2>&1 &
server_pid=$!
ready=0
for _ in $(seq 1 100); do
  if curl -fs -o /dev/null --max-time 1 http://127.0.0.1:4174/; then ready=1; break; fi
  sleep 0.1
done

if [ "$ready" -ne 1 ]; then
  echo "STATIC_SERVER_FAILED"
  tail -20 /tmp/pw-server.log
  kill -TERM -"$server_pid" 2>/dev/null || true
  exit 1
fi

start_ns=$(date +%s%N)
/usr/bin/time -f '%M' -o /tmp/pw-rss.txt bash -c "cd /opt/pw && $PLAYWRIGHT_CMD" >/tmp/pw.log 2>&1
rc=$?
end_ns=$(date +%s%N)
seconds=$(awk "BEGIN { printf \"%.3f\", ($end_ns - $start_ns) / 1000000000 }")
rss_kb=$(awk '/^[0-9]+$/ { v=$1 } END { print v+0 }' /tmp/pw-rss.txt 2>/dev/null)
printf 'RESULT\t%s\t%s\tplaywright\t%s\t%s\t%s\n' "$variant" "$run" "$seconds" "$rss_kb" "$rc"
if [ "$rc" -eq 0 ]; then
  grep -E '^ *[0-9]+ passed|passed \(' /tmp/pw.log | tail -n 2
else
  printf 'ERRTAIL\t%s\t%s\tplaywright\tSTART\n' "$variant" "$run"
  tail -n 25 /tmp/pw.log | sed 's/^/ERR| /'
  printf 'ERRTAIL\t%s\t%s\tplaywright\tEND\n' "$variant" "$run"
fi

kill -TERM -"$server_pid" 2>/dev/null || kill "$server_pid" 2>/dev/null || true
sleep 0.2
kill -KILL -"$server_pid" 2>/dev/null || true
exit 0
