# Change-01 suite validation (D14) — 2026-09-28

Reference app: `../reference` (plain Node + postgres + static page).

Clean run: 13/13 passed (`clean/results.json`).

Fault injection — every fault must fail at least one check (`faults.txt`):
all 11 caught — rename_changes_id, delete_wrong_row, html_render, in_memory,
startup_wipe, startup_seed, wrong_status, missing_labels, malformed_500,
client_only, no_404.

Suite defects found and fixed during validation (before any worker saw it):
1. Malformed-JSON bodies were sent as strings, which Playwright JSON-encodes
   into *valid* JSON — now sent as raw bytes.
2. Accessible names matched as case-insensitive substrings, so "Todo title"
   also matched "New todo title" — all role names now match exactly.
Environment: Playwright 1.63 Chromium (headless shell v1243) installed as a
shared prerequisite.
