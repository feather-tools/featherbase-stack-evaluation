import json

import pytest
from django.test import Client

from tests import factories

pytestmark = pytest.mark.django_db


def _csrf_client() -> tuple[Client, str]:
    client = Client(enforce_csrf_checks=True)
    client.get("/api/auth/csrf")
    return client, client.cookies["csrftoken"].value


@pytest.mark.technical("sign in with a seeded user starts a session")
def test_sign_in_starts_a_session():
    factories.user("asha", password="secret")
    client, token = _csrf_client()
    r = client.post(
        "/api/auth/sign-in",
        json.dumps({"username": "asha", "password": "secret"}),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert r.status_code == 200, r.content
    assert r.json()["name"] == "Asha"
    assert client.get("/api/auth/me").json()["username"] == "asha"


@pytest.mark.technical("a wrong password is refused in the one error shape")
def test_wrong_password_is_refused():
    factories.user("asha", password="secret")
    client, token = _csrf_client()
    r = client.post(
        "/api/auth/sign-in",
        json.dumps({"username": "asha", "password": "nope"}),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert r.status_code == 401
    assert r.json() == {"message": "That username and password don't match."}


@pytest.mark.technical("sign-in checks CSRF even though it needs no session")
def test_sign_in_needs_the_csrf_token():
    factories.user("asha", password="secret")
    client, _ = _csrf_client()
    r = client.post(
        "/api/auth/sign-in",
        json.dumps({"username": "asha", "password": "secret"}),
        content_type="application/json",
    )
    assert r.status_code == 403


@pytest.mark.technical("signed out, every operation answers 401 with a message")
def test_signed_out_is_401_with_a_message():
    r = Client().get("/api/auth/me")
    assert r.status_code == 401
    assert r.json() == {"message": "Sign in to continue."}


@pytest.mark.technical("a request body that fails validation answers 422 with a message")
def test_validation_errors_use_the_one_shape():
    client, token = _csrf_client()
    r = client.post(
        "/api/auth/sign-in", json.dumps({"username": 3}), content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert r.status_code == 422
    assert set(r.json()) == {"message"}
