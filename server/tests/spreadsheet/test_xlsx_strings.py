"""Text in .xlsx files is read exactly: OOXML's _xHHHH_ escapes decoded,
escaped underscores kept (Codex review of slice 1)."""

import io
import zipfile

import pytest

from imports.spreadsheet import open_workbook
from imports.spreadsheet._ooxml_strings import unescape
from tests import files


def _texts(data: bytes) -> list[str]:
    wb = open_workbook(io.BytesIO(data), "t.xlsx")
    return [r.cells[0].value for r in wb.rows(wb.default_sheet)]


@pytest.mark.technical("OOXML escapes: _x000D_ is a carriage return, _x005F_ escapes an underscore")
def test_unescape():
    assert unescape("line1_x000D_line2") == "line1\rline2"
    assert unescape("_x005F_x0041_") == "_x0041_"
    assert unescape("plain x005F_ suffix") == "plain x005F_ suffix"
    assert unescape("a_x0000_b") == "a\x00b"


@pytest.mark.technical("shared strings keep carriage returns, NULs and escape-like text exactly")
def test_shared_strings_read_exactly():
    rows = [["Text", "x"], ["line1\rline2", 1], ["plain x005F_ suffix", 1], ["_x0041_ literal", 1], ["a\x00b", 1]]
    assert _texts(files.xlsx({"S": rows}))[1:] == ["line1\rline2", "plain x005F_ suffix", "_x0041_ literal", "a\x00b"]


def _with_inline_string(data: bytes, raw: str) -> bytes:
    """Rewrite cell A2 of sheet 1 as an inline string holding raw XML text."""
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                text = content.decode()
                import re

                text = re.sub(r'<c r="A2"( s="\d+")? t="s"><v>\d+</v></c>',
                              f'<c r="A2" t="inlineStr"><is><t>{raw}</t></is></c>', text)
                content = text.encode()
            dst.writestr(item, content)
    return out.getvalue()


@pytest.mark.technical("inline strings and formula string results are decoded too")
def test_inline_strings_read_exactly():
    data = _with_inline_string(files.xlsx({"S": [["Text", "x"], ["placeholder", 1]]}), "a_x000D_b _x005F_x0041_")
    assert _texts(data)[1] == "a\rb _x0041_"
    # A formula's string result, as Excel saves a carriage return in it.
    formula = files.xlsx({"S": [["Text", "x"], [files.Formula('="a"&CHAR(13)&"b"', "PLACEHOLDER"), 1]]})
    src = zipfile.ZipFile(io.BytesIO(formula))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                content = content.replace(b"<v>PLACEHOLDER</v>", b"<v>a_x000D_b</v>")
            dst.writestr(item, content)
    assert _texts(out.getvalue())[1] == "a\rb"


@pytest.mark.technical("an escaped surrogate pair is one character; a lone surrogate can't be stored")
def test_surrogate_pairs():
    assert unescape("smile _xD83D__xDE00_") == "smile 😀"
    lone = unescape("bad _xD83D_ end")
    from tables.values import ColumnSpec, DoesntFit, Reading, read
    from tables.values.cells import Cell

    assert read(Cell.text(lone), ColumnSpec("text"), Reading()) == DoesntFit("has a character that can't be stored")


@pytest.mark.technical("an array formula saved without a value has no saved value; it is never read as blank")
def test_uncached_array_formula():
    import openpyxl
    from openpyxl.worksheet.formula import ArrayFormula

    from tables.values.cells import FORMULA_WITHOUT_VALUE

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Total", "A", "B"])
    ws.append([None, 1, 2])
    ws["A2"] = ArrayFormula("A2", "=SUM(B2:C2)")
    ws.append([None, None, None])
    ws["A3"] = ArrayFormula("A3", "=SUM(B3:C3)")  # a row holding only a formula
    buf = io.BytesIO()
    wb.save(buf)
    book = open_workbook(io.BytesIO(buf.getvalue()), "t.xlsx")
    rows = book.rows(book.default_sheet)
    assert [r.number for r in rows] == [1, 2, 3]
    assert rows[1].cells[0].kind == FORMULA_WITHOUT_VALUE
    assert rows[2].cells[0].kind == FORMULA_WITHOUT_VALUE


