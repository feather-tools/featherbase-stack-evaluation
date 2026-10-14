"""Run the app for the browser tests, on its own database and ports.

Creates fb2_django_t_<checkout hash>_e2e, migrates and seeds it, starts
Django (serving the built web app) and two Procrastinate workers on a port the
OS chooses, and prints one JSON line: {"base_url": ..., "pids": [...]}.
It then waits for its stdin to close, stops the processes it started (by
PID) and drops the database.

    uv run python scripts/e2e_stack.py
"""

from __future__ import annotations

import hashlib
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import psycopg

SERVER = Path(__file__).resolve().parent.parent


def load_env() -> dict[str, str]:
    env = dict(os.environ)
    path = SERVER / ".env"
    if path.exists():
        for line in path.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip())
    return env


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def admin_connection(env):
    return psycopg.connect(
        host=env.get("DB_HOST", "localhost"), port=env.get("DB_PORT", "5432"),
        user=env["DB_USER"], password=env["DB_PASSWORD"], dbname=env["DB_DATABASE"], autocommit=True,
    )


def main() -> int:
    env = load_env()
    suffix = env.get("FB2_TEST_DB_SUFFIX") or hashlib.sha1(str(SERVER).encode()).hexdigest()[:8]
    db = f"fb2_django_t_{suffix}_e2e"
    with admin_connection(env) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{db}" WITH (FORCE)')
        conn.execute(f'CREATE DATABASE "{db}"')
    media = tempfile.mkdtemp(prefix="fb2-e2e-media-")
    child_env = {**env, "DB_DATABASE": db, "FEATHERBASE_MEDIA_ROOT": media, "DJANGO_DEBUG": "1",
                 "PYTHONUNBUFFERED": "1",
                 # slice 7's Try it: this file's first attempt fails after row 5,000
                 "FEATHERBASE_FAIL_IMPORT_AFTER_ROW": "5000", "FEATHERBASE_FAIL_IMPORT_FILE": "fail-mid-import.xlsx"}
    manage = [sys.executable, str(SERVER / "manage.py")]
    log = open(Path(media) / "server.log", "w")
    subprocess.run([*manage, "migrate", "--noinput", "-v", "0"], env=child_env, check=True, stdout=log)
    subprocess.run([*manage, "seed"], env=child_env, check=True, stdout=log)
    port = free_port()
    procs = [
        subprocess.Popen([*manage, "runserver", f"127.0.0.1:{port}", "--noreload"],
                         env=child_env, stdout=log, stderr=subprocess.STDOUT),
        subprocess.Popen([*manage, "procrastinate", "worker", "--concurrency", "4", "--queues", "imports"],
                         env=child_env, stdout=log, stderr=subprocess.STDOUT),
        subprocess.Popen([*manage, "procrastinate", "worker", "--queues", "maintenance"],
                         env=child_env, stdout=log, stderr=subprocess.STDOUT),
    ]
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(f"{base}/api/auth/csrf", timeout=1)
            break
        except Exception:
            time.sleep(0.2)
    else:
        print(json.dumps({"error": f"server didn't start; see {log.name}"}), flush=True)
    print(json.dumps({"base_url": base, "pids": [p.pid for p in procs], "log": log.name, "db": db}), flush=True)
    try:
        sys.stdin.read()  # until the test runner closes our stdin
    finally:
        for p in procs:
            p.send_signal(signal.SIGTERM)
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
        with admin_connection(env) as conn:
            conn.execute(f'DROP DATABASE IF EXISTS "{db}" WITH (FORCE)')
    return 0


if __name__ == "__main__":
    sys.exit(main())
