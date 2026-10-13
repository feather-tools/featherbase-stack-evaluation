import pytest

from tests import files


def _sheet(filled: int, empty_after: int = 0):
    rows = [["Name", "Code"]] + [[f"S{i}", i] for i in range(filled)]
    # Empty rows that are formatted, as Excel leaves them after deleting values.
    return rows + [[files.Fmt("", "0.00"), files.Fmt("", "0.00")]] * empty_after


@pytest.mark.scenario("A sheet over the limit")
def test_a_sheet_over_the_limit(upload):
    r = upload("big.xlsx", files.xlsx({"S": _sheet(50_001)}))
    assert r["blocked"] == "This sheet has 50,001 rows; the limit is 50,000 per import."


@pytest.mark.technical("start refuses a sheet over the limit")
def test_start_refuses_a_sheet_over_the_limit(upload, client_for, siraj):
    import json

    r = upload("big.xlsx", files.xlsx({"S": _sheet(50_001)}))
    c = client_for(siraj)
    res = c.post(f"/api/uploads/{r['upload_id']}/import",
                 json.dumps({"choices": {}, "snapshot": r["preview"]["snapshot"]}), content_type="application/json")
    assert res.status_code == 409
    assert res.json() == {"message": "This sheet has 50,001 rows; the limit is 50,000 per import."}


@pytest.mark.scenario("Empty rows don't count towards the limit")
def test_empty_rows_dont_count_towards_the_limit(upload):
    data = files.xlsx({"S": _sheet(50_000, empty_after=200)})
    r = upload("big.xlsx", data)
    assert r["blocked"] is None
    assert r["data_rows"] == 50_000


@pytest.mark.technical("a table name over 100 characters is refused, and a long file name gives a shorter one")
def test_table_name_length(upload, review):
    r = upload(("x" * 120) + ".xlsx", files.xlsx({"S": _sheet(3)}))
    assert len(r["destination"]["name"]) == 100
    assert r["blocked"] is None
    long = "y" * 101
    r2 = review(r["upload_id"], {"new_table_name": long})
    assert r2["blocked"] == f"The table name “{long}” is longer than 100 characters. Rename it."


@pytest.mark.technical("a header so far down that its data wasn't all kept is refused, never cut short")
def test_a_late_header_is_refused_not_cut(upload, monkeypatch):
    from imports.spreadsheet import _workbook

    monkeypatch.setattr(_workbook, "KEEP_ROWS", 30)
    rows = [[f"note {i}"] for i in range(10)] + [["Name", "Code"]] + [[f"S{i}", i] for i in range(25)]
    r = upload("late.xlsx", files.xlsx({"S": rows}))
    assert r["header_row"] == 11
    assert r["blocked"] == ("This sheet has 10 rows above its header; with them, it is too long to import. "
                           "Delete the rows above the header in Excel and upload it again.")


@pytest.mark.technical("more columns than a table can hold blocks Import until some are skipped")
def test_too_many_columns(upload, review, monkeypatch):
    from imports.pipeline import _plan

    monkeypatch.setattr(_plan, "COLUMN_LIMIT", 3)
    r = upload("wide.xlsx", files.xlsx({"S": [["A", "B", "C", "D"], [1, 2, 3, 4]]}))
    assert r["blocked"] == "This sheet has 4 columns to import; the limit is 3. Skip the columns you don't need."
    r = review(r["upload_id"], {"columns": [{"position": 4, "skip": True}]})
    assert r["blocked"] is None


@pytest.mark.technical("a table name holding a character that can't be stored is refused (422)")
def test_unstorable_table_name(upload, review):
    r = upload("s.xlsx", files.xlsx({"S": _sheet(2)}))
    review(r["upload_id"], {"new_table_name": "a\x00b"}, expect=422)


@pytest.mark.technical("a sheet too wide to plan is refused before any cell is read into columns")
def test_too_wide_to_plan(upload, monkeypatch):
    from imports.pipeline import _columns, _plan

    monkeypatch.setattr(_plan, "PLAN_CELL_LIMIT", 50)
    calls = []
    monkeypatch.setattr(_columns, "read_column", lambda *a, **k: calls.append(1))
    rows = [["A", "B", "C"]] + [[1, 2, 3]] * 20
    r = upload("wide.xlsx", files.xlsx({"S": rows}))
    assert r["blocked"] == ("This sheet has 20 rows of 3 columns, more than 50 cells; the limit is 50 per import. "
                           "Delete the rows or columns you don't need in Excel and upload it again.")
    assert calls == []
