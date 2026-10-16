"""Rows to fix (tables/rows-to-fix), tasks 4.3–4.6, through the API, on rows
a real import sent there."""

import datetime as dt
import io
import json
import threading
import time

import openpyxl
import pytest
from django.db import connections

from rows_to_fix.models import RowToFix
from tables.models import RecordChange
from tests import files
from tests.files import Fmt
from tests.rows_to_fix.conftest import (
    COMMITTED, cell_of, column_id, edit, editor, listing, records, row_of, suppliers,
)

pytestmark = COMMITTED


def stored(table, column, record_id):
    with connections["default"].cursor() as c:
        c.execute(f"SELECT c_{column_id(table, column)} FROM t_{table.id} WHERE id = %s", [record_id])
        return c.fetchone()[0]


# --- Rows wait until they are fixed ------------------------------------------

@pytest.mark.scenario("A row waits with its problems")
def test_a_row_waits_with_its_problems(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    page = listing(client, table)
    row = row_of(page, 17)
    assert (row["status"], row["action_label"], row["file_name"]) == ("open", "to be added", "suppliers.xlsx")
    assert row["reason"] == "Rating: “n/a” isn't a whole number"
    rating = cell_of(row, "Rating")
    assert (rating["shown"], rating["problem"]) == ("n/a", "isn't a whole number")
    assert cell_of(row, "Supplier name")["problem"] is None


@pytest.mark.scenario("The count on the table")
def test_the_count_on_the_table(imported):
    bad = {(r, "Rating"): "n/a" for r in range(2, 25)}  # 23 rows
    client, imp, table = imported(suppliers(bad), {"columns": [{"position": 3, "type": "whole_number"}]})
    assert records(client, table)["rows_to_fix"] == 23
    assert listing(client, table)["open_count"] == 23


@pytest.mark.scenario("See the original value")
def test_see_the_original_value(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = row_of(listing(client, table), 17)
    row = edit(client, row, {column_id(table, "Rating"): "three"})
    rating = cell_of(row, "Rating")
    assert (rating["shown"], rating["original"]) == ("three", "n/a")


def second_import(table, rows_like, user, name="vendors.csv"):
    """Another import's waiting row in the same table. Imports into an
    existing table are slice 5, so this one is made directly."""
    from imports.models import Import, ImportColumn
    from rows_to_fix.models import Problem
    from tables.values.cells import Cell
    from rows_to_fix import cells

    first = table.imports.first()
    imp = Import.objects.create(destination="existing", module=table.module, table=table, table_name=table.name,
                                file_name=name, status="done", sent_to_fix=1, created_by=user)
    for c in first.columns.all():
        c.pk, c.source = None, imp
        c.save()
    rating = table.columns.get(name="Rating")
    current = {str(col.id): {"held": cells.to_json(Cell.text(v))} for col, v in zip(table.columns.all(), rows_like)}
    row = RowToFix.objects.create(table=table, source=imp, row_number=5, current=current,
                                  original={str(i + 1): cells.to_json(Cell.text(v)) for i, v in enumerate(rows_like)},
                                  problems=[{"column_id": rating.id, "column": "Rating", "reason": "isn't a whole number",
                                             "value": rows_like[2]}])
    Problem.objects.create(row=row, table=table, column=rating, reason="isn't a whole number", value_key="")
    return imp, row


@pytest.mark.scenario("Filter by import")
def test_filter_by_import(imported, siraj):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    other, _ = second_import(table, ["Vendor 1", "V-1", "bad", "", "x"], siraj)
    assert len(listing(client, table)["rows"]) == 2
    page = listing(client, table, source=imp.id)
    assert [r["row_number"] for r in page["rows"]] == [17]
    assert {i["id"] for i in page["imports"]} == {imp.id, other.id}


@pytest.mark.scenario("Filter by problem")
def test_filter_by_problem(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a", (20, "Since"): "next week"}))
    page = listing(client, table, problem="isn't a whole number")
    assert [r["row_number"] for r in page["rows"]] == [17]
    assert "isn't a whole number" in listing(client, table)["problems"]


# --- Fix a row -------------------------------------------------------------

@pytest.mark.scenario("A fixed row joins the table")
def test_a_fixed_row_joins_the_table(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = edit(client, row_of(listing(client, table), 17), {column_id(table, "Rating"): "3"})
    assert (row["status"], row["problems"]) == ("added", [])
    assert stored(table, "Rating", row["record_id"]) == 3
    assert records(client, table)["total"] == 40
    assert imp.added_records.filter(record_id=row["record_id"]).exists()
    change = RecordChange.objects.get(table=table, record_id=row["record_id"])
    assert change.source_import_id == imp.id


@pytest.mark.scenario("Still doesn't fit")
def test_still_doesnt_fit(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = edit(client, row_of(listing(client, table), 17), {column_id(table, "Rating"): "three"})
    assert row["status"] == "open"
    assert row["reason"] == "Rating: “three” isn't a whole number"


@pytest.mark.scenario("A repeated key is checked against the table")
def test_a_repeated_key_is_checked_against_the_table(imported):
    client, imp, table = imported(suppliers({(10, "Code"): "SUP-002"}), {"key_column": 2})
    # Row 3 (SUP-002) was added by the import itself, after row 10 was planned.
    assert row_of(listing(client, table), 10)["reason"] == "Code: “SUP-002” already exists"


@pytest.mark.technical("a repeated key waits as \"is also in row <n>\" while row <n> waits too")
def test_a_repeated_key_while_its_first_row_waits(imported):
    client, imp, table = imported(suppliers({(3, "Rating"): "n/a", (10, "Code"): "SUP-002"}), {"key_column": 2})
    page = listing(client, table)
    assert row_of(page, 10)["reason"] == "Code: “SUP-002” is also in row 3"
    edit(client, row_of(page, 3), {column_id(table, "Rating"): "4"})
    assert row_of(listing(client, table), 10)["reason"] == "Code: “SUP-002” already exists"


@pytest.mark.scenario("Typed text is read as the import read it")
def test_typed_text_is_read_as_the_import_read_it(imported, siraj):
    siraj.date_order = "month/day"
    siraj.save()  # my own order differs from the column's
    rows = suppliers({(17, "Since"): "next week"})
    client, imp, table = imported(rows, {"columns": [{"position": 4, "type": "date", "date_order": "day/month"}]})
    row = edit(client, row_of(listing(client, table), 17), {column_id(table, "Since"): "11/02/2021"})
    assert row["status"] == "added"
    assert stored(table, "Since", row["record_id"]) == dt.date(2021, 2, 11)


@pytest.mark.scenario("Fixing while an import runs")
def test_fixing_while_an_import_runs(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = row_of(listing(client, table), 17)
    rating = column_id(table, "Rating")
    with connections["progress"].cursor() as c:  # another session holds the table, as an import does
        c.execute("BEGIN")
        c.execute("SELECT pg_advisory_xact_lock(1, %s)", [table.id])
        started = time.monotonic()
        refused = edit(client, row, {rating: "3"}, expect=409)
        assert time.monotonic() - started >= 2.5  # it waited a few seconds first
        c.execute("COMMIT")
    assert refused["message"] == f"An import into {table.name} is running; try again in a moment."
    kept = RowToFix.objects.get(pk=row["id"])
    assert (kept.status, kept.current[str(rating)]) == ("open", {"typed": "3"})  # the edit is kept
    assert refused["row"]["version"] == kept.version
    # checked as it now is: no stale reason beside the kept "3" (D32)
    assert (refused["row"]["reason"], refused["row"]["fits_now"]) == ("", True)


@pytest.mark.scenario("Fixing while an import runs")
def test_a_fix_is_saved_as_soon_as_the_import_lets_it(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = row_of(listing(client, table), 17)
    held = threading.Event()

    def import_for_a_second():
        with connections["progress"].cursor() as c:
            c.execute("BEGIN")
            c.execute("SELECT pg_advisory_xact_lock(1, %s)", [table.id])
            held.set()
            time.sleep(1)
            c.execute("COMMIT")
        connections["progress"].close()

    t = threading.Thread(target=import_for_a_second)
    t.start()
    held.wait(5)
    row = edit(client, row, {column_id(table, "Rating"): "3"})
    t.join()
    assert row["status"] == "added"


@pytest.mark.technical("an edit made against an old version is refused, naming who changed the row")
def test_an_edit_against_an_old_version(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a", (17, "Since"): "next week"}))
    row = row_of(listing(client, table), 17)
    edit(client, row, {column_id(table, "Rating"): "3"})
    refused = edit(client, row, {column_id(table, "Since"): "11/02/2021"}, expect=409)
    assert refused["message"] == "Siraj changed this row while you were editing it. Your change wasn't saved."
    assert refused["row"]["version"] == row["version"] + 1


# --- Reasons, and never losing a value ------------------------------------

@pytest.mark.scenario("A row with two bad cells")
def test_a_row_with_two_bad_cells(imported, upload, review):
    rows = suppliers({(17, "Rating"): "n/a", (17, "Supplier name"): None})
    choices = {"columns": [{"position": 1, "required": True}]}
    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    assert review(r["upload_id"], choices)["preview"]["counts"] == "39 will be added · 1 will go to Rows to fix"
    client, imp, table = imported(rows, choices)
    assert row_of(listing(client, table), 17)["reason"] == "Rating: “n/a” isn't a whole number; Supplier name: is blank"


@pytest.mark.scenario("A value is never blanked")
def test_a_value_is_never_blanked(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "twelve"}))
    row = row_of(listing(client, table), 17)
    assert cell_of(row, "Rating")["shown"] == "twelve"
    assert records(client, table)["total"] == 39  # it wasn't added with Rating blank


@pytest.mark.technical("a held cell keeps the file's value, not the text it shows (12.345 shown as 12.35)")
def test_held_cells_keep_the_value(imported):
    from decimal import Decimal

    rows = [["Name", "Weight"]] + [[f"N{i}", Fmt(1.5, "0.00")] for i in range(20)]
    rows[5] = [None, Fmt(12.345, "0.00")]  # sheet row 6: a blank required Name
    client, imp, table = imported(rows, {"columns": [{"position": 1, "required": True}]})
    row = row_of(listing(client, table), 6)
    assert cell_of(row, "Weight")["shown"] == "12.35"
    row = edit(client, row, {column_id(table, "Name"): "N5"})
    assert row["status"] == "added"
    assert stored(table, "Weight", row["record_id"]) == Decimal("12.345")


@pytest.mark.technical("a NUL in a waiting row's text is kept and read back exactly")
def test_nul_in_a_waiting_row(imported):
    rows = suppliers({(17, "Notes"): "a\x00b"})
    client, imp, table = imported(rows)
    row = row_of(listing(client, table), 17)
    assert cell_of(row, "Notes")["shown"] == "a\x00b"
    assert row["reason"] == "Notes: “a\x00b” has a character that can't be stored"


# --- Fix a group at once ----------------------------------------------------

@pytest.mark.scenario("Round all")
def test_round_all(imported):
    rows = [["Name", "Quantity"]] + [[f"N{i}", i] for i in range(1, 21)]
    rows[3][1], rows[6][1], rows[9][1] = 3.5, 2.5, 4.25
    client, imp, table = imported(rows, {"columns": [{"position": 2, "type": "whole_number"}]})
    page = listing(client, table)
    fix = next(f for f in page["fixes"] if f["kind"] == "round")
    assert fix["label"] == "Round all 3"
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fix["id"]}),
                    content_type="application/json")
    assert r.status_code == 200, r.content
    added = RowToFix.objects.filter(table=table).order_by("row_number")
    assert [w.status for w in added] == ["added"] * 3
    assert [stored(table, "Quantity", w.record_id) for w in added] == [4, 3, 4]
    notes = [RecordChange.objects.get(table=table, record_id=w.record_id).note for w in added]
    assert notes == ["rounded 3.5 to 4", "rounded 2.5 to 3", "rounded 4.25 to 4"]


def blank_names(n=5):
    rows = [["Supplier name", "Code"]] + [[f"Supplier {i}", f"S{i}"] for i in range(1, 21)]
    for i in range(n):
        rows[2 + i][0] = None
    return rows


@pytest.mark.scenario("Fill all with a value")
def test_fill_all_with_a_value(imported):
    client, imp, table = imported(blank_names(), {"columns": [{"position": 1, "required": True}]})
    fix = next(f for f in listing(client, table)["fixes"] if f["kind"] == "fill")
    assert fix["label"] == "Fill all with…"
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix",
                    json.dumps({"fix": fix["id"], "value": "Unknown"}), content_type="application/json")
    assert r.status_code == 200, r.content
    waiting = list(RowToFix.objects.filter(table=table))
    assert [w.status for w in waiting] == ["added"] * 5
    assert {stored(table, "Supplier name", w.record_id) for w in waiting} == {"Unknown"}


@pytest.mark.scenario("Fill only the selected rows")
def test_fill_only_the_selected_rows(imported):
    client, imp, table = imported(blank_names(), {"columns": [{"position": 1, "required": True}]})
    page = listing(client, table)
    fix = next(f for f in page["fixes"] if f["kind"] == "fill")
    chosen = [r["id"] for r in page["rows"][:2]]
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix",
                    json.dumps({"fix": fix["id"], "value": "Unknown", "rows": chosen}), content_type="application/json")
    assert r.status_code == 200, r.content
    assert sorted(RowToFix.objects.filter(table=table).values_list("status", flat=True)) == ["added"] * 2 + ["open"] * 3


@pytest.mark.scenario("Make the column Long text")
def test_make_the_column_long_text(imported):
    rows = [["Name", "Notes"]] + [[f"N{i}", f"note {i}"] for i in range(20)]
    rows[4][1] = "x" * 300
    client, imp, table = imported(rows, {"columns": [{"position": 2, "type": "text"}]})
    fix = next(f for f in listing(client, table)["fixes"] if f["kind"] == "long_text")
    assert fix["label"] == "Make Notes Long text"
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fix["id"]}),
                    content_type="application/json")
    assert r.status_code == 200, r.content
    assert table.columns.get(name="Notes").type == "long_text"
    assert RowToFix.objects.get(table=table).status == "added"


