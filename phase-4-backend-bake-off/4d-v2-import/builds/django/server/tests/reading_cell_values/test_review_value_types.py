"""What the review shows for Percent, text dates, choices, email, URL and
phone columns, and the overrides it offers (task 2.1)."""

import datetime as dt

import pytest

from tests import files
from tests.files import Error, Fmt, Formula
from tests.spreadsheet_import.conftest import column, note


def one_column(header, values):
    return files.xlsx({"Sheet": [[header, "Other"]] + [[v, f"x{i}"] for i, v in enumerate(values)]})


def as_type(type_, **more):
    return {"columns": [{"position": 1, "type": type_, **more}]}


@pytest.mark.scenario("I see how plain numbers were read")
def test_i_see_how_plain_numbers_were_read(upload, review):
    r = upload("d.xlsx", one_column("Discount", [12.5, 10, 7.5]))
    r = review(r["upload_id"], as_type("percent"))
    discount = column(r, "Discount")
    assert note(discount, "percent_reading") == {
        "key": "percent_reading", "text": "Plain numbers read as percentages (12.5 = 12.5%)",
        "action": "Read as fractions"}
    assert discount["samples"] == ["12.5%", "10%", "7.5%"]


@pytest.mark.scenario("I read them as fractions")
def test_i_read_them_as_fractions_on_the_review(upload, review):
    r = upload("d.xlsx", one_column("Discount", [0.125, 0.1]))
    r = review(r["upload_id"], as_type("percent", percent_reading="fractions"))
    discount = column(r, "Discount")
    assert discount["stored_samples"] == ["12.5", "10"]
    assert discount["samples"] == ["12.5%", "10%"]
    assert note(discount, "percent_reading")["action"] == "Read as percentages"


@pytest.mark.technical("percent cells need no note, and give the column its decimal places")
def test_percent_cells(upload, review):
    r = upload("p.xlsx", one_column("Discount", [Fmt(0.125, "0.00%"), Fmt(0.08, "0.00%")]))
    r = review(r["upload_id"], as_type("percent"))
    discount = column(r, "Discount")
    assert (discount["type"], discount["decimal_places"]) == ("percent", 2)
    assert discount["samples"] == ["12.50%", "8.00%"]
    assert note(discount, "percent_reading") is None


TEXT_DATE_CASES = [
    (["11/02/2021", "25/12/2020"], "day/month", "2021-02-11", None),
    (["11/02/2021", "12/25/2020"], "month/day", "2021-11-02", None),
    (["11/02/2021", "03/04/2021"], "day/month", "2021-02-11", None),
    (["11/02/2021", "25/12/2020", "26/12/2020", "12/25/2020"], "day/month", "2021-02-11", "12/25/2020"),
]


@pytest.mark.scenario("Each text-date case")
@pytest.mark.parametrize("dates, order, stored, misfit", TEXT_DATE_CASES)
def test_each_text_date_case(upload, review, dates, order, stored, misfit):
    r = upload("t.xlsx", one_column("Since", dates))  # Siraj's own order is day/month
    r = review(r["upload_id"], as_type("date"))
    since = column(r, "Since")
    assert since["date_order"] == order
    assert since["stored_samples"][0] == stored
    if misfit:
        assert [b["value"] for b in since["bad_values"]] == [misfit]
        assert since["bad_values"][0]["reason"] == "isn't a date in day/month order"
    else:
        assert since["bad_count"] == 0


@pytest.mark.technical("every text date could be either order: my own order is used, month/day when mine is")
def test_ambiguous_text_dates_use_my_order(upload, review, siraj):
    siraj.date_order = "month/day"
    siraj.save()
    r = upload("t.xlsx", one_column("Since", ["11/02/2021", "03/04/2021"]))
    r = review(r["upload_id"], as_type("date"))
    since = column(r, "Since")
    assert (since["date_order"], since["stored_samples"][0]) == ("month/day", "2021-11-02")


