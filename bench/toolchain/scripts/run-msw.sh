#!/usr/bin/env bash
# Decisive MSW probe: does MSW v2 intercept fetch under each test runner?
#   node: vitest run --config vitest.msw.config.ts
#   bun:  bun test --conditions browser test/msw
set -u

variant="${1:?variant (node|bun)}"
run="${2:-1}"

rm -rf /work/* /work/.[!.]* 2>/dev/null || true
cp -a /src/. /work/
find /work -name '._*' -type f -delete 2>/dev/null || true
cd /work

export CI=1 NO_COLOR=1 FORCE_COLOR=0 NO_UPDATE_NOTIFIER=1

if [ "$variant" = "node" ]; then
  INSTALL_CMD="npm ci --no-audit --no-fund"
  TEST_CMD="node ./node_modules/vitest/vitest.mjs run --config vitest.msw.config.ts"
else
  INSTALL_CMD="bun install --frozen-lockfile"
  TEST_CMD="bun test --conditions browser test/msw"
fi

bash -c "$INSTALL_CMD" >/tmp/msw-install.log 2>&1 || {
  echo "INSTALL_FAILED"
  tail -n 20 /tmp/msw-install.log
  exit 1
}

start_ns=$(date +%s%N)
bash -c "$TEST_CMD" >/tmp/msw.log 2>&1
rc=$?
end_ns=$(date +%s%N)
seconds=$(awk "BEGIN { printf \"%.3f\", ($end_ns - $start_ns) / 1000000000 }")
printf 'RESULT\t%s\t%s\tmsw\t%s\t0\t%s\n' "$variant" "$run" "$seconds" "$rc"
if [ "$rc" -eq 0 ]; then
  grep -E 'Tests +[0-9]+ passed|^ *[0-9]+ pass' /tmp/msw.log | tail -n 2
else
  printf 'ERRTAIL\t%s\t%s\tmsw\tSTART\n' "$variant" "$run"
  tail -n 30 /tmp/msw.log | sed 's/^/ERR| /'
  printf 'ERRTAIL\t%s\t%s\tmsw\tEND\n' "$variant" "$run"
fi
exit 0
