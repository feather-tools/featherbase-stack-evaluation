"""Regression tests for the Codex review of slice 1."""

import datetime as dt
import json
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from accounts.viewer import Viewer
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read, show_value
from tables.values.cells import DATETIME, NUMBER, Cell
from tables.values.excel_format import ExcelFormat
from tests import files
from tests.files import Fmt

NEW_YORK = Reading(time_zone="America/New_York")


@pytest.mark.technical("a local time that doesn't exist (inside a DST gap) doesn't fit; it is never shifted")
def test_a_time_in_a_dst_gap_doesnt_fit():
    cell = Cell(DATETIME, dt.datetime(2026, 3, 8, 2, 30), "dd/mm/yyyy hh:mm")
    assert read(cell, ColumnSpec("date_time"), NEW_YORK) == DoesntFit("isn't a date")


@pytest.mark.technical("an ambiguous local time (DST ends) is read as its first occurrence")
def test_an_ambiguous_time_is_its_first_occurrence():
    cell = Cell(DATETIME, dt.datetime(2026, 11, 1, 1, 30), "dd/mm/yyyy hh:mm")
    result = read(cell, ColumnSpec("date_time"), NEW_YORK)
    assert isinstance(result, Fits)
    assert result.value.astimezone(ZoneInfo("UTC")) == dt.datetime(2026, 11, 1, 5, 30, tzinfo=ZoneInfo("UTC"))


@pytest.mark.technical("very large numbers render in fixed formats instead of failing")
def test_large_numbers_render():
    assert ExcelFormat.of("0.00").render(1e30) == "1000000000000000000000000000000.00"
    spec = ColumnSpec("number", decimal_places=2)
    assert show_value(Decimal("1E30"), spec, Viewer()) == "1,000,000,000,000,000,000,000,000,000,000.00"


@pytest.mark.technical("a Currency column in General format shows General, with its symbol")
def test_currency_in_general_format():
    spec = ColumnSpec("currency", currency="₹", decimal_places=None)
    assert show_value(Decimal("12.345"), spec, Viewer()) == "₹12.345"
    assert read(Cell(NUMBER, 12.345, "General"), spec, Reading()) == Fits(Decimal("12.345"))


@pytest.mark.technical("an unknown time zone is refused as a bad request, not a server error")
def test_an_unknown_time_zone_is_refused(upload, review):
    r = upload("t.xlsx", files.xlsx({"S": [["At", "x"], [Fmt(dt.datetime(2026, 1, 1, 9), "dd/mm/yyyy hh:mm"), 1]]}))
    bad = review(r["upload_id"], {"columns": [{"position": 1, "type": "date_time", "time_zone": "not-a-zone"}]},
                 expect=422)
    assert "time_zone" in bad["message"]


@pytest.mark.technical("each trailing comma in a format scales by another thousand")
def test_scaling_commas():
    assert ExcelFormat.of("0,,").render(1234567) == "1"
    assert ExcelFormat.of("#,##0,").render(1234567) == "1,235"
    assert ExcelFormat.of('0.0,,"M"').render(1234567) == "1.2M"


@pytest.mark.technical("a very large number reads into a Currency column without a server error")
def test_large_currency_values_read():
    spec = ColumnSpec("currency", currency="₹", decimal_places=2)
    result = read(Cell(NUMBER, 1e26, "General"), spec, Reading())
    assert isinstance(result, Fits)
    assert result.value == Decimal("1E26") and result.value.as_tuple().exponent == -2


@pytest.mark.technical("quoted and escaped words in a date format stay literal in the column's pattern")
def test_date_pattern_keeps_literals():
    fmt = ExcelFormat.of('d "de" mmmm "de" yyyy')
    spec = ColumnSpec("date", date_pattern=fmt.date_pattern)
    assert show_value(dt.date(2024, 6, 14), spec, Viewer()) == "14 de June de 2024"
    fmt2 = ExcelFormat.of(r"d\d mmm yyyy")
    assert show_value(dt.date(2024, 6, 14), ColumnSpec("date", date_pattern=fmt2.date_pattern), Viewer()) == "14d Jun 2024"


@pytest.mark.technical("a fraction format, which isn't supported, shows as General instead of bogus text")
def test_fraction_formats_fall_back_to_general():
    assert ExcelFormat.of("# ?/?").render(1.5) == "1.5"
    assert read(Cell(NUMBER, 1.5, "# ?/?"), ColumnSpec("text"), Reading()) == Fits("1.5")


@pytest.mark.technical("a sign before a currency symbol is read: -₹1,200.00, as show_value writes it")
def test_signed_currency_text():
    spec = ColumnSpec("currency", currency="₹", decimal_places=2)
    assert read(Cell.text("-₹1,200.00"), spec, Reading()) == Fits(Decimal("-1200.00"))
    assert read(Cell.text("- Rs 5"), spec, Reading()) == Fits(Decimal("-5.00"))
    assert show_value(Decimal("-1200"), spec, Viewer()) == "-₹1,200.00"