@pytest.mark.technical("escape-like text split across rich-text runs stays literal, in shared and inline strings")
def test_rich_text_runs_decode_one_by_one():
    import xlsxwriter

    buf = io.BytesIO()
    book = xlsxwriter.Workbook(buf, {"in_memory": True})
    sheet = book.add_worksheet("S")
    bold = book.add_format({"bold": True})
    sheet.write_row(0, 0, ["Text", "x"])
    sheet.write_rich_string(1, 0, "_x00", bold, "41_")
    sheet.write(1, 1, 1)
    book.close()
    data = buf.getvalue()
    assert _texts(data)[1] == "_x0041_"
    # The same runs as an inline string.
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                import re

                content = re.sub(rb'<c r="A2"( s="\d+")? t="s"><v>\d+</v></c>',
                                 b'<c r="A2" t="inlineStr"><is><r><t>_x00</t></r><r><t>41_</t></r></is></c>', content)
            dst.writestr(item, content)
    assert _texts(out.getvalue())[1] == "_x0041_"


@pytest.mark.technical("a formula's saved empty result is a blank that fits; a formula with no saved value isn't")
def test_cached_empty_formula_result():
    from tables.values.cells import FORMULA_WITHOUT_VALUE

    rows = [["Name", "Note"], ["Acme", files.Formula('=IF(1=2,"x","")', "PLACEHOLDER")],
            ["Bharat", files.Formula('=IF(1=2,"x","")', None)], [None, files.Formula('=IF(1=2,"x","")', "PLACEHOLDER")]]
    data = files.xlsx({"S": rows})
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                content = content.replace(b"<v>PLACEHOLDER</v>", b"<v></v>")
            dst.writestr(item, content)
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    rows_read = book.rows(book.default_sheet)
    assert [r.number for r in rows_read] == [1, 2, 3]  # row 4 holds nothing
    assert rows_read[1].cells[0].value == "Acme" and len(rows_read[1].cells) == 1  # the empty result is blank
    assert rows_read[2].cells[1].kind == FORMULA_WITHOUT_VALUE


@pytest.mark.technical("cells written out of column order in the sheet XML are all read")
def test_unordered_cells_are_kept():
    import re

    data = files.xlsx({"S": [["Name", "Qty"], ["Acme", 42]]})
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                # Swap A2 and B2 so B2 comes first.
                content = re.sub(rb'(<c r="A2"[^>]*>.*?</c>)(<c r="B2"[^>]*>.*?</c>)', rb"\2\1", content)
                assert content.index(b'r="B2"') < content.index(b'r="A2"')
            dst.writestr(item, content)
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    row = book.rows(book.default_sheet)[1]
    assert [(c.kind, c.value) for c in row.cells] == [("text", "Acme"), ("number", 42)]


@pytest.mark.technical("the sheet width comes from an XML parser, so single-quoted references count")
def test_single_quoted_references():
    data = files.xlsx({"S": [["Name", "Qty"], ["Acme", 42, "extra"]]})
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                content = content.replace(b'r="C2"', b"r='C2'")
                assert b"r='C2'" in content
            dst.writestr(item, content)
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    assert [c.value for c in book.rows(book.default_sheet)[1].cells] == ["Acme", 42, "extra"]


@pytest.mark.technical("cells without a reference take the next position, and count towards the width")
def test_positional_cells_are_kept():
    import re

    data = files.xlsx({"S": [["Name"], ["Acme", 42, "DO NOT LOSE"]]})
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                content = re.sub(rb'(<c) r="[BC]2"', rb"\1", content)
            dst.writestr(item, content)
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    assert [c.value for c in book.rows(book.default_sheet)[1].cells] == ["Acme", 42, "DO NOT LOSE"]


