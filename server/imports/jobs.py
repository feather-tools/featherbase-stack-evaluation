"""Procrastinate set-up (PROCRASTINATE_ON_APP_READY): adds this app's tasks."""


def on_app_ready(app):
    from imports.import_job import tasks

    app.add_tasks_from(tasks, namespace="featherbase")
    return app
