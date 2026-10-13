"""Procrastinate set-up: the app's tasks are registered here."""


def on_app_ready(app):
    from imports import import_job  # noqa: F401  (registers run_import)

    return app