@pytest.mark.scenario("Add as an option")
def test_add_as_an_option(imported, siraj):
    """It can't arise in a new-table import (a choice's options come from
    its values), so the column's options are narrowed first (V5)."""
    rows = [["Name", "City", "Rating"]] + [[f"N{i}", ["Chennai", "Mumbai"][i % 2], i % 5] for i in range(20)]
    rows[3][2] = rows[7][2] = "n/a"
    rows[3][1] = rows[7][1] = "Pune"
    client, imp, table = imported(rows, {"columns": [{"position": 2, "type": "single_choice"}]})
    city = table.columns.get(name="City")
    city.options = ["Chennai", "Mumbai"]
    city.save()
    for w in RowToFix.objects.filter(table=table):  # now Rating is fixed by hand, and City is the problem
        row = row_of(listing(client, table), w.row_number)
        edit(client, row, {column_id(table, "Rating"): "3"})
    page = listing(client, table)
    assert {r["reason"] for r in page["rows"]} == {"City: “Pune” isn't one of the options"}
    fix = next(f for f in page["fixes"] if f["kind"] == "add_option")
    assert fix["label"] == "Add Pune as an option"
    r = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fix["id"]}),
                    content_type="application/json")
    assert r.status_code == 200, r.content
    city.refresh_from_db()
    assert city.options == ["Chennai", "Mumbai", "Pune"]
    assert list(RowToFix.objects.filter(table=table).values_list("status", flat=True)) == ["added", "added"]


