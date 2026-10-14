"""The per-type tables of tables/reading-cell-values for Percent, dates
written as text, choices, email, URL and phone (task 2.1), read through the
one interface: values.read(cell, column, reading)."""

import datetime as dt
from decimal import Decimal

import pytest

from accounts.viewer import Viewer
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read, show_value
from tables.values.cells import NUMBER, Cell

INDIA = Viewer(time_zone="Asia/Kolkata", date_order="day/month", country="IN")
READ_IN_INDIA = Reading(time_zone="Asia/Kolkata", date_order="day/month", phone_country="IN")


def t(value):
    return Cell.text(value)


def n(value, fmt="General"):
    return Cell(NUMBER, value, fmt)


def fits(cell, column, reading=READ_IN_INDIA):
    result = read(cell, column, reading)
    assert isinstance(result, Fits), result
    return result.value


def doesnt_fit(cell, column, reading=READ_IN_INDIA):
    result = read(cell, column, reading)
    assert isinstance(result, DoesntFit), result
    return result.reason


@pytest.mark.scenario("Each Percent case")
@pytest.mark.parametrize(
    "cell, places, stored, shown",
    [
        (n(0.125, "0.0%"), 1, Decimal("12.5"), "12.5%"),
        (n(0.125, "0.00%"), 2, Decimal("12.5"), "12.50%"),
        (n(0.125, "0%"), 0, Decimal("12.5"), "13%"),
        (n(12.5), None, Decimal("12.5"), "12.5%"),
        (t("12.5%"), None, Decimal("12.5"), "12.5%"),
        (t("n/a"), None, "doesn't fit", None),
    ],
)
def test_each_percent_case(cell, places, stored, shown):
    column = ColumnSpec("percent", decimal_places=places)
    if stored == "doesn't fit":
        assert doesnt_fit(cell, column) == "isn't a percentage"
        return
    value = fits(cell, column)
    assert value == stored and isinstance(value, Decimal)
    assert show_value(value, column, INDIA) == shown


@pytest.mark.scenario("I read them as fractions")
def test_i_read_them_as_fractions():
    column = ColumnSpec("percent", decimal_places=None)
    fractions = Reading(percent_reading="fractions")
    value = fits(n(0.125), column, fractions)
    assert value == Decimal("12.5")
    assert show_value(value, column, INDIA) == "12.5%"
    assert fits(t("0.125"), column, fractions) == Decimal("12.5")
    assert fits(n(0.125, "0.0%"), column, fractions) == Decimal("12.5")  # a percent cell is a percent cell
    assert fits(t("12.5%"), column, fractions) == Decimal("12.5")


DATE = ColumnSpec("date", date_pattern="dd/mm/yyyy")


@pytest.mark.technical("a date written as text is read in the column's order only; the other order doesn't fit")
def test_text_dates_in_one_order():
    day_month, month_day = Reading(date_order="day/month"), Reading(date_order="month/day")
    assert fits(t("11/02/2021"), DATE, day_month) == dt.date(2021, 2, 11)
    assert fits(t("11/02/2021"), DATE, month_day) == dt.date(2021, 11, 2)
    assert doesnt_fit(t("12/25/2020"), DATE, day_month) == "isn't a date in day/month order"
    assert doesnt_fit(t("25/12/2020"), DATE, month_day) == "isn't a date in month/day order"
    assert doesnt_fit(t("31/02/2021"), DATE, day_month) == "isn't a date"
    assert doesnt_fit(t("next week"), DATE, day_month) == "isn't a date"
    assert fits(t("2021-02-11"), DATE, month_day) == dt.date(2021, 2, 11)  # ISO has one reading
    assert fits(t("11-02-2021"), DATE, day_month) == dt.date(2021, 2, 11)
    assert fits(t("11.02.2021"), DATE, day_month) == dt.date(2021, 2, 11)
    assert fits(t("14 June 2024"), DATE, month_day) == dt.date(2024, 6, 14)
    assert fits(t("14 Jun 2024"), DATE, day_month) == dt.date(2024, 6, 14)


@pytest.mark.technical("a date and time written as text is read in the column's order and my time zone")
def test_text_date_times():
    from zoneinfo import ZoneInfo

    column = ColumnSpec("date_time", date_pattern="dd/mm/yyyy", time_shown_to="minute")
    value = fits(t("01/03/2026 09:15"), column)
    assert value == dt.datetime(2026, 3, 1, 9, 15, tzinfo=ZoneInfo("Asia/Kolkata"))
    assert fits(t("01/03/2026 09:15:07.250"), column).microsecond == 250_000
    assert doesnt_fit(t("01/03/2026 09:15"), DATE) == "isn't a date"  # a time that isn't midnight
    assert fits(t("01/03/2026 00:00"), DATE) == dt.date(2026, 3, 1)


