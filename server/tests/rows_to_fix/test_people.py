"""Rows to fix: assign and discuss, who can fix, and someone else changing a
row (task 7.1)."""

import json

import pytest

from tests.rows_to_fix.conftest import (  # noqa: F401
    COMMITTED, cell_of, client_for, column_id, edit, editor, imported, listing, purchasing, review, row_of, siraj,
    suppliers, upload,
)

pytestmark = COMMITTED

FOUR_BAD = {(r, "Rating"): "n/a" for r in (5, 9, 17, 30)}


def post(client, url, body, expect=200):
    r = client.post(url, json.dumps(body), content_type="application/json")
    assert r.status_code == expect, r.content
    return r.json()


def assignees(client, table, **q):
    r = client.get(f"/api/tables/{table.id}/rows-to-fix/assignees", q)
    assert r.status_code == 200, r.content
    return [p["name"] for p in r.json()]


@pytest.mark.scenario("Assign rows")
def test_assign_rows(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    asha = editor(table, "asha")
    done = post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"source": imp.id, "assignee": asha.id})
    assert done == {"assigned": 4}
    mine = listing(client_for(asha), table, assignee="me")
    assert [r["row_number"] for r in mine["rows"]] == [5, 9, 17, 30]
    assert mine["rows"][0]["assignee"] == {"id": asha.id, "name": "Asha"}


@pytest.mark.scenario("Filter by person")
def test_filter_by_person(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    asha, ravi = editor(table, "asha"), editor(table, "ravi")
    rows = listing(client, table)["rows"]
    post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"rows": [rows[0]["id"], rows[1]["id"]],
                                                                "assignee": asha.id})
    post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"rows": [rows[2]["id"]], "assignee": ravi.id})
    page = listing(client, table, assignee=asha.id)
    assert [r["row_number"] for r in page["rows"]] == [5, 9]
    assert [p["name"] for p in page["people"]] == ["Asha", "Ravi"]  # the filter's choices


@pytest.mark.scenario("Only people who can fix")
def test_only_people_who_can_fix(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    editor(table, "asha")
    sam = editor(table, "sam", rights=("view",))
    names = assignees(client, table)
    assert "Asha" in names and "Sam" not in names
    refused = post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"source": imp.id, "assignee": sam.id},
                   expect=409)
    assert refused["message"] == "Sam can't fix these rows."


@pytest.mark.technical("rows to be added can be assigned only to people who can add: editing isn't enough")
def test_assignees_hold_every_right_the_rows_need(imported):
    client, imp, table = imported(suppliers(FOUR_BAD))
    ed = editor(table, "ed", rights=("view", "edit"))
    assert "Ed" not in assignees(client, table)
    refused = post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"source": imp.id, "assignee": ed.id},
                   expect=409)
    assert refused["message"] == "Ed can't fix these rows."


@pytest.mark.scenario("Comment on a row")
def test_comment_on_a_row(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    sam = editor(table, "sam", rights=("view",))
    row = row_of(listing(client_for(sam), table), 17)
    out = post(client_for(sam), f"/api/rows-to-fix/{row['id']}/comments", {"text": "The right code is SUP-019"})
    [comment] = out["comments"]
    assert (comment["by"], comment["text"]) == ("Sam", "The right code is SUP-019")
    assert comment["when"]  # "14 Oct 16:05"
    assert row_of(listing(client, table), 17)["comments"][0]["text"] == "The right code is SUP-019"
    edit(client_for(sam), row, {column_id(table, "Rating"): "3"}, expect=403)


@pytest.mark.scenario("A viewer can't fix")
def test_a_viewer_cant_fix(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    sam = editor(table, "sam", rights=("view",))
    page = listing(client_for(sam), table)
    assert (page["open_count"], page["can_fix"]) == (4, False)
    row = row_of(page, 17)
    edit(client_for(sam), row, {column_id(table, "Rating"): "3"}, expect=403)
    post(client_for(sam), f"/api/rows-to-fix/{row['id']}/discard", {"reason": "x", "version": row["version"]},
         expect=403)
    post(client, f"/api/tables/{table.id}/rows-to-fix/assign", {"rows": [row["id"]], "assignee": sam.id}, expect=409)
    post(client_for(sam), f"/api/rows-to-fix/{row['id']}/comments", {"text": "ok"})


@pytest.mark.scenario("Editing isn't enough to add")
def test_editing_isnt_enough_to_add(imported, client_for):
    client, imp, table = imported(suppliers(FOUR_BAD))
    asha = editor(table, "asha", rights=("view", "edit"))
    row = row_of(listing(client_for(asha), table), 17)
    out = edit(client_for(asha), row, {column_id(table, "Rating"): "3"})
    assert (out["status"], out["can_save"], cell_of(out, "Rating")["shown"]) == ("open", False, "3")
    post(client_for(asha), f"/api/rows-to-fix/{row['id']}/save", {"version": out["version"]}, expect=403)
    gone = post(client_for(asha), f"/api/rows-to-fix/{row['id']}/discard", {"reason": "dup", "version": out["version"]})
    assert gone["status"] == "discarded"


@pytest.mark.scenario("Someone else changed the row")
def test_someone_else_changed_the_row(imported, client_for):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a", (17, "Since"): "next week"}))
    asha = editor(table, "asha")
    row = row_of(listing(client, table), 17)  # I open it
    edit(client_for(asha), row, {column_id(table, "Rating"): "3"})  # Asha saves it
    refused = edit(client, row, {column_id(table, "Since"): "11/02/2021"}, expect=409)
    assert refused["message"] == "Asha changed this row while you were editing it. Your change wasn't saved."
    assert cell_of(refused["row"], "Rating")["shown"] == "3"  # the row as it is now
