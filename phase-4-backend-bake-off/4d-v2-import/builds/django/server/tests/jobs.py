"""Run Procrastinate jobs for tests: queued jobs in this process through a
real worker, or a worker in its own process, to kill or freeze."""

import os
import subprocess
import sys
from pathlib import Path

from django.conf import settings
from procrastinate.contrib.django import app

SERVER = Path(__file__).resolve().parent.parent


def run_queued_jobs(queues=("imports",)) -> None:
    with app.replace_connector(app.connector.get_worker_connector()):
        app.run_worker(wait=False, install_signal_handlers=False, listen_notify=False, queues=list(queues))


def worker_environment() -> dict[str, str]:
    """The environment of a worker process: the test database and this
    test's media folder."""
    return {**os.environ, "DB_DATABASE": settings.DATABASES["default"]["NAME"],
            "FEATHERBASE_MEDIA_ROOT": str(settings.MEDIA_ROOT), "PYTHONUNBUFFERED": "1"}


def worker_process(queues=("imports",)) -> subprocess.Popen:
    """A Procrastinate worker in its own process, on the test database.
    The caller stops it (it is the caller's process to kill)."""
    return subprocess.Popen(
        [sys.executable, str(SERVER / "manage.py"), "procrastinate", "worker", "--concurrency", "1",
         "--queues", ",".join(queues)],
        cwd=SERVER, env=worker_environment(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
