#!/usr/bin/env bash
# Launch the three headless workers for one change (D28).
#   runs/launch.sh 01
# Preflight first: the CLI must be signed in and the model alias must resolve
# to Opus 5.5, or nothing launches.
set -euo pipefail

CHANGE="${1:?usage: launch.sh <change number, e.g. 01>}"
E=/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-evaluation
I=/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations
MODEL=opus
FLAGS=(--model "$MODEL" --effort high --permission-mode auto --output-format stream-json --verbose)

# Docker's credential helper on this machine can block on a Keychain prompt;
# every worker gets the same anonymous client config (D30).
export DOCKER_CONFIG="$E/secrets/docker-anon"
export DOCKER_HOST="unix:///Users/siraj/.docker/run/docker.sock"

echo "Preflight: sign-in and model"
pre=$(cd "$E/runs" && claude -p "Reply with exactly: OK" --model "$MODEL" --output-format json 2>&1 || true)
echo "$pre" | python3 -c '
import json, sys
t = sys.stdin.read()
d = json.loads(t[t.index("{"):])
models = list(d.get("modelUsage", {}))
if d.get("is_error"):
    sys.exit(f"Preflight failed: {d.get(\"result\")}")
if not any("opus-5-5" in m for m in models):
    sys.exit(f"Preflight: model alias resolved to {models}, not Opus 5.5 — not launching")
print("  ok:", models)
'

for s in adonis encore elysia; do
  dir="$E/runs/$CHANGE/$s"
  mkdir -p "$dir"
  [ -f "$dir/session-id" ] && { echo "$s: already launched ($(cat "$dir/session-id"))"; continue; }
  id=$(uuidgen | tr 'A-Z' 'a-z')
  echo "$id" > "$dir/session-id"
  date -u +%Y-%m-%dT%H:%M:%SZ > "$dir/assigned-at"
  (
    cd "$I/$s"
    nohup claude -p "$(cat "$dir/prompt.md")" "${FLAGS[@]}" \
      --session-id "$id" --add-dir "$I/$s-harness" \
      > "$dir/stream.jsonl" 2> "$dir/stderr.log"
    echo $? > "$dir/exit-code"
    date -u +%Y-%m-%dT%H:%M:%SZ > "$dir/ended-at"
  ) &
  echo "$s: launched session $id"
done
