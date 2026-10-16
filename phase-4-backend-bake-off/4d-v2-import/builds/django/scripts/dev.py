#!/usr/bin/env python3
"""Run Featherbase for development: Django, two Procrastinate workers (imports,
and the maintenance sweep) and the Vite dev server, on ports the OS chooses (or API_PORT / WEB_PORT).

    python3 scripts/dev.py            # prints the URL; Ctrl-C stops everything

It stops only the processes it started.
"""

import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main() -> int:
    api = int(os.environ.get("API_PORT") or free_port())
    web = int(os.environ.get("WEB_PORT") or free_port())
    env = {**os.environ, "API_PORT": str(api), "WEB_PORT": str(web), "PYTHONUNBUFFERED": "1",
           "FEATHERBASE_WEB_ORIGINS": f"http://127.0.0.1:{web},http://localhost:{web}"}
    server = ROOT / "server"
    procs = [
        subprocess.Popen(["uv", "run", "python", "manage.py", "runserver", f"127.0.0.1:{api}", "--noreload"],
                         cwd=server, env=env),
        subprocess.Popen(["uv", "run", "python", "manage.py", "procrastinate", "worker", "--concurrency", "4",
                          "--queues", "imports"], cwd=server, env=env),
        # The liveness sweep on its own worker, so long imports never delay it.
        subprocess.Popen(["uv", "run", "python", "manage.py", "procrastinate", "worker", "--queues", "maintenance"],
                         cwd=server, env=env),
        subprocess.Popen(["pnpm", "exec", "vite", "--host", "127.0.0.1", "--port", str(web), "--strictPort"],
                         cwd=ROOT / "web", env=env),
    ]
    for _ in range(100):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{web}/api/auth/csrf", timeout=1)
            break
        except Exception:
            time.sleep(0.3)
    print(f"\nFeatherbase is running: http://127.0.0.1:{web}/  (API on {api}; PIDs "
          f"{', '.join(str(p.pid) for p in procs)})", flush=True)
    try:
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            if p.poll() is None:
                p.send_signal(signal.SIGTERM)
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
    return 0


if __name__ == "__main__":
    sys.exit(main())
