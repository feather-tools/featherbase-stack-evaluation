"""The choices reading makes for a column, shown on the review and
overridable there (tables/reading-cell-values)."""

import datetime as dt

import pytest

from tests import files
from tests.files import Fmt
from tests.spreadsheet_import.conftest import column, note


def sheet(header, values):
    return files.xlsx({"Sheet": [[header, "Other"]] + [[v, "x"] for v in values]})


@pytest.mark.scenario("I'm told about trimmed spaces")
def test_im_told_about_trimmed_spaces(upload):
    names = [f"  Supplier {i} " for i in range(12)] + [f"Supplier {i}" for i in range(12, 20)]
    r = upload("s.xlsx", files.xlsx({"S": [["Supplier name", "City"]] + [[n, " Pune "] for n in names]}))
    trimmed = note(column(r, "Supplier name"), "spaces")
    assert trimmed == {"key": "spaces", "text": "12 values had spaces around them; trimmed", "action": "Keep them"}


@pytest.mark.scenario("I keep the spaces")
def test_i_keep_the_spaces(upload, review):
    names = [f"  Supplier {i} " for i in range(12)]
    rows = [["Supplier name", "City"]] + [[n, f" Town {i} "] for i, n in enumerate(names)]
    r = upload("s.xlsx", files.xlsx({"S": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "keep_spaces": True}]})
    name = column(r, "Supplier name")
    assert name["samples"][:2] == ["  Supplier 0 ", "  Supplier 1 "]
    assert note(name, "spaces")["text"] == "Spaces around values kept"
    # Other columns are still trimmed.
    city = column(r, "City")
    assert city["samples"][0] == "Town 0"
    assert note(city, "spaces")["text"] == "12 values had spaces around them; trimmed"


@pytest.mark.scenario("The most common format")
def test_the_most_common_format(upload, review):
    values = [Fmt(12.345, "0.00")] * 30 + [Fmt(7, "0")] * 10
    r = upload("n.xlsx", sheet("Weight", values))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "number"}]})
    weight = column(r, "Weight")
    assert weight["decimal_places"] == 2
    assert note(weight, "decimals")["text"] == "2 decimal places, as most cells show"


@pytest.mark.scenario("I change the decimal places")
def test_i_change_the_decimal_places(upload, review):
    values = [Fmt(12.345, "0.00")] * 30 + [Fmt(7, "0")] * 10
    r = upload("n.xlsx", sheet("Weight", values))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "number", "decimal_places": 3}]})
    weight = column(r, "Weight")
    assert weight["samples"][0] == "12.345"
    assert note(weight, "decimals")["text"] == "3 decimal places"


@pytest.mark.scenario("Cells in General format")
def test_cells_in_general_format(upload, review):
    values = [12.5, 1.23e-16, 3] * 10
    r = upload("n.xlsx", sheet("Value", values))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "number"}]})
    value = column(r, "Value")
    assert value["decimal_places"] is None
    assert value["samples"] == ["12.5", "1.23E-16", "3"]
    assert note(value, "decimals")["text"] == "General format, as most cells show"


@pytest.mark.scenario("The most common currency")
def test_the_most_common_currency(upload, review):
    values = [Fmt(100 + i, '"₹"#,##0.00') for i in range(30)] + [Fmt(50, "[$$-409]#,##0.00")] * 2
    r = upload("p.xlsx", sheet("Price", values))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "currency"}]})
    price = column(r, "Price")
    assert price["currency"] == "₹"
    assert note(price, "currency")["text"] == "₹, as most cells show"
    assert price["fit"] == "2 of 32 don't fit"
    assert [b["reason"] for b in price["bad_values"]] == ["is in $, not ₹"] * 2


@pytest.mark.scenario("I change the currency")
def test_i_change_the_currency(upload, review):
    values = [Fmt(100 + i, '"₹"#,##0.00') for i in range(30)] + [Fmt(50, "[$$-409]#,##0.00")] * 2
    r = upload("p.xlsx", sheet("Price", values))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "currency", "currency": "$"}]})
    price = column(r, "Price")
    assert price["fit"] == "30 of 32 don't fit"
    assert {b["reason"] for b in price["bad_values"]} == {"is in ₹, not $"}
    assert note(price, "currency")["text"] == "$"