@pytest.mark.technical("a conditional format, which isn't supported, shows as General")
def test_conditional_formats_fall_back_to_general():
    assert ExcelFormat.of("[>=100]0.0;0.00").render(12.345) == "12.345"
    assert ExcelFormat.of("[>=100]0.0;0.00").render(-12.345) == "-12.345"


@pytest.mark.technical("elapsed durations render in the units their format asks for")
def test_elapsed_durations():
    from tables.values.excel_format import render_duration

    assert render_duration("[m]:ss", dt.timedelta(minutes=90, seconds=5)) == "90:05"
    assert render_duration("[s]", dt.timedelta(seconds=95)) == "95"
    assert render_duration("[h]:mm", dt.timedelta(hours=26, minutes=3)) == "26:03"
    assert render_duration("[h]:mm:ss", dt.timedelta(hours=1, minutes=2, seconds=3)) == "1:02:03"
    assert render_duration("[hh]:mm", dt.timedelta(hours=3, minutes=7)) == "03:07"


@pytest.mark.technical("decimal places outside 0–15 are refused as a bad request")
def test_decimal_places_are_bounded(upload, review):
    r = upload("n.xlsx", files.xlsx({"S": [["Weight", "x"], [12.345, 1]]}))
    for bad in (-1, 16, 400):
        review(r["upload_id"], {"columns": [{"position": 1, "type": "number", "decimal_places": bad}]}, expect=422)
    ok = review(r["upload_id"], {"columns": [{"position": 1, "type": "number", "decimal_places": 15}]})
    assert ok["columns"][0]["decimal_places"] == 15


@pytest.mark.technical("whitespace in a Currency column is blank, and absurd exponents aren't numbers")
def test_currency_whitespace_and_huge_exponents():
    spec = ColumnSpec("currency", currency="₹", decimal_places=2)
    assert read(Cell.text("   "), spec, Reading()) == Fits(None)
    assert read(Cell("text", "   "), spec, Reading()) == Fits(None)
    assert read(Cell.text("1e100000000"), ColumnSpec("whole_number"), Reading()) == DoesntFit("isn't a whole number")
    assert read(Cell.text("1e100000000"), ColumnSpec("number"), Reading()) == DoesntFit("isn't a number")
    assert read(Cell.text("1e300"), ColumnSpec("number"), Reading()) == Fits(Decimal("1E300"))


@pytest.mark.technical("Keep spaces keeps a value of only spaces in a Text column")
def test_keep_spaces_keeps_only_spaces():
    assert read(Cell.text("   "), ColumnSpec("text"), Reading(keep_spaces=True)) == Fits("   ")
    assert read(Cell.text("   "), ColumnSpec("text"), Reading()) == Fits(None)


@pytest.mark.technical("General inside a format's sections shows as General")
def test_general_in_sections():
    fmt = ExcelFormat.of("General;[Red]General")
    assert fmt.render(12.345) == "12.345"
    assert fmt.decimals is None
    assert read(Cell(NUMBER, 12.345, "General;[Red]General"), ColumnSpec("text"), Reading()) == Fits("12.345")


@pytest.mark.technical("the column memo keeps a bounded number of read cells")
def test_the_column_memo_is_bounded():
    from imports.pipeline import _columns

    memo = _columns._Memo(budget=100)
    for i in range(10):
        memo.get(("k", i), lambda: "x", weight=30)
    assert memo.weight <= 100
    assert ("k", 9) in memo.items and ("k", 0) not in memo.items


@pytest.mark.technical("literals inside a number mask place the digits as Excel does")
def test_number_masks_with_literals():
    assert ExcelFormat.of("000-000").render(123456) == "123-456"
    assert ExcelFormat.of("000-000").render(42) == "000-042"
    assert ExcelFormat.of('00" "00').render(1234) == "12 34"
    assert read(Cell(NUMBER, 123456, "000-000"), ColumnSpec("text"), Reading()) == Fits("123-456")


@pytest.mark.technical("engineering notation isn't supported: it shows as General; a leading point is a decimal point")
def test_engineering_and_leading_point():
    assert ExcelFormat.of("##0.0E+0").render(123456) == "123456"
    assert ExcelFormat.of(".00").render(0.125) == ".13"
    assert ExcelFormat.of(".00").decimals == 2


@pytest.mark.technical("a quoted semicolon in a date format is text, not a section break")
def test_quoted_semicolons_in_dates():
    from tables.values.excel_format import render_date

    assert render_date('yyyy";"mm";"dd', dt.datetime(2024, 6, 14)) == "2024;06;14"
    assert ExcelFormat.of('yyyy";"mm";"dd').render(dt.datetime(2024, 6, 14)) == "2024;06;14"


@pytest.mark.technical("a section with no digit placeholders shows only its text; quoted digits in a mask are text")
def test_literal_sections_and_quoted_mask_digits():
    assert ExcelFormat.of('0;"-";0').render(-12) == "-"
    assert ExcelFormat.of("0;;0").render(-12) == ""
    assert ExcelFormat.of('00"0"00').render(1234) == "12034"
    assert ExcelFormat.of(r"00\000").render(1234) == "12034"


