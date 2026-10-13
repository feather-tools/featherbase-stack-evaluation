import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from tests import factories


@pytest.fixture
def siraj(db):
    return factories.user("siraj", admin=True, country="IN", time_zone="Asia/Kolkata", date_order="day/month")


@pytest.fixture
def purchasing(db, siraj):
    return factories.module("Purchasing", creators=[siraj])


@pytest.fixture
def client_for():
    def make(user):
        c = Client()
        c.force_login(user)
        return c

    return make


@pytest.fixture
def upload(client_for, siraj, purchasing):
    """Upload `data` as `name` for `user` (Siraj by default); returns the review JSON."""

    def do(name: str, data: bytes, *, user=None, module=None, expect=200):
        c = client_for(user or siraj)
        payload = {"file": SimpleUploadedFile(name, data)}
        if module is not False:
            payload["started_from"] = str((module or purchasing).id)
        r = c.post("/api/uploads", payload)
        assert r.status_code == expect, r.content
        return r.json()

    return do