@pytest.mark.technical("a sheet with more cells than an import can hold is refused before it is read into memory")
def test_too_many_cells_is_refused():
    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    data = files.xlsx({"S": [["A", "B", "C"]] + [[1, 2, 3]] * 20})
    old = _workbook.LIMIT_CELLS
    _workbook.LIMIT_CELLS = 30
    try:
        with pytest.raises(Refused) as refused:
            open_workbook(io.BytesIO(data), "t.xlsx")
    finally:
        _workbook.LIMIT_CELLS = old
    assert refused.value.message == "The sheet S has more than 30 cells; the limit is 30 per import."


@pytest.mark.technical("in a 1904 workbook, serials below 1 with a date format are dates, not times")
def test_1904_serials_below_one():
    import datetime as dt

    import openpyxl
    from openpyxl.utils.datetime import CALENDAR_MAC_1904

    from tables.values import ColumnSpec, Fits, Reading, read

    wb = openpyxl.Workbook()
    wb.epoch = CALENDAR_MAC_1904
    ws = wb.active
    ws.append(["Day", "At"])
    ws.append([dt.datetime(1904, 1, 1), dt.datetime(1904, 1, 1, 12, 0)])
    ws["A2"].number_format = "yyyy-mm-dd"
    ws["B2"].number_format = "yyyy-mm-dd hh:mm"
    buf = io.BytesIO()
    wb.save(buf)
    book = open_workbook(io.BytesIO(buf.getvalue()), "t.xlsx")
    day, at = book.rows(book.default_sheet)[1].cells
    assert read(day, ColumnSpec("date"), Reading()) == Fits(dt.date(1904, 1, 1))
    assert read(day, ColumnSpec("text"), Reading()) == Fits("1904-01-01")
    assert read(at, ColumnSpec("text"), Reading()) == Fits("1904-01-01 12:00")


@pytest.mark.technical("Excel's 29 February 1900 (serial 60) isn't a date; serial 59 is 28 February 1900")
def test_serial_60():
    import datetime as dt

    from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read

    data = files.xlsx({"S": [["Day", "x"], [files.Fmt(59, "yyyy-mm-dd"), 1], [files.Fmt(60, "yyyy-mm-dd"), 1],
                             [files.Fmt(60.5, "yyyy-mm-dd hh:mm"), 1]]})
    book = open_workbook(io.BytesIO(data), "t.xlsx")
    cells = [r.cells[0] for r in book.rows(book.default_sheet)[1:]]
    assert read(cells[0], ColumnSpec("date"), Reading()) == Fits(dt.date(1900, 2, 28))
    for cell in cells[1:]:
        assert read(cell, ColumnSpec("date"), Reading()) == DoesntFit("isn't a date")
        assert read(cell, ColumnSpec("date_time"), Reading()) == DoesntFit("isn't a date")
        assert read(cell, ColumnSpec("text"), Reading()) == DoesntFit("isn't a date")


@pytest.mark.technical("a sparse sheet is read in time proportional to its cells, and its far cells are kept")
def test_sparse_sheets_are_cheap():
    import time

    data = files.xlsx({"S": [["Name", "x"]]})
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == "xl/worksheets/sheet1.xml":
                content = content.replace(
                    b"</sheetData>",
                    b'<row r="1000000"><c r="XFD1000000" t="inlineStr"><is><t>far</t></is></c></row></sheetData>',
                )
            dst.writestr(item, content)
    started = time.perf_counter()
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    rows = book.rows(book.default_sheet)
    assert time.perf_counter() - started < 1.0
    assert [r.number for r in rows] == [1, 1000000]
    assert rows[1].cells[16383].value == "far"


def _rewrite(data: bytes, part: str, change) -> bytes:
    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename == part:
                content = change(content)
            dst.writestr(item.filename, content)
    return out.getvalue()


