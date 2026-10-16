"""The per-type tables of tables/reading-cell-values, one test per table,
read through the one interface: values.read(cell, column, reading)."""

import datetime as dt
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from accounts.viewer import Viewer
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read, show_value
from tables.values.cells import BOOLEAN, DATETIME, NUMBER, Cell

IST = ZoneInfo("Asia/Kolkata")
INDIA = Viewer(time_zone="Asia/Kolkata", date_order="day/month", country="IN")
READ_IN_INDIA = Reading(time_zone="Asia/Kolkata", date_order="day/month", phone_country="IN")


def t(value):
    return Cell.text(value)


def n(value, fmt="General"):
    return Cell(NUMBER, value, fmt)


def d(value, fmt):
    return Cell(DATETIME, value, fmt)


def check(cell, column, expected, shown=None, reading=READ_IN_INDIA):
    result = read(cell, column, reading)
    if expected == "doesn't fit":
        assert isinstance(result, DoesntFit), result
    else:
        assert isinstance(result, Fits), result
        assert result.value == expected and type(result.value) is type(expected)
        if shown is not None:
            assert show_value(result.value, column, INDIA) == shown


TEXT, LONG = ColumnSpec("text"), ColumnSpec("long_text")


@pytest.mark.scenario("Each Text case")
@pytest.mark.parametrize(
    "column, cell, expected",
    [
        (TEXT, t("00042"), "00042"),
        (TEXT, t("  Acme Traders "), "Acme Traders"),
        (TEXT, n(42, "00000"), "00042"),
        (TEXT, t("x" * 300), "doesn't fit"),
        (TEXT, t("Acme\x00Traders"), "doesn't fit"),
        (LONG, t("  Main road "), "  Main road "),
        (LONG, t("Main road\nChennai"), "Main road\nChennai"),
    ],
)
def test_each_text_case(column, cell, expected):
    check(cell, column, expected)


WHOLE, NUM = ColumnSpec("whole_number"), ColumnSpec("number", decimal_places=2)
RUPEES = ColumnSpec("currency", currency="₹", decimal_places=2)


@pytest.mark.scenario("Each number and currency case")
@pytest.mark.parametrize(
    "column, cell, stored, shown",
    [
        (WHOLE, n(4, "0"), Decimal(4), "4"),
        (WHOLE, n(3.5, "0"), "doesn't fit", None),
        (WHOLE, t("42"), Decimal(42), "42"),
        (ColumnSpec("number"), t("twelve"), "doesn't fit", None),
        (NUM, n(12.345, "0.00"), Decimal("12.345"), "12.35"),
        (ColumnSpec("number"), n(0.30000000000000004), Decimal("0.3"), "0.3"),
        (ColumnSpec("number"), n(1.23e-16), Decimal("1.23E-16"), "1.23E-16"),
        (RUPEES, n(1234.5, '"₹"#,##0.00'), Decimal("1234.50"), "₹1,234.50"),
        (RUPEES, n(12.345, '"₹"#,##0.00'), "doesn't fit", None),
        (RUPEES, n(50, "[$$-409]#,##0.00"), "doesn't fit", None),
    ],
)
def test_each_number_and_currency_case(column, cell, stored, shown):
    check(cell, column, stored, shown)


@pytest.mark.scenario("Each number and currency case")
def test_reasons_of_the_number_cases():
    # The wording is pinned by "Each reason" in slice 2; these show the cases differ.
    assert read(n(3.5, "0"), WHOLE, READ_IN_INDIA).reason == "has decimals"
    assert read(t("twelve"), ColumnSpec("number"), READ_IN_INDIA).reason == "isn't a number"
    assert read(n(12.345, '"₹"#,##0.00'), RUPEES, READ_IN_INDIA).reason == "has more decimals than ₹ allows"
    assert read(n(50, "[$$-409]#,##0.00"), RUPEES, READ_IN_INDIA).reason == "is in $, not ₹"


@pytest.mark.scenario("Rs means rupees")
def test_rs_means_rupees():
    check(t("Rs 1,200"), RUPEES, Decimal("1200.00"), "₹1,200.00")


DATE = ColumnSpec("date", date_pattern="dd/mm/yyyy")
DATE_TIME = ColumnSpec("date_time", date_pattern="dd/mm/yyyy", time_shown_to="minute")


@pytest.mark.scenario("Each date and time case")
@pytest.mark.parametrize(
    "column, cell, stored, shown",
    [
        (DATE, d(dt.datetime(2024, 6, 14), "dd/mm/yyyy"), dt.date(2024, 6, 14), "14/06/2024"),
        (DATE_TIME, d(dt.datetime(2024, 6, 14, 9, 45, 7, 250000), "dd/mm/yyyy hh:mm"),
         dt.datetime(2024, 6, 14, 9, 45, 7, 250000, tzinfo=IST), "14/06/2024 09:45"),
        (DATE_TIME, d(dt.datetime(2026, 3, 1, 9, 14, 59, 999900), "dd/mm/yyyy hh:mm"),
         dt.datetime(2026, 3, 1, 9, 15, 0, 0, tzinfo=IST), "01/03/2026 09:15"),
        (DATE, d(dt.datetime(2024, 6, 14, 9, 45), "dd/mm/yyyy hh:mm"), "doesn't fit", None),
        (DATE, d(dt.datetime(2024, 6, 14, 0, 0), "dd/mm/yyyy hh:mm"), dt.date(2024, 6, 14), "14/06/2024"),
    ],
)
def test_each_date_and_time_case(column, cell, stored, shown):
    result = read(cell, column, READ_IN_INDIA)
    if stored == "doesn't fit":
        assert isinstance(result, DoesntFit) and result.reason == "isn't a date"
        return
    assert isinstance(result, Fits)
    assert result.value == stored
    if isinstance(stored, dt.datetime):
        assert result.value.microsecond % 1000 == 0  # kept to the millisecond
    assert show_value(result.value, column, INDIA) == shown


YES_NO = ColumnSpec("yes_no")


@pytest.mark.scenario("Each Yes/No case")
@pytest.mark.parametrize(
    "cell, stored",
    [
        (Cell(BOOLEAN, True), True), (t("Yes"), True), (t("y"), True), (n(1), True), (t("TRUE"), True),
        (Cell(BOOLEAN, False), False), (t("No"), False), (t("N"), False), (n(0), False), (t("false"), False),
        (t("maybe"), "doesn't fit"),
    ],
)
def test_each_yes_no_case(cell, stored):
    check(cell, YES_NO, stored)
    if stored == "doesn't fit":
        assert read(cell, YES_NO, READ_IN_INDIA).reason == "isn't yes or no"