@pytest.mark.scenario("I see the order")
def test_i_see_the_order(upload, review):
    r = upload("t.xlsx", one_column("Since", ["11/02/2021", "25/12/2020"]))
    r = review(r["upload_id"], as_type("date"))
    since = column(r, "Since")
    assert since["date_order"] == "day/month"
    assert note(since, "date_order") == {"key": "date_order", "text": "Text dates read as day/month",
                                         "action": "Change"}


@pytest.mark.scenario("I change the order")
def test_i_change_the_order(upload, review):
    r = upload("t.xlsx", one_column("Since", ["11/02/2021", "25/12/2020"]))
    r = review(r["upload_id"], as_type("date", date_order="month/day"))
    since = column(r, "Since")
    assert since["date_order"] == "month/day"
    assert since["stored_samples"][0] == "2021-11-02"
    assert since["bad_values"] == [{"row": 3, "value": "25/12/2020", "reason": "isn't a date in month/day order"}]
    assert note(since, "date_order")["text"] == "Text dates read as month/day"


@pytest.mark.scenario("I'm told about merged spellings")
def test_im_told_about_merged_spellings(upload, review):
    r = upload("c.xlsx", one_column("City", ["Chennai"] * 9 + ["chennai"] * 2))
    r = review(r["upload_id"], as_type("single_choice"))
    city = column(r, "City")
    assert city["type"] == "single_choice"
    assert note(city, "spellings") == {"key": "spellings", "text": "chennai and Chennai merged as Chennai",
                                       "action": "Keep them apart"}
    assert city["options"] == ["Chennai"]
    assert city["stored_samples"] == ["Chennai", "Chennai", "Chennai"]


@pytest.mark.scenario("I keep spellings apart")
def test_i_keep_spellings_apart(upload, review):
    r = upload("c.xlsx", one_column("City", ["Chennai"] * 9 + ["chennai"] * 2))
    r = review(r["upload_id"], as_type("single_choice", keep_spellings_apart=True))
    city = column(r, "City")
    assert city["options"] == ["Chennai", "chennai"]
    assert note(city, "spellings") == {"key": "spellings", "text": "Spellings kept apart", "action": "Merge them"}
    assert city["bad_count"] == 0


@pytest.mark.scenario("I'm told what was completed")
def test_im_told_what_was_completed(upload, review):
    sites = [f"site{i}.in" for i in range(14)] + ["https://kovai.in"] * 6
    phones = ["044-2345 6789"] * 6 + ["+91 98000 40001"] * 14
    rows = [["Website", "Phone"]] + [[s, p] for s, p in zip(sites, phones)]
    r = upload("s.xlsx", files.xlsx({"S": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "url"}, {"position": 2, "type": "phone"}]})
    website, phone = column(r, "Website"), column(r, "Phone")
    assert (website["type"], phone["type"]) == ("url", "phone")
    assert note(website, "links") == {"key": "links", "text": "https:// added to 14 links", "action": "Keep as written"}
    assert note(phone, "phones") == {"key": "phones", "text": "6 phone numbers tidied", "action": "Keep as written"}


@pytest.mark.scenario("I keep links as written")
def test_i_keep_links_as_written(upload, review):
    r = upload("s.xlsx", one_column("Website", ["acme.in", "https://kovai.in"]))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "url", "keep_links": True}]})
    website = column(r, "Website")
    assert website["stored_samples"] == ["acme.in", "https://kovai.in"]
    assert note(website, "links") == {"key": "links", "text": "Links kept as written", "action": "Add https://"}


@pytest.mark.scenario("I see the phone country")
def test_i_see_the_phone_country(upload, review):
    r = upload("p.xlsx", one_column("Phone", ["044-2345 6789", "9800040001", "+91 98000 40001"]))
    r = review(r["upload_id"], as_type("phone"))
    phone = column(r, "Phone")
    assert note(phone, "phone_country") == {"key": "phone_country",
                                            "text": "Phones without a code read as India (+91)", "action": "Change"}


