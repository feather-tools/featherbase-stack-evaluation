"""Dates and times read from the file's own serials, through the .xlsx reader."""

import datetime as dt
import io

import pytest

from imports.spreadsheet import open_workbook
from tests import files
from tests.files import Fmt


def cells_of(rows):
    wb = open_workbook(io.BytesIO(files.xlsx({"S": rows})), "t.xlsx")
    return [r.cells[0] for r in wb.rows("S")]


@pytest.mark.technical("milliseconds in an Excel serial are kept, and float noise is rounded to the millisecond")
def test_milliseconds_from_serials():
    got = cells_of([
        ["When"],
        [Fmt(dt.datetime(2024, 6, 14, 9, 45, 7, 250_000), "dd/mm/yyyy hh:mm")],
        [Fmt(dt.datetime(2026, 3, 1, 9, 14, 59, 999_900), "dd/mm/yyyy hh:mm")],
        [Fmt(dt.datetime(2024, 6, 14, 0, 0, 0, 1_000), "dd/mm/yyyy hh:mm:ss.000")],
    ])[1:]
    assert [c.kind for c in got] == ["datetime"] * 3
    assert got[0].value == dt.datetime(2024, 6, 14, 9, 45, 7, 250_000)
    assert got[1].value == dt.datetime(2026, 3, 1, 9, 15, 0)
    assert got[2].value == dt.datetime(2024, 6, 14, 0, 0, 0, 1_000)
