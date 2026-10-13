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


@pytest.fixture
def review(client_for, siraj):
    """POST choices for an upload; returns the review JSON."""
    import json

    def do(upload_id: str, choices: dict, *, user=None, expect=200):
        c = client_for(user or siraj)
        r = c.post(f"/api/uploads/{upload_id}/review", json.dumps(choices), content_type="application/json")
        assert r.status_code == expect, r.content
        return r.json()

    return do


def column(review_json, header):
    return next(c for c in review_json["columns"] if c["header"] == header)


def note(col, key):
    return next((n for n in col["notes"] if n["key"] == key), None)