@pytest.mark.technical("XML entities in a workbook are refused (the parser is defused)")
def test_xml_entities_are_refused():
    from featherbase.errors import Refused

    bomb = (b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;">]>'
            b'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>&b;</t></si></sst>')
    data = _rewrite(files.xlsx({"S": [["A", "B"], ["x", "y"]]}), "xl/sharedStrings.xml", lambda _: bomb)
    with pytest.raises(Refused):
        open_workbook(io.BytesIO(data), "t.xlsx")


@pytest.mark.technical("ISO date cells: an offset is kept, a date is a date, a time is a time")
def test_iso_date_cells():
    import datetime as dt

    from tables.values import ColumnSpec, Fits, Reading, read
    from tables.values.cells import TIME

    data = files.xlsx({"S": [["A", "B"], ["x", "y"]]})

    def iso(content):
        return content.replace(b'<c r="A2" t="s"><v>2</v></c>', b'<c r="A2" t="d"><v>2024-06-14T09:45:00Z</v></c>') \
                      .replace(b'<c r="B2" t="s"><v>3</v></c>', b'<c r="B2" t="d"><v>09:15:30</v></c>')

    book = open_workbook(io.BytesIO(_rewrite(data, "xl/worksheets/sheet1.xml", iso)), "t.xlsx")
    at, time_ = book.rows(book.default_sheet)[1].cells
    result = read(at, ColumnSpec("date_time"), Reading(time_zone="Asia/Kolkata"))
    assert result.value == dt.datetime(2024, 6, 14, 9, 45, tzinfo=dt.timezone.utc)
    assert time_.kind == TIME and time_.value == dt.time(9, 15, 30)
    assert read(time_, ColumnSpec("text"), Reading()) == Fits("09:15:30")


@pytest.mark.technical("date serials are checked against the workbook's own date system")
def test_date_serial_bounds():
    import datetime as dt

    data = files.xlsx({"S": [["A", "x"], [files.Fmt(2958465.5, "yyyy-mm-dd hh:mm"), 1]]})
    book = open_workbook(io.BytesIO(data), "t.xlsx")
    assert book.rows(book.default_sheet)[1].cells[0].value == dt.datetime(9999, 12, 31, 12, 0)
    # The same serial in a 1904 workbook is past 9999: not a date, and no crash.
    data1904 = _rewrite(data, "xl/workbook.xml", lambda c: c.replace(b"<workbookPr", b'<workbookPr date1904="1"'))
    book = open_workbook(io.BytesIO(data1904), "t.xlsx")
    assert book.rows(book.default_sheet)[1].cells[0].kind == "invalid_date"


@pytest.mark.technical("sheet targets are resolved as package paths; a missing sheet part is refused")
def test_relative_sheet_targets():
    from featherbase.errors import Refused

    data = files.xlsx({"S": [["A", "B"], ["x", "y"]]})
    rel = _rewrite(data, "xl/_rels/workbook.xml.rels",
                   lambda c: c.replace(b'Target="worksheets/sheet1.xml"', b'Target="./worksheets/../worksheets/sheet1.xml"'))
    book = open_workbook(io.BytesIO(rel), "t.xlsx")
    assert book.rows("S")[1].cells[0].value == "x"
    gone = _rewrite(data, "xl/_rels/workbook.xml.rels",
                    lambda c: c.replace(b'Target="worksheets/sheet1.xml"', b'Target="worksheets/nothing.xml"'))
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(gone), "t.xlsx")
    assert refused.value.message == ("This workbook is damaged: a sheet is missing. "
                                     "Open it in Excel, save it again, and upload that.")


@pytest.mark.technical("a workbook that is too large once uncompressed is refused before it is read")
def test_uncompressed_size_is_bounded(monkeypatch):
    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    monkeypatch.setattr(_workbook, "LIMIT_UNCOMPRESSED_BYTES", 1000)
    data = files.xlsx({"S": [["A", "B"]] + [["x" * 50, "y"]] * 50})
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This file is too large to read once it is uncompressed."


