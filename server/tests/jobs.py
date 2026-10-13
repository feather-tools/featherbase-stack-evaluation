"""Run queued Procrastinate jobs in the test process, through a real worker."""

from procrastinate.contrib.django import app


def run_queued_jobs() -> None:
    with app.replace_connector(app.connector.get_worker_connector()):
        app.run_worker(wait=False, install_signal_handlers=False, listen_notify=False, queues=["imports"])