CITY = ColumnSpec("single_choice", options=("Chennai", "Mumbai"))
COLOURS = ColumnSpec("multiple_choice", options=("Red", "Blue", "Green"))


@pytest.mark.scenario("Each choice case")
@pytest.mark.parametrize(
    "column, cell, stored",
    [
        (CITY, t("Chennai"), "Chennai"),
        (CITY, t("chennai"), "Chennai"),
        (COLOURS, t("Red, Blue"), ["Red", "Blue"]),
        (CITY, t("Pune"), "doesn't fit"),
    ],
)
def test_each_choice_case(column, cell, stored):
    if stored == "doesn't fit":
        assert doesnt_fit(cell, column) == "isn't one of the options"
        return
    assert fits(cell, column) == stored


@pytest.mark.technical("a multiple choice cell is split by commas, each part matched; one part not an option doesn't fit")
def test_multiple_choice_parts():
    assert fits(t(" blue ,RED"), COLOURS) == ["Blue", "Red"]
    assert fits(t("Red, Red"), COLOURS) == ["Red"]
    assert doesnt_fit(t("Red, Purple"), COLOURS) == "isn't one of the options"
    assert show_value(["Red", "Blue"], COLOURS, INDIA) == "Red, Blue"


EMAIL, URL, PHONE = ColumnSpec("email"), ColumnSpec("url"), ColumnSpec("phone")


@pytest.mark.scenario("Each email, URL and phone case")
@pytest.mark.parametrize(
    "column, cell, stored, reason",
    [
        (EMAIL, t("a@acme.in"), "a@acme.in", None),
        (EMAIL, t("kovai@"), None, "isn't an email address"),
        (URL, t("https://acme.in"), "https://acme.in", None),
        (URL, t("acme.in"), "https://acme.in", None),
        (PHONE, t("+91 98000 40001"), "+91 98000 40001", None),
        (PHONE, t("044-2345 6789"), "+91 44 2345 6789", None),
        (PHONE, t("9800040001"), "+91 98000 40001", None),
        (PHONE, n(9800040001), "+91 98000 40001", None),
        (PHONE, t("12"), None, "isn't a phone number"),
    ],
)
def test_each_email_url_and_phone_case(column, cell, stored, reason):
    if reason:
        assert doesnt_fit(cell, column) == reason
    else:
        assert fits(cell, column) == stored


@pytest.mark.technical("what reading completed is noted on the value, so the review can count it")
def test_completions_are_noted():
    assert read(t("acme.in"), URL, READ_IN_INDIA).notes == ("https added",)
    assert read(t("https://acme.in"), URL, READ_IN_INDIA).notes == ()
    assert read(t("044-2345 6789"), PHONE, READ_IN_INDIA).notes == ("phone tidied",)
    assert read(t("+91 98000 40001"), PHONE, READ_IN_INDIA).notes == ()
    assert read(t("chennai"), CITY, READ_IN_INDIA).notes == ("spelling merged",)


@pytest.mark.technical("kept as written: links and phones are stored as the file writes them, still checked")
def test_kept_as_written():
    keep = Reading(phone_country="IN", keep_links=True, keep_phones=True)
    assert fits(t("acme.in"), URL, keep) == "acme.in"
    assert fits(t("044-2345 6789"), PHONE, keep) == "044-2345 6789"
    assert doesnt_fit(t("not a link"), URL, keep) == "isn't a web address"
    assert doesnt_fit(t("12"), PHONE, keep) == "isn't a phone number"


@pytest.mark.technical("a phone number in another country, and a number that isn't valid there")
def test_phone_countries():
    sri_lanka = Reading(phone_country="LK")
    assert fits(t("044-2345 6789"), PHONE, sri_lanka) == "+94 44 2345 6789"
    assert fits(t("(044) 2345.6789"), PHONE, READ_IN_INDIA) == "+91 44 2345 6789"
    assert fits(t("+1 (415) 555-0100"), PHONE, READ_IN_INDIA) == "+1 (415) 555-0100"  # + is kept as written
    no_country = Reading(phone_country="")
    assert fits(t("044-2345 6789"), PHONE, no_country) == "044-2345 6789"  # V17: kept as written
    assert read(t("044-2345 6789"), PHONE, no_country).notes == ()