@pytest.mark.technical("a cell without a style index uses style 0; shared strings are found by their relationship")
def test_style_zero_and_relocated_shared_strings():
    import datetime as dt

    data = files.xlsx({"S": [["Name", "Day"], ["Acme", files.Fmt(45292, "yyyy-mm-dd")]]})
    # Make style 0 the date style and drop B2's s attribute.
    import re

    def sheet(content):
        return re.sub(rb'<c r="B2" s="\d+">', b'<c r="B2">', content)

    def styles(content):
        m = re.search(rb'<cellXfs count="(\d+)">(<xf [^>]*/>)(<xf [^>]*/>)', content)
        return content.replace(m.group(2) + m.group(3), m.group(3) + m.group(3), 1)

    moved = _rewrite(_rewrite(data, "xl/worksheets/sheet1.xml", sheet), "xl/styles.xml", styles)
    # Move the shared strings to xl/text/strings.xml.
    src = zipfile.ZipFile(io.BytesIO(moved))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            name = item.filename
            if name == "xl/sharedStrings.xml":
                name = "xl/text/strings.xml"
            elif name == "xl/_rels/workbook.xml.rels":
                content = content.replace(b'Target="sharedStrings.xml"', b'Target="text/strings.xml"')
            elif name == "[Content_Types].xml":
                content = content.replace(b"/xl/sharedStrings.xml", b"/xl/text/strings.xml")
            dst.writestr(name, content)
    book = open_workbook(io.BytesIO(out.getvalue()), "t.xlsx")
    row = book.rows(book.default_sheet)[1]
    assert row.cells[0].value == "Acme"
    assert row.cells[1].kind == "datetime" and row.cells[1].value == dt.datetime(2024, 1, 1)


@pytest.mark.technical("a shared-string reference out of range is an error, never another string")
def test_bad_shared_string_references():
    data = files.xlsx({"S": [["Name", "x"], ["Acme", 1], ["Unrelated", 1]]})
    bad = _rewrite(data, "xl/worksheets/sheet1.xml",
                   lambda c: __import__("re").sub(rb'(<c r="A2"[^>]*><v>)\d+(</v>)', rb"\g<1>-1\2", c))
    book = open_workbook(io.BytesIO(bad), "t.xlsx")
    assert book.rows(book.default_sheet)[1].cells[0].kind == "error"


@pytest.mark.technical("two sheets pointing at one worksheet part are refused; cells are budgeted across the workbook")
def test_repeated_sheet_targets_and_workbook_budget(monkeypatch):
    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    data = files.xlsx({"A": [["x", "y"], [1, 2]], "B": [["x", "y"], [1, 2]]})
    same = _rewrite(data, "xl/_rels/workbook.xml.rels",
                    lambda c: c.replace(b'Target="worksheets/sheet2.xml"', b'Target="worksheets/sheet1.xml"'))
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(same), "t.xlsx")
    assert refused.value.message.startswith("This workbook is damaged")
    monkeypatch.setattr(_workbook, "LIMIT_WORKBOOK_CELLS", 6)
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This workbook has more than 6 cells; the limit is 6 per file."


@pytest.mark.technical("text is budgeted per cell across the workbook, and the parsed cache stores each string once")
def test_text_budget_and_deduplicated_cache(monkeypatch):
    import json

    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    long = "x" * 1000
    data = files.xlsx({"S": [["A", "B"]] + [[long, "y"]] * 50})
    book = open_workbook(io.BytesIO(data), "t.xlsx")
    encoded = json.dumps(_workbook.to_json(book))
    assert encoded.count(long) == 1
    again = _workbook.from_json(json.loads(encoded))
    assert [c.value for c in again.rows("S")[5].cells] == [long, "y"]
    monkeypatch.setattr(_workbook, "LIMIT_TEXT_CHARACTERS", 10_000)
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This workbook holds more than 10,000 characters of text; the limit is 10,000 per file."


