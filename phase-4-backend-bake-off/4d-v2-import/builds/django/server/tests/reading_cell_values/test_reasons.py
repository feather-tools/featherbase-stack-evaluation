"""Reasons a value doesn't fit (task 2.2): each reason of the value types
so far, in the spec's format, on the row and grouped in the preview. The
key, unique, link and required reasons come with their tasks (3.4, 3.5, 5.6)."""

import io

import pytest

from accounts.viewer import Viewer
from imports import spreadsheet
from imports.pipeline import _plan
from imports.pipeline.choices import Choices
from tables.values import ColumnSpec, DoesntFit, Reading, read
from tables.values.cells import Cell
from tests import files
from tests.files import Error, Fmt, Formula

INDIA = Viewer(time_zone="Asia/Kolkata", date_order="day/month", country="IN")

# (case, the column's type and settings, good values, the bad value, as it is
# written in the file, its reason)
CASES = [
    ("Text too long", {"type": "text"}, ["a"] * 20, "x" * 300, "x" * 300, "is longer than 255 characters"),
    ("Whole number with decimals", {"type": "whole_number"}, list(range(20)), 3.5, "3.5", "has decimals"),
    ("Whole number, not a number", {"type": "whole_number"}, list(range(20)), "n/a", "n/a", "isn't a whole number"),
    ("Number", {"type": "number"}, [1.5] * 20, "twelve", "twelve", "isn't a number"),
    ("Currency with too many decimals", {"type": "currency", "currency": "₹", "decimal_places": 2},
     [Fmt(1200, '"₹"#,##0.00')] * 20, 12.345, "12.345", "has more decimals than ₹ allows"),
    ("Percent", {"type": "percent"}, [Fmt(0.125, "0.0%")] * 20, "n/a", "n/a", "isn't a percentage"),
    ("Date", {"type": "date"}, ["11/02/2021"] * 20, "next week", "next week", "isn't a date"),
    ("A date written as text in the other order", {"type": "date"}, ["25/12/2020"] * 20, "12/25/2020",
     "12/25/2020", "isn't a date in day/month order"),
    ("Yes/No", {"type": "yes_no"}, ["Yes"] * 20, "maybe", "maybe", "isn't yes or no"),
    ("Email", {"type": "email"}, ["a@acme.in"] * 20, "kovai@", "kovai@", "isn't an email address"),
    ("URL", {"type": "url"}, ["acme.in"] * 20, "not a link", "not a link", "isn't a web address"),
    ("Phone", {"type": "phone"}, ["9800040001"] * 20, "12", "12", "isn't a phone number"),
    ("Formula", {"type": "whole_number"}, list(range(20)), Formula("=B2*2"), "=B2*2", "has no saved value"),
    ("Excel error", {"type": "whole_number"}, list(range(20)), Error("#N/A"), "#N/A", "is an Excel error"),
    ("Currency in another currency", {"type": "currency", "currency": "₹"}, [Fmt(5, '"₹"#,##0.00')] * 20,
     Fmt(50, '"$"#,##0.00'), "$50.00", "is in $, not ₹"),
    ("A character that can't be stored", {"type": "text"}, ["a"] * 20, "A\x00B", "A\x00B",
     "has a character that can't be stored"),
]


def plan_of(values, choice):
    data = files.xlsx({"S": [["Value", "Other"]] + [[v, f"x{i}"] for i, v in enumerate(values)]})
    workbook = spreadsheet.open_workbook(io.BytesIO(data), "r.xlsx")
    choices = Choices(columns=[{"position": 1, **choice}])
    return _plan.plan(workbook, "reasons", choices, INDIA, memo=False)


@pytest.mark.scenario("Each reason")
@pytest.mark.parametrize("case, choice, good, bad, written, reason", CASES, ids=[c[0] for c in CASES])
def test_each_reason(case, choice, good, bad, written, reason):
    planned = plan_of(good + [bad], choice)
    row = planned.rows[-1]
    assert [p.text for p in row.problems] == [f"Value: “{written}” {reason}"]
    assert planned.preview.groups == [f"Value: {reason} (1)"]
    assert all(not r.problems for r in planned.rows[:-1])


@pytest.mark.scenario("Each reason")
def test_each_reason_of_a_choice():
    """Choices: a value that isn't an option (it can't arise in a new table,
    whose options come from its values)."""
    result = read(Cell.text("Pune"), ColumnSpec("single_choice", options=("Chennai",)), Reading())
    assert result == DoesntFit("isn't one of the options")


@pytest.mark.technical("a blank cell's problem has no value: \"<column>: <reason>\"")
def test_a_blank_problem_has_no_value():
    from imports.pipeline._check import Problem

    assert Problem("Supplier name", "is blank", "").text == "Supplier name: is blank"
    assert Problem("Rating", "isn't a whole number", "n/a").text == "Rating: “n/a” isn't a whole number"