@pytest.mark.scenario("I change the country")
def test_i_change_the_country(upload, review):
    r = upload("p.xlsx", one_column("Phone", ["044-2345 6789", "9800040001"]))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "phone", "phone_country": "LK"}]})
    phone = column(r, "Phone")
    assert phone["stored_samples"][0] == "+94 44 2345 6789"
    assert note(phone, "phone_country")["text"] == "Phones without a code read as Sri Lanka (+94)"


@pytest.mark.scenario("I keep phone numbers as written")
def test_i_keep_phone_numbers_as_written(upload, review):
    r = upload("p.xlsx", one_column("Phone", ["044-2345 6789", "9800040001"]))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "phone", "keep_phones": True}]})
    phone = column(r, "Phone")
    assert phone["stored_samples"] == ["044-2345 6789", "9800040001"]
    assert note(phone, "phones") == {"key": "phones", "text": "Phone numbers kept as written", "action": "Tidy them"}


@pytest.mark.technical("with no country, phones without a code are kept as written, with Change (V17)")
def test_phones_with_no_country(upload, review, siraj):
    siraj.country = ""
    siraj.save()
    r = upload("p.xlsx", one_column("Phone", ["044-2345 6789", "9800040001"]))
    r = review(r["upload_id"], as_type("phone"))
    phone = column(r, "Phone")
    assert phone["stored_samples"] == ["044-2345 6789", "9800040001"]
    assert note(phone, "phone_country") == {
        "key": "phone_country", "text": "Phones without a code kept as written; choose a country to tidy them",
        "action": "Change"}
    assert phone["bad_count"] == 0


@pytest.mark.scenario("Each formula case")
def test_each_formula_case(upload, review):
    values = [Formula("=B2*2", 240), Formula("=B3*2"), Error("#N/A")] + list(range(1, 30))
    r = upload("f.xlsx", one_column("Total", values))
    total = column(r, "Total")
    assert total["type"] == "whole_number"
    assert total["stored_samples"][0] == "240"
    assert [(b["row"], b["reason"]) for b in total["bad_values"]] == [
        (3, "has no saved value"), (4, "is an Excel error")]


@pytest.mark.technical("dates with a locale prefix, elapsed times and 1904 workbooks (design review item 16)")
def test_locale_prefixes_and_elapsed_times(upload, review):
    from tables.values.excel_format import ExcelFormat

    r = upload("d.xlsx", one_column("Day", [Fmt(dt.datetime(2024, 6, 14), "[$-en-IN]dd/mm/yyyy")] * 3))
    day = column(r, "Day")
    assert (day["type"], day["samples"][0], day["date_pattern"]) == ("date", "14/06/2024", "dd/mm/yyyy")
    elapsed = ExcelFormat.of("[h]:mm")
    assert (elapsed.is_date, elapsed.has_elapsed, elapsed.date_pattern) == (True, True, "")
    r = upload("e.xlsx", one_column("Took", [Fmt(1.5, "[h]:mm"), Fmt(0.25, "[h]:mm")]))
    took = column(r, "Took")
    assert (took["type"], took["samples"]) == ("text", ["36:00", "6:00"])
    r = review(r["upload_id"], as_type("date"))
    assert column(r, "Took")["bad_values"][0]["reason"] == "isn't a date"


@pytest.mark.technical("text dates are shown in the order they are read: changing the order changes the display too")
def test_text_dates_are_shown_in_their_order(upload, review):
    r = upload("t.xlsx", one_column("Since", ["11/02/2021", "03/04/2021", "05/06/2021"]))
    since = column(review(r["upload_id"], as_type("date")), "Since")
    assert (since["date_pattern"], since["samples"][0]) == ("dd/mm/yyyy", "11/02/2021")
    since = column(review(r["upload_id"], as_type("date", date_order="month/day")), "Since")
    assert (since["date_pattern"], since["stored_samples"][0], since["samples"][0]) == (
        "mm/dd/yyyy", "2021-11-02", "11/02/2021")