@pytest.mark.technical("the column memo's weight stays right when two requests read the same column at once")
def test_memo_is_thread_safe():
    import threading
    import time

    from imports.pipeline import _columns

    memo = _columns._Memo(budget=1000)

    def slow():
        time.sleep(0.05)
        return "x"

    threads = [threading.Thread(target=lambda: memo.get("k", slow, weight=30)) for _ in range(4)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert memo.weight == 30


@pytest.mark.technical("the column memo is bounded by the bytes it keeps and by entries; empty columns still count")
def test_memo_bounded_by_bytes_and_entries():
    from imports.pipeline import _columns
    from tables.values.cells import Cell

    assert _columns.weight_of([(1, Cell.text("x" * 10_000))]) > _columns.weight_of([(1, Cell.text("x"))])
    assert _columns.weight_of([]) >= 1
    memo = _columns._Memo(budget=10**9, max_entries=3)
    for i in range(5):
        memo.get(i, lambda: "v", weight=1)
    assert len(memo.items) == 3
    big = _columns._Memo(budget=100)
    big.get("huge", lambda: "v", weight=1000)
    assert "huge" not in big.items  # larger than the whole budget: not kept


@pytest.mark.technical("the shared-string table is budgeted while it is read, used or not")
def test_shared_strings_budget(monkeypatch):
    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    unused = b"".join(b"<si><t>abc</t></si>" for _ in range(100))
    data = _rewrite(files.xlsx({"S": [["A", "B"], ["x", "y"]]}), "xl/sharedStrings.xml",
                    lambda c: c.replace(b"</sst>", unused + b"</sst>"))
    monkeypatch.setattr(_workbook, "LIMIT_TEXT_CHARACTERS", 50)
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This workbook holds more than 50 characters of text; the limit is 50 per file."
    monkeypatch.setattr(_workbook, "LIMIT_TEXT_CHARACTERS", 10**9)
    monkeypatch.setattr(_workbook, "LIMIT_WORKBOOK_CELLS", 50)
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This workbook has more than 50 cells; the limit is 50 per file."


@pytest.mark.technical("rows past the kept limit are budgeted by their real cells and never expanded")
def test_discarded_rows_are_budgeted(monkeypatch):
    from featherbase.errors import Refused
    from imports.spreadsheet import _workbook

    monkeypatch.setattr(_workbook, "KEEP_ROWS", 3)
    monkeypatch.setattr(_workbook, "LIMIT_WORKBOOK_CELLS", 20)
    far = b"".join(f'<row r="{n}"><c r="XFD{n}"><v>1</v></c></row>'.encode() for n in range(10, 40))
    data = _rewrite(files.xlsx({"S": [["A", "B"], [1, 2], [3, 4]]}), "xl/worksheets/sheet1.xml",
                    lambda c: c.replace(b"</sheetData>", far + b"</sheetData>"))
    with pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == "This workbook has more than 20 cells; the limit is 20 per file."


@pytest.mark.technical("a damaged workbook is refused and the cause is logged; a program error is never turned into that refusal")
def test_damaged_workbooks_log_and_program_errors_surface(monkeypatch, caplog):
    import logging

    from featherbase.errors import Refused
    from imports.spreadsheet import _xlsx

    data = _rewrite(files.xlsx({"S": [["A", "B"], [1, 2]]}), "xl/worksheets/sheet1.xml", lambda c: c[:-40])
    with caplog.at_level(logging.WARNING, logger="featherbase.imports"), pytest.raises(Refused) as refused:
        open_workbook(io.BytesIO(data), "t.xlsx")
    assert refused.value.message == _xlsx.DAMAGED
    assert any("damaged" in r.getMessage() and r.exc_info for r in caplog.records)

    def bug(*args, **kwargs):
        raise TypeError("a bug in the reader")

    monkeypatch.setattr(_xlsx, "_cell_formats", bug)
    with pytest.raises(TypeError):
        open_workbook(io.BytesIO(files.xlsx({"S": [["A", "B"], [1, 2]]})), "t.xlsx")
