#!/usr/bin/env bash
# Runs the test suite against a throwaway database fb2_loco_t_<run>, created
# here and dropped at the end (with retries). Needs DATABASE_URL for a role
# that may create databases.
#   DATABASE_URL=... ./scripts/test.sh [cargo test args]
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL (e.g. source your env file first)}"
PSQL=${PSQL:-psql}
command -v "$PSQL" >/dev/null || PSQL=/opt/homebrew/opt/postgresql@17/bin/psql
RUN="fb2_loco_t_$(date +%s)_$$"
BASE="${DATABASE_URL%/*}"
"$PSQL" "$DATABASE_URL" -qAtc "CREATE DATABASE ${RUN}" >/dev/null
drop_db() {
  for i in 1 2 3 4 5; do
    if "$PSQL" "$DATABASE_URL" -qAtc "DROP DATABASE IF EXISTS ${RUN}" >/dev/null 2>&1; then
      echo "dropped ${RUN}"; return 0; fi
    sleep 1
  done
  "$PSQL" "$DATABASE_URL" -qAtc "DROP DATABASE IF EXISTS ${RUN} WITH (FORCE)" >/dev/null && echo "dropped ${RUN} (forced)"
}
trap drop_db EXIT
umask 077
cat > config/test.local.yaml <<YAML
database:
  uri: "${BASE}/${RUN}"
queue:
  uri: "${BASE}/${RUN}"
YAML
echo "test database ${RUN}"
cargo test "$@"