@pytest.mark.scenario("A fixer who can't change the table")
def test_a_fixer_who_cant_change_the_table(imported, client_for):
    rows = [["Name", "Notes"]] + [[f"N{i}", f"note {i}"] for i in range(20)]
    rows[4][1] = "x" * 300
    _, imp, table = imported(rows, {"columns": [{"position": 2, "type": "text"}]})
    asha = editor(table, rights=("view", "edit"))
    page = listing(client_for(asha), table)
    assert [f["kind"] for f in page["fixes"]] == []  # no "Make Notes Long text"
    fix_id = "long_text:" + str(column_id(table, "Notes"))
    r = client_for(asha).post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fix_id}),
                              content_type="application/json")
    assert r.status_code == 403


# --- Discard, export --------------------------------------------------------

@pytest.mark.scenario("Discard a row")
def test_discard_a_row(imported):
    client, imp, table = imported(suppliers({(9, "Rating"): "n/a"}))
    row = row_of(listing(client, table), 9)
    r = client.post(f"/api/rows-to-fix/{row['id']}/discard",
                    json.dumps({"reason": "duplicate of row 3", "version": row["version"]}),
                    content_type="application/json")
    assert r.status_code == 200, r.content
    discarded = listing(client, table, status="discarded")
    assert [(r["row_number"], r["discard_reason"]) for r in discarded["rows"]] == [(9, "duplicate of row 3")]
    assert listing(client, table)["rows"] == []
    empty = client.post(f"/api/rows-to-fix/{row['id']}/discard", json.dumps({"reason": " ", "version": 9}),
                        content_type="application/json")
    assert empty.status_code == 422


