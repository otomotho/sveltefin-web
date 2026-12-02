#!/usr/bin/env bash
# One cold run for one variant. Executed inside a fresh container:
#   docker run --rm -v <bench>/:/src:ro <image> bash /src/scripts/run-variant.sh node 1
# Prints machine-readable RESULT lines (tab-separated) on stdout.
set -u

variant="${1:?variant (node|bun)}"
run="${2:-1}"

rm -rf /work/* /work/.[!.]* 2>/dev/null || true
cp -a /src/. /work/
find /work -name '._*' -type f -delete 2>/dev/null || true
cd /work
rm -rf node_modules .svelte-kit build results

export CI=1
export NO_COLOR=1
export FORCE_COLOR=0
export NO_UPDATE_NOTIFIER=1

if [ "$variant" = "node" ]; then
  INSTALL_CMD="npm ci --no-audit --no-fund"
  BUILD_CMD="node ./node_modules/vite/bin/vite.js build"
  LOGIC_CMD="node ./node_modules/vitest/vitest.mjs run --config vitest.logic.config.ts"
  COMPONENTS_CMD="node ./node_modules/vitest/vitest.mjs run --config vitest.components.config.ts"
  DEV_CMD="node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 5173 --strictPort"
  VERSIONS_CMD="node scripts/versions.mjs"
  RUNTIME_VERSION="node $(node --version) / npm $(npm --version)"
else
  INSTALL_CMD="bun install --frozen-lockfile"
  BUILD_CMD="bun ./node_modules/vite/bin/vite.js build"
  LOGIC_CMD="bun test test/logic"
  COMPONENTS_CMD="bun test --conditions browser test/components"
  DEV_CMD="bun ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 5173 --strictPort"
  VERSIONS_CMD="bun scripts/versions.mjs"
  RUNTIME_VERSION="bun $(bun --version)"
fi

printf 'VERSION\t%s\t%s\t%s\n' "$variant" "$run" "$RUNTIME_VERSION"

TOTAL_SECONDS=0

stage() {
  name="$1"
  cmd="$2"
  start_ns=$(date +%s%N)
  /usr/bin/time -f '%M' -o /tmp/rss.txt bash -c "$cmd" >"/tmp/$name.log" 2>&1
  rc=$?
  end_ns=$(date +%s%N)
  seconds=$(awk "BEGIN { printf \"%.3f\", ($end_ns - $start_ns) / 1000000000 }")
  rss_kb=$(awk '/^[0-9]+$/ { v=$1 } END { print v+0 }' /tmp/rss.txt 2>/dev/null)
  TOTAL_SECONDS=$(awk "BEGIN { printf \"%.3f\", $TOTAL_SECONDS + $seconds }")
  printf 'RESULT\t%s\t%s\t%s\t%s\t%s\t%s\n' "$variant" "$run" "$name" "$seconds" "${rss_kb:-0}" "$rc"

  case "$name" in
    logic|components)
      summary=$(grep -E 'Tests +[0-9]+ passed|^ *[0-9]+ (pass|fail)' "/tmp/$name.log" | tail -n 2 | tr '\n' ' ')
      printf 'SUMMARY\t%s\t%s\t%s\t%s\n' "$variant" "$run" "$name" "$summary"
      ;;
  esac

  if [ "$rc" -ne 0 ]; then
    printf 'ERRTAIL\t%s\t%s\t%s\tSTART\n' "$variant" "$run" "$name"
    tail -n 25 "/tmp/$name.log" | sed 's/^/ERR| /'
    printf 'ERRTAIL\t%s\t%s\t%s\tEND\n' "$variant" "$run" "$name"
  fi
}

stage install "$INSTALL_CMD"
$VERSIONS_CMD 2>/dev/null || true

stage build "$BUILD_CMD"
stage logic "$LOGIC_CMD"
stage components "$COMPONENTS_CMD"

# Cold dev server: internal READY_MS is the authoritative start duration.
export DEV_CMD
start_ns=$(date +%s%N)
/usr/bin/time -f '%M' -o /tmp/rss.txt bash /work/scripts/dev-ready.sh >/tmp/dev.log 2>&1
dev_rc=$?
end_ns=$(date +%s%N)
rss_kb=$(awk '/^[0-9]+$/ { v=$1 } END { print v+0 }' /tmp/rss.txt 2>/dev/null)
ready_ms=$(grep -o 'READY_MS=[0-9]*' /tmp/dev.log | tail -n 1 | cut -d= -f2)
if [ -n "${ready_ms:-}" ]; then
  dev_seconds=$(awk "BEGIN { printf \"%.3f\", $ready_ms / 1000 }")
else
  dev_seconds=$(awk "BEGIN { printf \"%.3f\", ($end_ns - $start_ns) / 1000000000 }")
fi
TOTAL_SECONDS=$(awk "BEGIN { printf \"%.3f\", $TOTAL_SECONDS + $dev_seconds }")
printf 'RESULT\t%s\t%s\t%s\t%s\t%s\t%s\n' "$variant" "$run" dev "$dev_seconds" "${rss_kb:-0}" "$dev_rc"
if [ "$dev_rc" -ne 0 ]; then
  printf 'ERRTAIL\t%s\t%s\tdev\tSTART\n' "$variant" "$run"
  tail -n 25 /tmp/dev.log | sed 's/^/ERR| /'
  printf 'ERRTAIL\t%s\t%s\tdev\tEND\n' "$variant" "$run"
fi

# Total = sum of the five measured stages (container-side pipeline).
printf 'TOTAL\t%s\t%s\t%s\n' "$variant" "$run" "$TOTAL_SECONDS"
exit 0
