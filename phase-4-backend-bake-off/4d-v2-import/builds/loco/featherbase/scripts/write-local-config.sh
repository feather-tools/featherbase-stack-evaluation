#!/usr/bin/env bash
# Writes config/development.local.yaml (gitignored) from DATABASE_URL, so the
# connection string never lands in a committed file.
#   DATABASE_URL=postgres://user:pass@localhost:5432/db ./scripts/write-local-config.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL (e.g. source your env file first)}"
umask 077
cat > config/development.local.yaml <<YAML
database:
  uri: "${DATABASE_URL}"
queue:
  uri: "${DATABASE_URL}"
YAML
echo "wrote config/development.local.yaml"
