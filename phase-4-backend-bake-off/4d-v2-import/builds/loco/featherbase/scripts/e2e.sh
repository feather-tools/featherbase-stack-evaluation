#!/usr/bin/env bash
# The browser suite: builds the frontend and the server, creates a throwaway
# database fb2_loco_t_e2e_<run>, migrates and seeds it, starts the server and
# the import worker on a free port, runs Playwright (frontend/e2e) against
# it, then stops the server and drops the database.
#   DATABASE_URL=... ./scripts/e2e.sh [playwright args]
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL (e.g. source your env file first)}"
PSQL=${PSQL:-psql}
command -v "$PSQL" >/dev/null || PSQL=/opt/homebrew/opt/postgresql@17/bin/psql
RUN="fb2_loco_t_e2e_$(date +%s)_$$"
ADMIN_URL="$DATABASE_URL"
STORAGE="$(mktemp -d)"
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
SERVER_PID=""
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null && wait "$SERVER_PID" 2>/dev/null || true
  rm -rf "$STORAGE"
  for i in 1 2 3 4 5; do
    if "$PSQL" "$ADMIN_URL" -qAtc "DROP DATABASE IF EXISTS ${RUN}" >/dev/null 2>&1; then
      echo "dropped ${RUN}"; return 0; fi
    sleep 1
  done
  "$PSQL" "$ADMIN_URL" -qAtc "DROP DATABASE IF EXISTS ${RUN} WITH (FORCE)" >/dev/null && echo "dropped ${RUN} (forced)"
}
trap cleanup EXIT

(cd frontend && pnpm run build >/dev/null)
cargo build -q --bin featherbase-cli
cargo run -q --example e2e_files -- frontend/e2e/files
"$PSQL" "$ADMIN_URL" -qAtc "CREATE DATABASE ${RUN}" >/dev/null
echo "e2e database ${RUN}, port ${PORT}"

export LOCO_ENV=e2e DATABASE_URL="${ADMIN_URL%/*}/${RUN}" PORT STORAGE_DIR="$STORAGE"
./target/debug/featherbase-cli db migrate >/dev/null
./target/debug/featherbase-cli db seed >/dev/null
./target/debug/featherbase-cli start --server-and-worker >"$STORAGE/server.log" 2>&1 &
SERVER_PID=$!
for i in $(seq 1 60); do
  curl -sf "http://localhost:${PORT}/_ping" >/dev/null && break
  kill -0 "$SERVER_PID" 2>/dev/null || { sed -E 's#postgres://[^@ ]*@#***@#g' "$STORAGE/server.log"; exit 1; }
  sleep 0.5
done
unset DATABASE_URL
(cd frontend && E2E_BASE_URL="http://localhost:${PORT}" pnpm exec playwright test "$@")
