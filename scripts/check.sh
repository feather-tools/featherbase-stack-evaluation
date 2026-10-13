#!/usr/bin/env bash
# Every check, in the order a verifier would run them. Exits non-zero on the first failure.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== spec: openspec validate"
npx --yes openspec validate --all --strict --no-interactive

echo "== trace: every scenario of a finished task has a test, every test names a scenario"
python3 scripts/trace.py

echo "== no model change without a migration"
(cd server && uv run python manage.py makemigrations --check --dry-run >/dev/null) || { echo "a model changed without a migration"; exit 1; }

echo "== server tests (pytest)"
(cd server && uv run pytest -q)

echo "== generated API client is up to date"
(cd web && pnpm -s gen:api >/dev/null)
git diff --exit-code -- web/src/api/ || { echo "web/src/api is stale: commit the regenerated files"; exit 1; }

echo "== web typecheck"
(cd web && pnpm -s typecheck)

echo "== browser tests (Playwright)"
(cd web && pnpm -s e2e)

echo "== all checks passed"