def exported(client, table, **filters):
    r = client.get(f"/api/tables/{table.id}/rows-to-fix/export", filters)
    assert r.status_code == 200, r.content
    ws = openpyxl.load_workbook(io.BytesIO(r.content)).active
    return [[c.value for c in row] for row in ws.iter_rows()]


@pytest.mark.scenario("Export rows from one import")
def test_export_rows_from_one_import(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a", (17, "Since"): "next week",
                                               (20, "Rating"): "x"}))
    row = row_of(listing(client, table), 20)
    edit(client, row, {column_id(table, "Rating"): "y"})
    sheet = exported(client, table, source=imp.id)
    assert sheet[0] == ["Row", "Reason", "Supplier name", "Code", "Rating", "Since", "Notes"]
    assert sheet[1] == [17, "Rating: “n/a” isn't a whole number; Since: “next week” isn't a date", "Supplier 16",
                        "SUP-016", "n/a", "next week", "note 16"]
    assert sheet[2][:5] == [20, "Rating: “y” isn't a whole number", "Supplier 19", "SUP-019", "y"]


@pytest.mark.scenario("Export rows from several imports")
def test_export_rows_from_several_imports(imported, siraj):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    second_import(table, ["Vendor 1", "V-1", "bad", "", "x"], siraj)
    sheet = exported(client, table)
    assert sheet[0] == ["Row", "File", "Reason", "Supplier name", "Code", "Rating", "Since", "Notes"]
    assert [r[:3] for r in sheet[1:]] == [[17, "suppliers.xlsx", "Rating: “n/a” isn't a whole number"],
                                          [5, "vendors.csv", "Rating: “bad” isn't a whole number"]]