@pytest.mark.scenario("A column changed to Currency")
def test_a_column_changed_to_currency(upload, review):
    r = upload("p.xlsx", sheet("Amount", [1200, 850.5, 99]))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "currency"}]})
    amount = column(r, "Amount")
    assert (amount["currency"], amount["decimal_places"]) == ("₹", 2)
    assert note(amount, "currency")["text"] == "₹, your country's currency"
    assert amount["samples"] == ["₹1,200.00", "₹850.50", "₹99.00"]
    # Both can be changed.
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "currency", "currency": "$", "decimal_places": 1}]})
    assert column(r, "Amount")["samples"] == ["$1,200.0", "$850.5", "$99.0"]


def _times():
    return [Fmt(dt.datetime(2024, 6, 14, 9, 45, 7, 250000), "dd/mm/yyyy hh:mm")] * 3 + [
        Fmt(dt.datetime(2024, 6, 15, 10, 0, 0), "dd/mm/yyyy hh:mm:ss")
    ]


@pytest.mark.scenario("How precisely times are shown")
def test_how_precisely_times_are_shown(upload, review):
    r = upload("t.xlsx", sheet("Arrived", _times()))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "date_time"}]})
    arrived = column(r, "Arrived")
    assert arrived["time_shown_to"] == "minute"
    assert note(arrived, "time_shown_to") == {
        "key": "time_shown_to", "text": "Shown to the minute, as most cells show", "action": "Change"}


@pytest.mark.scenario("I show seconds")
def test_i_show_seconds(upload, review):
    r = upload("t.xlsx", sheet("Arrived", _times()))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "date_time", "time_shown_to": "second"}]})
    arrived = column(r, "Arrived")
    assert arrived["samples"][0] == "14/06/2024 09:45:07"
    assert note(arrived, "time_shown_to")["text"] == "Shown to the second"


@pytest.mark.scenario("I see my time zone")
def test_i_see_my_time_zone(upload, review):
    r = upload("t.xlsx", sheet("Arrived", _times()))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "date_time"}]})
    assert note(column(r, "Arrived"), "time_zone") == {
        "key": "time_zone", "text": "Times read as India Standard Time", "action": "Change"}


@pytest.mark.scenario("I change the time zone")
def test_i_change_the_time_zone(upload, review):

    r = upload("t.xlsx", sheet("Arrived", [Fmt(dt.datetime(2026, 3, 1, 9, 15), "dd/mm/yyyy hh:mm")]))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "date_time", "time_zone": "UTC"}]})
    assert note(column(r, "Arrived"), "time_zone")["text"] == "Times read as UTC"
    # Stored as 09:15 UTC: the stored value, shown to a viewer in UTC.
    assert column(r, "Arrived")["stored_samples"][0] == "2026-03-01T09:15:00+00:00"


@pytest.mark.scenario("I keep the spaces")
@pytest.mark.django_db(transaction=True, databases=["default", "progress"])
def test_i_keep_the_spaces_when_stored(upload, review, client_for, siraj):
    import json

    from django.db import connections

    from imports.models import Import
    from tests.jobs import run_queued_jobs

    names = [f"  Supplier {i} " for i in range(12)]
    r = upload("s.xlsx", files.xlsx({"S": [["Supplier name", "City"]] + [[n, " Pune "] for n in names]}))
    choices = {"columns": [{"position": 1, "keep_spaces": True}]}
    r = review(r["upload_id"], choices)
    body = {"choices": choices, "snapshot": r["preview"]["snapshot"]}
    started = client_for(siraj).post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body),
                                     content_type="application/json").json()
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    name, city = imp.table.columns.order_by("position")
    with connections["default"].cursor() as c:
        c.execute(f"SELECT c_{name.id}, c_{city.id} FROM t_{imp.table_id} ORDER BY id")
        stored = c.fetchall()
    assert [n for n, _ in stored] == names  # stored with their spaces
    assert {c for _, c in stored} == {"Pune"}  # other columns still trimmed
