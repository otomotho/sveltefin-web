#!/usr/bin/env bash
# Orchestrates the toolchain benchmark on the Docker host (10.50.20.12).
# Nothing is installed on the Mac: the bench directory is rsynced there and
# every run is a fresh container.
#
#   ./scripts/bench.sh locks     # regenerate package-lock.json + bun.lock
#   ./scripts/bench.sh run       # 3 cold runs per variant, logs in results/
#   ./scripts/bench.sh clean     # remove containers, images and /srv dir
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

HOST="${BENCH_HOST:-thomo@10.50.20.12}"
REMOTE="${BENCH_REMOTE:-/home/thomo/sveltefin-bench}"
NODE_IMAGE="sveltefin-bench-node:local"
BUN_IMAGE="sveltefin-bench-bun:local"
UID_REMOTE="$(ssh "$HOST" id -u)"
GID_REMOTE="$(ssh "$HOST" id -g)"

sync() {
  # docker-hosts has no rsync: stream a tarball over ssh instead.
  tar --no-mac-metadata -C "$ROOT" --exclude node_modules --exclude .svelte-kit --exclude build \
    --exclude results --exclude '._*' -czf - . \
    | ssh "$HOST" "rm -rf $REMOTE/src && mkdir -p $REMOTE/src && tar --warning=no-unknown-keyword -C $REMOTE/src -xzf -"
}

build_images() {
  ssh "$HOST" "docker build -q -t $NODE_IMAGE -f $REMOTE/src/docker/Dockerfile.node $REMOTE/src/docker >/dev/null \
    && docker build -q -t $BUN_IMAGE -f $REMOTE/src/docker/Dockerfile.bun $REMOTE/src/docker >/dev/null"
  echo "images: $(ssh "$HOST" "docker run --rm $NODE_IMAGE node --version") / $(ssh "$HOST" "docker run --rm $BUN_IMAGE bun --version")"
}

gen_locks() {
  sync
  ssh "$HOST" "mkdir -p $REMOTE/locks"
  ssh "$HOST" "docker run --rm --user $UID_REMOTE:$GID_REMOTE \
    -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
    -v $REMOTE/src:/src:ro -v $REMOTE/locks:/out \
    node:24-bookworm bash -c 'mkdir -p /tmp/work && cp -a /src/. /tmp/work && cd /tmp/work && npm install --package-lock-only --no-audit --no-fund && cp package-lock.json /out/'"
  ssh "$HOST" "docker run --rm --user $UID_REMOTE:$GID_REMOTE \
    -e HOME=/tmp -e BUN_INSTALL_CACHE_DIR=/tmp/bun-cache \
    -v $REMOTE/src:/src:ro -v $REMOTE/locks:/out \
    oven/bun:1.4.5 bash -c 'mkdir -p /tmp/work && cp -a /src/. /tmp/work && cd /tmp/work && bun install --ignore-scripts && cp bun.lock /out/'"
  ssh "$HOST" "tar -C $REMOTE/locks -czf - ." | tar -C "$ROOT" -xzf -
  echo "lockfiles: $(ls -l "$ROOT/package-lock.json" "$ROOT/bun.lock" | awk '{print $5, $9}')"
}

run_bench() {
  sync
  build_images
  mkdir -p results
  ssh "$HOST" "mkdir -p $REMOTE && { uname -a; docker version --format 'docker {{.Server.Version}}'; nproc; docker image inspect --format '{{.RepoTags}} {{.Id}}' $NODE_IMAGE $BUN_IMAGE; }" > results/environment.txt
  for variant in node bun; do
    for run in 1 2 3; do
      echo "=== $variant run $run"
      ssh "$HOST" "docker run --rm --label bench=sveltefin --name sveltefin-bench-$variant-$run \
        -v $REMOTE/src:/src:ro $([ "$variant" = node ] && echo "$NODE_IMAGE" || echo "$BUN_IMAGE") \
        bash /src/scripts/run-variant.sh $variant $run" | tee "results/$variant-run$run.txt"
    done
  done
}

run_playwright() {
  sync
  build_images
  mkdir -p results
  for variant in node bun; do
    for run in 1 2 3; do
      echo "=== playwright $variant run $run"
      ssh "$HOST" "docker run --rm --label bench=sveltefin --name sveltefin-bench-pw-$variant-$run \
        -v $REMOTE/src:/src:ro $([ "$variant" = node ] && echo "$NODE_IMAGE" || echo "$BUN_IMAGE") \
        bash /src/scripts/run-playwright.sh $variant $run" | tee "results/playwright-$variant-run$run.txt"
    done
  done
}

run_msw() {
  sync
  mkdir -p results
  for variant in node bun; do
    for run in 1 2 3; do
      echo "=== msw $variant run $run"
      ssh "$HOST" "docker run --rm --label bench=sveltefin --name sveltefin-bench-msw-$variant-$run \
        -v $REMOTE/src:/src:ro $([ "$variant" = node ] && echo node:24-bookworm || echo oven/bun:1.4.5) \
        bash /src/scripts/run-msw.sh $variant $run" | tee "results/msw-$variant-run$run.txt"
    done
  done
}

clean() {
  ssh "$HOST" "docker ps -a --filter label=bench=sveltefin -q | xargs -r docker rm -f >/dev/null 2>&1 || true
    docker rmi -f $NODE_IMAGE $BUN_IMAGE >/dev/null 2>&1 || true
    rm -rf $REMOTE
    echo 'containers:'; docker ps -a --format '{{.Names}}' | grep sveltefin-bench || echo '  none'
    echo 'srv dir:'; test -e $REMOTE && echo \"  STILL THERE: $REMOTE\" || echo '  removed'
    echo 'images:'; docker images --format '{{.Repository}}:{{.Tag}}' | grep sveltefin-bench || echo '  none'"
}

case "${1:-run}" in
  sync) sync ;;
  locks) gen_locks ;;
  run) run_bench ;;
  playwright) run_playwright ;;
  msw) run_msw ;;
  clean) clean ;;
  *) echo "usage: $0 {sync|locks|run|playwright|msw|clean}" >&2; exit 2 ;;
esac
