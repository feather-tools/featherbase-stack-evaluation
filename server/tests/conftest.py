"""Test set-up shared by every test (design §14.1).

- The test database is fb2_django_t_<checkout hash> (settings), so a second
  checkout on this machine never touches ours.
- At the end, every connection is closed before the database is dropped,
  and the drop is retried.
- After every test that commits (transaction=True), Procrastinate's tables,
  which Django's flush leaves alone, are emptied and runtime tables dropped.
"""

import time

import pytest
from django.db import connection, connections
from django.test.utils import setup_databases, teardown_databases


def _clear_committed_state() -> None:
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
            "AND (tablename ~ '^t_[0-9]+$')"
        )
        for (name,) in cursor.fetchall():
            cursor.execute(f'DROP TABLE IF EXISTS "{name}" CASCADE')
        cursor.execute(
            "TRUNCATE procrastinate_events, procrastinate_jobs, "
            "procrastinate_workers, procrastinate_periodic_defers CASCADE"
        )


@pytest.fixture(scope="session")
def django_db_setup(request, django_test_environment, django_db_blocker):
    with django_db_blocker.unblock():
        config = setup_databases(verbosity=0, interactive=False, keepdb=False)
        _clear_committed_state()
    yield
    with django_db_blocker.unblock():
        connections.close_all()
        for attempt in range(5):
            try:
                teardown_databases(config, verbosity=0)
                break
            except Exception:
                if attempt == 4:
                    raise
                connections.close_all()
                time.sleep(0.5)


@pytest.fixture(autouse=True)
def _clean_after_committing_tests(request):
    yield
    marker = request.node.get_closest_marker("django_db")
    if marker and marker.kwargs.get("transaction"):
        db_blocker = request.getfixturevalue("django_db_blocker")
        with db_blocker.unblock():
            _clear_committed_state()


@pytest.fixture(autouse=True)
def _media_in_a_temporary_folder(settings, tmp_path_factory):
    """Stored files go to a throwaway folder, never server/var/media."""
    settings.MEDIA_ROOT = str(tmp_path_factory.mktemp("media"))