@pytest.mark.scenario("Skipped columns in the export")
def test_skipped_columns_in_the_export(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}), {"columns": [{"position": 5, "skip": True}]})
    sheet = exported(client, table, source=imp.id)
    assert sheet[0] == ["Row", "Reason", "Supplier name", "Code", "Rating", "Since", "Notes"]
    assert sheet[1][-1] == "note 16"  # the file's original value


@pytest.mark.technical("someone who can only view the table sees its Rows to fix but can't fix them")
def test_a_viewer_cannot_fix(imported, client_for):
    _, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    sam = editor(table, "sam", rights=("view",))
    page = listing(client_for(sam), table)
    assert page["can_fix"] is False
    row = row_of(page, 17)
    edit(client_for(sam), row, {column_id(table, "Rating"): "3"}, expect=403)


@pytest.mark.technical("two people saving one fitting row at once add it once: the row is locked FOR UPDATE (K31)")
def test_two_saves_of_one_row_add_it_once(imported, client_for):
    from django.db import connections as conns

    from rows_to_fix import service
    from tests.rows_to_fix.conftest import editor

    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))  # no key column
    row = row_of(listing(client, table), 17)
    waiting = RowToFix.objects.get(pk=row["id"])
    waiting.current[str(column_id(table, "Rating"))] = {"typed": "3"}
    waiting.fits_now = True
    waiting.save()
    asha = editor(table)
    users = [imp.created_by, asha]
    results, barrier = [], threading.Barrier(2)

    def press_save(user):
        barrier.wait()
        try:
            results.append(service.save(waiting.pk, waiting.version, user, service.Viewer())["status"])
        except Exception as exc:  # the second sees the row already fixed
            results.append(type(exc).__name__)
        finally:
            conns.close_all()

    threads = [threading.Thread(target=press_save, args=(u,)) for u in users]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == ["Refused", "added"]
    assert records(client, table)["total"] == 40


