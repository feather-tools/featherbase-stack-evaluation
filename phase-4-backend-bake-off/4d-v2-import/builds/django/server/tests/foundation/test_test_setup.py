import pytest
from django.db import connections


@pytest.mark.technical("the test database is per checkout and the progress alias is a second connection to it")
@pytest.mark.django_db(transaction=True, databases=["default", "progress"])
def test_test_database_is_per_checkout_with_a_second_connection():
    default, progress = connections["default"], connections["progress"]
    name = default.settings_dict["NAME"]
    assert name.startswith("fb2_django_t_") and len(name) == len("fb2_django_t_") + 8
    assert progress.settings_dict["NAME"] == name
    with default.cursor() as a, progress.cursor() as b:
        a.execute("SELECT pg_backend_pid()")
        b.execute("SELECT pg_backend_pid()")
        assert a.fetchone() != b.fetchone()
    assert progress.settings_dict["CONN_MAX_AGE"] == 0
