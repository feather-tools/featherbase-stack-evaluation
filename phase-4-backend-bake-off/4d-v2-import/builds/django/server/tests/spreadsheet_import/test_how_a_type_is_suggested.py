import datetime as dt

import pytest

from tests import files
from tests.files import Error, Fmt, Formula
from tests.spreadsheet_import.conftest import column

# The spec's table: (type, example column, reason shown).
EXAMPLES = [
    ("yes_no", ["Yes", "No", "Yes"], "Only yes and no values"),
    ("percent", [Fmt(0.125, "0.0%"), Fmt(0.08, "0%"), Fmt(0.1, "0%")], "Percent cells"),
    ("currency", [Fmt(1200, '"₹"#,##0.00'), Fmt(850, '"₹"#,##0.00')], "Currency cells"),
    ("phone", ["+91 98000 40001", "9800040002"], "Phone numbers"),
    ("whole_number", [4, 5, 3], "Whole numbers"),
    ("number", [2.5, 3.75], "Numbers"),
    ("date_time", [Fmt(dt.datetime(2026, 3, 1, 9, 15), "dd/mm/yyyy hh:mm")], "Dates with times"),
    ("date", [Fmt(dt.datetime(2024, 6, 14), "dd/mm/yyyy")], "Dates"),
    ("email", ["a@acme.in"], "Email addresses"),
    ("url", ["acme.in", "https://kovai.in"], "Web addresses"),
    ("multiple_choice", ["Red, Blue", "Blue", "Red, Green"] * 5, "3 different values"),
    ("single_choice", ["Chennai", "Mumbai", "Pune"] * 5, "3 different values"),
    ("text", ["Acme Traders"], "Text"),
]


@pytest.mark.scenario("Each suggested type")
@pytest.mark.parametrize("type_, values, reason", EXAMPLES, ids=[e[0] for e in EXAMPLES])
def test_each_suggested_type(upload, type_, values, reason):
    rows = [["Example", "Other"]] + [[v, f"x{i}"] for i, v in enumerate(values)]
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


def suggested(upload, header, values):
    r = upload("e.xlsx", files.xlsx({"S": [[header, "Other"]] + [[v, f"x{i}"] for i, v in enumerate(values)]}))
    return column(r, header)


@pytest.mark.scenario("A few values don't fit")
def test_a_few_values_dont_fit(upload):
    rating = suggested(upload, "Rating", [(i % 5) + 1 for i in range(38)] + ["n/a", "n/a"])
    assert (rating["type"], rating["type_reason"], rating["fit"]) == ("whole_number", "Whole numbers",
                                                                       "2 of 40 don't fit")


@pytest.mark.scenario("Mostly numbers")
def test_mostly_numbers(upload):
    rating = suggested(upload, "Rating", [(i % 5) + 1 for i in range(17)] + ["n/a", "n/a", "twelve"])
    assert (rating["type"], rating["type_reason"], rating["fit"]) == ("whole_number", "Mostly whole numbers",
                                                                       "3 of 20 don't fit")


@pytest.mark.technical("mostly numbers that aren't whole: Number, \"Mostly numbers\"")
def test_mostly_numbers_with_decimals(upload):
    price = suggested(upload, "Price", [1.5, 2.25, 3.0, 4.75, 5, 6.5, 7, 8.5] + ["n/a", "tbc", "free"])
    assert (price["type"], price["type_reason"]) == ("number", "Mostly numbers")


@pytest.mark.scenario("Only formulas without values")
def test_only_formulas_without_values(upload):
    total = suggested(upload, "Total", [Formula(f"=B{i}*2") for i in range(2, 8)])
    assert (total["type"], total["type_reason"]) == ("text", "No saved values")


@pytest.mark.technical("formulas without values and Excel errors don't count towards a type")
def test_formulas_and_errors_dont_count(upload):
    total = suggested(upload, "Total", [1, 2, 3, 4, 5, 6, 7, 8] + [Formula("=B2*2"), Error("#N/A"), Error("#REF!")])
    assert (total["type"], total["type_reason"]) == ("whole_number", "Whole numbers")


@pytest.mark.scenario("Phone numbers as plain digits")
@pytest.mark.parametrize("values", [["9800040001", "9800040002", "9800040003"], [9800040001, 9800040002, 9800040003]],
                         ids=["text", "numbers"])
def test_phone_numbers_as_plain_digits(upload, values):
    mobile = suggested(upload, "Mobile", values)
    assert (mobile["type"], mobile["type_reason"]) == ("phone", "Phone numbers")
    assert mobile["stored_samples"] == ["+91 98000 40001", "+91 98000 40002", "+91 98000 40003"]


@pytest.mark.technical("dates written with dashes aren't phone numbers, and short digits alone are numbers")
def test_not_phone_numbers(upload):
    assert suggested(upload, "Day", ["2021-02-11", "2021-03-12", "2022-12-01"])["type"] == "date"
    assert suggested(upload, "Pin", [600001, 600002, 600003])["type"] == "whole_number"


@pytest.mark.scenario("One long value")
def test_one_long_value(upload):
    notes = suggested(upload, "Notes", [f"note {i}" for i in range(39)] + ["x" * 300])
    assert (notes["type"], notes["type_reason"]) == ("long_text", "Long or multi-line values")
    assert notes["fit"] == "all 40 fit"


@pytest.mark.technical("a line break makes Long text; a mostly-numbers column keeps its type and the long value doesn't fit")
def test_line_breaks_and_long_numbers(upload):
    address = suggested(upload, "Address", ["12 Main road\nChennai", "4 Park street"])
    assert (address["type"], address["type_reason"]) == ("long_text", "Long or multi-line values")
    qty = suggested(upload, "Qty", list(range(1, 30)) + ["y" * 300])
    assert (qty["type"], qty["bad_count"]) == ("whole_number", 1)


@pytest.mark.scenario("Why a type was suggested")
def test_why_a_type_was_suggested(upload):
    cities = ["Chennai", "Mumbai", "Pune", "Delhi", "Kochi", "Madurai"]
    city = suggested(upload, "City", [cities[i % 6] for i in range(40)])
    assert (city["type"], city["type_reason"]) == ("single_choice", "6 different values")


@pytest.mark.scenario("A type I chose")
def test_a_type_i_chose(upload, review):
    cities = ["Chennai", "Mumbai", "Pune", "Delhi", "Kochi", "Madurai"]
    r = upload("e.xlsx", files.xlsx({"S": [["City", "Other"]] + [[cities[i % 6], f"x{i}"] for i in range(40)]}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "text"}]})
    assert (column(r, "City")["type"], column(r, "City")["type_reason"]) == ("text", "Chosen by you")


@pytest.mark.technical("a choice needs fewer distinct values than a quarter of its rows; names that are all different are Text")
def test_choice_needs_few_values(upload):
    assert suggested(upload, "Name", [f"Supplier {i}" for i in range(40)])["type"] == "text"
    assert suggested(upload, "City", ["Chennai", "chennai", "Pune"] * 4)["type"] == "single_choice"


@pytest.mark.technical("one value reads \"1 different value\"")
def test_one_different_value(upload):
    city = suggested(upload, "City", ["Pune"] * 12)
    assert (city["type"], city["type_reason"]) == ("single_choice", "1 different value")