@pytest.mark.technical("waiting link rows are checked again when the linked table gains the record they name (D14)")
def test_link_rows_are_rechecked(imported):
    parts_rows = [["Code", "Name", "Price"]] + [[f"Q-{i}", f"Part {i}", i] for i in range(1, 21)]
    parts_rows[3] = ["Q-3", "Thing", "n/a"]  # Q-3 waits
    client, _, parts = imported(parts_rows, {"key_column": 1, "columns": [{"position": 3, "type": "whole_number"}]},
                                name="parts.xlsx")
    uses_rows = [["Use", "Part"], ["U-1", "Q-3"], ["U-2", "Thing"], ["U-3", "Q-1"]]
    _, _, uses = imported(uses_rows, {"columns": [{"position": 2, "type": "link", "link_to": parts.id}]},
                          name="uses.xlsx")
    waiting = listing(client, uses)
    assert [r["reason"] for r in waiting["rows"]] == ["Part: “Q-3” matches no row in Parts",
                                                      "Part: “Thing” matches no row in Parts"]
    edit(client, row_of(listing(client, parts), 4), {column_id(parts, "Price"): "3"})  # Q-3 joins Parts
    after = listing(client, uses)["rows"]
    assert [(r["status"], r["fits_now"], r["reason"]) for r in after] == [("open", True, ""), ("open", True, "")]


@pytest.mark.technical("a conflict found after waiting for the row's lock names who saved it, never \"Someone\" (D15)")
def test_a_race_conflict_names_the_person(imported, client_for):
    from django.db import transaction

    client, imp, table = imported(suppliers({(17, "Rating"): "n/a", (17, "Since"): "next week"}))
    row = row_of(listing(client, table), 17)
    assert RowToFix.objects.get(pk=row["id"]).updated_by_id is None
    asha = editor(table)
    locked = threading.Event()

    def siraj_saves_slowly():
        with transaction.atomic():
            w = RowToFix.objects.select_for_update().get(pk=row["id"])
            w.version += 1
            w.updated_by = imp.created_by
            w.save()
            locked.set()
            time.sleep(1)
        connections.close_all()

    t = threading.Thread(target=siraj_saves_slowly)
    t.start()
    locked.wait(5)
    refused = edit(client_for(asha), row, {column_id(table, "Since"): "11/02/2021"}, expect=409)
    t.join()
    assert refused["message"] == "Siraj changed this row while you were editing it. Your change wasn't saved."


@pytest.mark.technical("an edit-only fixer's row to be added fits but isn't saved, and Save isn't offered or allowed (D21)")
def test_an_edit_only_fixer_gets_no_save(imported, client_for):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    ed = editor(table, "ed", rights=("view", "edit"))
    row = edit(client_for(ed), row_of(listing(client_for(ed), table), 17), {column_id(table, "Rating"): "3"})
    assert (row["status"], row["fits_now"], row["can_save"]) == ("open", True, False)
    r = client_for(ed).post(f"/api/rows-to-fix/{row['id']}/save", json.dumps({"version": row["version"]}),
                            content_type="application/json")
    assert r.status_code == 403
    assert r.json()["message"] == "You can't add records to this table."
    assert row_of(listing(client, table), 17)["can_save"] is True  # Siraj can


@pytest.mark.technical("the export keeps text as text (never a formula), numbers as numbers, and survives a NUL (D20)")
def test_the_export_writes_values_safely(imported):
    rows = suppliers({(17, "Notes"): "=1+2", (18, "Notes"): "@cmd", (19, "Notes"): "a\x00b",
                      (17, "Rating"): "n/a", (18, "Rating"): "n/a", (19, "Rating"): "n/a", (20, "Rating"): 3.5})
    client, imp, table = imported(rows)
    r = client.get(f"/api/tables/{table.id}/rows-to-fix/export", {"source": imp.id})
    assert r.status_code == 200, r.content
    ws = openpyxl.load_workbook(io.BytesIO(r.content)).active
    by_row = {row[0].value: row for row in ws.iter_rows(min_row=2)}
    notes, rating = 6, 4  # Row, Reason, Supplier name, Code, Rating, Since, Notes
    assert (by_row[17][notes].value, by_row[17][notes].data_type) == ("=1+2", "s")
    assert (by_row[18][notes].value, by_row[18][notes].data_type) == ("@cmd", "s")
    assert by_row[19][notes].value == "a�b"  # Excel can't hold a NUL; it shows as �
    assert (by_row[20][rating].value, by_row[20][rating].data_type) == (3.5, "n")
    assert (by_row[20][0].value, by_row[20][0].data_type) == (20, "n")
