#!/usr/bin/env bash
# Cold-start the Vite dev server and report the time to the first HTTP 200.
# DEV_CMD is provided by run-variant.sh; the process tree is killed afterwards.
set -u

start=$(date +%s%N)
setsid bash -c "$DEV_CMD" >/tmp/dev-server.log 2>&1 &
pid=$!

deadline=$(( $(date +%s) + 120 ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  if curl -fs -o /dev/null --max-time 2 http://127.0.0.1:5173/; then
    end=$(date +%s%N)
    echo "READY_MS=$(( (end - start) / 1000000 ))"
    kill -TERM -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
    sleep 0.2
    kill -KILL -"$pid" 2>/dev/null || true
    exit 0
  fi
  sleep 0.02
done

echo "DEV_TIMEOUT after 120s"
tail -n 40 /tmp/dev-server.log
kill -TERM -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
sleep 0.2
kill -KILL -"$pid" 2>/dev/null || true
exit 1
