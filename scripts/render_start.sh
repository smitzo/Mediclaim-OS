#!/usr/bin/env bash
# Start command for the free Render web service (render.yaml). Render has no
# free background worker, so one container runs the API and one Celery worker,
# and the outbox dispatcher runs as a thread of the API (EMBEDDED_DISPATCHER)
# to save an interpreter's memory on a 512 MB instance. If either process
# exits, the other is stopped and the container exits non-zero, so Render
# restarts it instead of accepting uploads that nothing processes.
set -euo pipefail

# Without DATABASE_URL the services use SQLite under DATA_DIR, and the schema
# is created on first use. A PostgreSQL URL is migrated before anything starts.
if [ -n "${DATABASE_URL:-}" ]; then
  alembic upgrade head
fi

export EMBEDDED_DISPATCHER="${EMBEDDED_DISPATCHER:-true}"

pids=""
stopping=""
stop() {
  stopping=1
  for pid in $pids; do kill -TERM "$pid" 2>/dev/null || true; done
}
trap stop TERM INT

uvicorn main:app --host 0.0.0.0 --port "${PORT:-8000}" --workers 1 --no-access-log \
  --proxy-headers --forwarded-allow-ips "*" &
api=$!
pids="$api"

# Start the worker once the API listens, so a waking instance answers its
# first request sooner. Uploads accepted meanwhile wait in the queue.
for _ in $(seq 1 300); do
  (exec 3<>"/dev/tcp/127.0.0.1/${PORT:-8000}") 2>/dev/null && break
  kill -0 "$api" 2>/dev/null || break
  sleep 1
done
if [ -n "$stopping" ]; then
  wait
  exit 143
fi
if ! kill -0 "$api" 2>/dev/null; then
  status=0
  wait "$api" || status=$?
  echo "render_start: the API exited during startup (status $status)" >&2
  exit $(( status == 0 ? 1 : status ))
fi

celery -A app.workers.celery_app.celery_app worker --loglevel="${LOG_LEVEL:-INFO}" \
  --concurrency="${WORKER_CONCURRENCY:-1}" --max-tasks-per-child=20 \
  --without-gossip --without-mingle &
pids="$pids $!"

set +e
# shellcheck disable=SC2086
wait -n $pids
status=$?
stop
wait
if [ "$status" -eq 0 ]; then
  status=1
fi
echo "render_start: a process exited (status $status); stopping the container" >&2
exit "$status"