@pytest.mark.technical("a scientific format keeps its exponent width; 9999-12-31 late in a western zone doesn't crash")
def test_exponent_width_and_year_10000():
    assert ExcelFormat.of("0.00E+000").render(12345) == "1.23E+004"
    assert ExcelFormat.of("0.00E+00").render(12345) == "1.23E+04"
    late = Cell(DATETIME, dt.datetime(9999, 12, 31, 23, 0), "yyyy-mm-dd hh:mm")
    assert read(late, ColumnSpec("date_time"), NEW_YORK) == DoesntFit("isn't a date")


@pytest.mark.technical("an unsupported format shows as General quietly; a bug in parsing one shows as General and is logged as an error")
def test_format_fallbacks_are_logged(monkeypatch, caplog):
    import logging

    from tables.values import excel_format

    assert ExcelFormat.of("# ?/?").kind == "general"  # unsupported: General, no error
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]

    def bug(code):
        raise IndexError("a bug in the parser")

    monkeypatch.setattr(excel_format, "_parse", bug)
    ExcelFormat.of.cache_clear()
    with caplog.at_level(logging.ERROR, logger="featherbase.values"):
        assert ExcelFormat.of("0.00").kind == "general"
    assert any("0.00" in r.getMessage() and r.exc_info for r in caplog.records)
    ExcelFormat.of.cache_clear()


@pytest.mark.technical("Text holds 255 characters exactly; 256 don't fit")
def test_the_text_limit_boundary():
    from tables.values import Fits

    spec = ColumnSpec("text")
    assert read(Cell("text", "x" * 255), spec, NEW_YORK) == Fits("x" * 255)
    assert read(Cell("text", "x" * 256), spec, NEW_YORK) == DoesntFit("is longer than 255 characters")


@pytest.mark.technical("General: plain up to 15 significant digits below 1E15 and from 1E-9; scientific beyond (V19, Q12)")
def test_general_thresholds():
    from decimal import Decimal

    from tables.values.excel_format import general

    assert general(Decimal("999999999999999")) == "999999999999999"
    assert general(Decimal("1E15")) == "1E+15"
    assert general(Decimal("1.5E20")) == "1.5E+20"
    assert general(Decimal("0.000000001")) == "0.000000001"
    assert general(Decimal("0.00000000099")) == "9.9E-10"
    assert general(Decimal("1.23E-16")) == "1.23E-16"
    assert general(Decimal("-123456.789")) == "-123456.789"
    assert general(Decimal("123456.789"), thousands=True) == "123,456.789"
    assert general(0.1 + 0.2) == "0.3"


@pytest.mark.technical("time formats: milliseconds, and mm as minutes beside hours or seconds, months elsewhere")
def test_time_formats():
    import datetime as dt

    t = dt.datetime(2024, 6, 14, 9, 5, 7, 250_000)
    assert ExcelFormat.of("hh:mm:ss.000").render(t) == "09:05:07.250"
    assert ExcelFormat.of("hh:mm:ss.0").render(t) == "09:05:07.2"
    assert ExcelFormat.of("hh:mm:ss.000").time_shown_to == "millisecond"
    assert ExcelFormat.of("hh:mm:ss").time_shown_to == "second"
    assert ExcelFormat.of("dd/mm/yyyy hh:mm").time_shown_to == "minute"
    assert ExcelFormat.of("mm:ss").render(t) == "05:07"  # mm before ss: minutes
    assert ExcelFormat.of("h:mm").render(t) == "9:05"  # mm after h: minutes
    assert ExcelFormat.of("dd/mm/yyyy").render(t) == "14/06/2024"  # mm between days and years: the month
    assert ExcelFormat.of("mmm yyyy").render(t) == "Jun 2024"


@pytest.mark.technical("Rs and INR in a format code are the rupee; $, €, £ and ¥ are themselves")
def test_currency_words_in_format_codes():
    assert ExcelFormat.of('"Rs" #,##0.00').currency == "₹"
    assert ExcelFormat.of('"INR" #,##0.00').currency == "₹"
    assert ExcelFormat.of("[$₹-4009]#,##0.00").currency == "₹"
    assert ExcelFormat.of("[$$-409]#,##0.00").currency == "$"
    assert ExcelFormat.of("[$€-1]#,##0.00").currency == "€"
    assert ExcelFormat.of('"£"#,##0').currency == "£"
    assert ExcelFormat.of("¥#,##0").currency == "¥"
    assert ExcelFormat.of("#,##0.00").currency == ""


@pytest.mark.technical("commas: between digits they group thousands; before the point or at the end they scale")
def test_commas_group_or_scale():
    assert ExcelFormat.of("#,##0").render(1234567) == "1,234,567"
    assert ExcelFormat.of("#,##0.00").render(1234.5) == "1,234.50"
    assert ExcelFormat.of("0,").render(1234567) == "1235"  # thousands
    assert ExcelFormat.of("0.0,,").render(1234567) == "1.2"  # millions
    assert ExcelFormat.of("#,##0,").render(1234567) == "1,235"
    assert ExcelFormat.of("0,.00").render(1234567) == "1234.57"  # a comma before the point scales
