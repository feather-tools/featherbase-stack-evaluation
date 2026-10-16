"""Rows to fix come from a real import of a file with rows that don't fit."""

import json

import pytest

from imports.models import Import
from tests import factories, files
from tests.jobs import run_queued_jobs
from tests.spreadsheet_import.conftest import client_for, purchasing, review, siraj, upload  # noqa: F401

COMMITTED = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


def suppliers(cells=None, n=40):
    """Supplier name, Code, Rating, Since, Notes; cells={(sheet row, header): value}."""
    cells = cells or {}
    header = ["Supplier name", "Code", "Rating", "Since", "Notes"]
    rows = [header] + [[f"Supplier {i}", f"SUP-{i:03}", (i % 5) + 1, f"{(i % 28) + 1:02}/0{(i % 9) + 1}/2021",
                        f"note {i}"] for i in range(1, n + 1)]
    for (sheet_row, name), value in cells.items():
        rows[sheet_row - 1][header.index(name)] = value
    return rows


@pytest.fixture
def imported(upload, client_for, siraj):
    """Import rows (a list of rows, header first) with choices; returns
    (client, the import, its table)."""

    def do(rows, choices=None, *, name="suppliers.xlsx", user=None):
        client = client_for(user or siraj)
        choices = choices or {}
        r = upload(name, files.xlsx({"Suppliers": rows}), user=user)
        r = client.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices),
                        content_type="application/json").json()
        assert r["blocked"] is None, r["blocked"]
        body = {"choices": choices, "snapshot": r["preview"]["snapshot"]}
        started = client.post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body),
                              content_type="application/json")
        assert started.status_code == 202, started.content
        run_queued_jobs()
        imp = Import.objects.select_related("table").get(pk=started.json()["id"])
        assert imp.status == "done", imp.stopped_because
        return client, imp, imp.table

    return do


def listing(client, table, **filters):
    r = client.get(f"/api/tables/{table.id}/rows-to-fix", filters)
    assert r.status_code == 200, r.content
    return r.json()


def row_of(page, number):
    return next(r for r in page["rows"] if r["row_number"] == number)


def cell_of(row, column):
    return next(c for c in row["cells"] if c["column"] == column)


def edit(client, row, cells: dict, *, expect=200):
    r = client.post(f"/api/rows-to-fix/{row['id']}/edit",
                    json.dumps({"cells": cells, "version": row["version"]}), content_type="application/json")
    assert r.status_code == expect, r.content
    return r.json()


def column_id(table, name):
    return table.columns.get(name=name).id


def records(client, table):
    return client.get(f"/api/tables/{table.id}/rows").json()


def editor(table, name="asha", rights=("view", "add", "edit")):
    from tables import rights as r

    user = factories.user(name)
    r.grant(user, table, set(rights))
    return user
