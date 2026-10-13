import datetime as dt

import pytest

from tests import files
from tests.files import Fmt
from tests.spreadsheet_import.conftest import column

# The spec's table: (type, example column, reason shown). Slice 1 covers these
# rows; slice 2 adds the rest.
EXAMPLES = [
    ("yes_no", ["Yes", "No", "Yes"], "Only yes and no values"),
    ("whole_number", [4, 5, 3], "Whole numbers"),
    ("number", [2.5, 3.75], "Numbers"),
    ("date_time", [Fmt(dt.datetime(2026, 3, 1, 9, 15), "dd/mm/yyyy hh:mm")], "Dates with times"),
    ("date", [Fmt(dt.datetime(2024, 6, 14), "dd/mm/yyyy")], "Dates"),
    ("text", ["Acme Traders"], "Text"),
]


@pytest.mark.scenario("Each suggested type")
@pytest.mark.parametrize("type_, values, reason", EXAMPLES, ids=[e[0] for e in EXAMPLES])
def test_each_suggested_type(upload, type_, values, reason):
    rows = [["Example", "Other"]] + [[v, "x"] for v in values]
    r = upload("e.xlsx", files.xlsx({"S": rows}))
    example = column(r, "Example")
    assert (example["type"], example["type_reason"]) == (type_, reason)


@pytest.mark.technical("a type is suggested when 90% of the non-blank values fit it, else the next type")
def test_the_90_percent_rule(upload):
    nine_whole_one_text = [1, 2, 3, 4, 5, 6, 7, 8, 9, "ten"] + [None] * 5
    eight_whole_two_text = [1, 2, 3, 4, 5, 6, 7, 8, "nine", "ten"]
    r = upload("e.xlsx", files.xlsx({"S": [["A", "B"]] + [[a, b] for a, b in zip(nine_whole_one_text, eight_whole_two_text + [None] * 5)]}))
    assert (column(r, "A")["type"], column(r, "A")["type_reason"]) == ("whole_number", "Whole numbers")
    assert column(r, "B")["type_reason"] != "Whole numbers"


@pytest.mark.scenario("Codes with leading zeros")
def test_codes_with_leading_zeros(upload):
    r = upload("e.xlsx", files.xlsx({"S": [["Code", "Name"], ["00042", "a"], ["00105", "b"], ["00731", "c"]]}))
    code = column(r, "Code")
    assert (code["type"], code["type_reason"]) == ("text", "Text")
    assert code["samples"] == ["00042", "00105", "00731"]


@pytest.mark.technical("numbers formatted 00000 show leading zeros, so they are suggested as Text and keep them")
def test_zero_padded_numbers_are_text(upload):
    rows = [["Code", "Name"]] + [[Fmt(42 + i, "00000"), f"n{i}"] for i in range(40)]
    r = upload("formats.xlsx", files.xlsx({"S": rows}))
    code = column(r, "Code")
    assert (code["type"], code["fit"]) == ("text", "all 40 fit")
    assert code["samples"] == ["00042", "00043", "00044"]
    assert code["stored_samples"] == ["00042", "00043", "00044"]


@pytest.mark.technical("a lone 0, and numbers without leading zeros, are still numbers")
def test_zero_alone_is_a_number(upload):
    r = upload("e.xlsx", files.xlsx({"S": [["N", "M"], ["0", "a"], ["10", "b"], ["205", "c"], [Fmt(7, "0"), "d"]]}))
    assert column(r, "N")["type"] == "whole_number"
