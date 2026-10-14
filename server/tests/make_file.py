"""Write a test spreadsheet for the browser tests.

    uv run python -m tests.make_file <kind> <path>

Kinds are the files each slice's "Try it" uses; they come from tests/files.py,
so the browser tests and the API tests use the same files.
"""

import sys

from tests import files

def _suppliers_with_na():
    rows = files.suppliers(40)
    rows[17][2] = "n/a"
    return files.xlsx({"Suppliers": rows})


def _arrivals():
    import datetime as dt

    rows = [["Supplier", "Arrived"]] + [
        [f"S{i}", files.Fmt(dt.datetime(2026, 3, 1, 9, 15) + dt.timedelta(hours=i), "dd/mm/yyyy hh:mm")]
        for i in range(5)
    ]
    return files.xlsx({"Arrivals": rows})


def _several_sheets():
    return files.xlsx({"Read me": [["Notes for the buyer"], ["Updated weekly"]],
                       "Suppliers": files.suppliers(10),
                       "Archive": files.suppliers(3)}, hidden=("Archive",))


def _value_types():
    """Slice 2's Try it: percent cells, rupee amounts, text dates, a city
    spelt two ways, web addresses without https:// and local phone numbers."""
    cities = ["Chennai", "Mumbai", "Pune", "Chennai", "chennai"]
    rows = [["Supplier", "Discount", "Amount", "Since", "City", "Website", "Phone"]]
    for i in range(1, 21):
        rows.append([
            f"Supplier {i}",
            files.Fmt([0.125, 0.08, 0.1, 0.05][i % 4], "0.0%"),
            files.Fmt(1200 + 50 * i + 0.5, '"₹"#,##0.00'),
            ["11/02/2021", "25/12/2020", "03/04/2021", "14/06/2019"][i % 4],
            cities[i % 5],
            f"supplier{i}.in" if i % 2 else f"https://supplier{i}.in",
            "044-2345 6789" if i % 3 == 0 else f"98000{40000 + i}",
        ])
    return files.xlsx({"Suppliers": rows})


def _messy_suppliers():
    """Slice 3's Try it: a notes sheet, a title above the header, SUP-007 on
    sheet rows 11 and 23, and a hidden Archive sheet."""
    cities = ["Chennai", "Mumbai", "Pune", "Delhi", "Kochi"]
    rows = [["Supplier list 2026"], [], ["Supplier name", "Code", "City", "Rating"]]
    for i in range(1, 31):
        rows.append([f"Supplier {i}", f"SUP-{i:03}", cities[i % 5], (i % 5) + 1])
    rows[22][1] = "SUP-007"  # sheet row 23 repeats sheet row 10's code
    return files.xlsx({"Read me": [["Notes for the buyer"], ["Updated weekly"]], "Suppliers": rows,
                       "Archive": files.suppliers(3)}, hidden=("Archive",))


def _suppliers_to_fix():
    """Slice 4's Try it: 20 suppliers; Rating "n/a" on sheet rows 5 and 9,
    Quantity 3.5 and 2.5 on rows 7 and 12, no Supplier name on row 15, and a
    City "Pune" among them."""
    cities = ["Chennai", "Mumbai", "Pune", "Delhi"]
    rows = [["Supplier name", "Code", "City", "Rating", "Quantity"]]
    for i in range(1, 21):
        rows.append([f"Supplier {i}", f"SUP-{i:03}", cities[i % 4], (i % 5) + 1, 10 * i])
    rows[4][3] = rows[8][3] = "n/a"
    rows[6][4], rows[11][4] = 3.5, 2.5
    rows[14][0] = None
    return files.xlsx({"Suppliers": rows})


def _many_to_fix():
    """150 suppliers with no Supplier name (to make it required), after one with."""
    rows = [["Supplier name", "Code", "Rating"], ["Supplier 0", "SUP-000", 1]]
    rows += [[None, f"SUP-{i:03}", (i % 5) + 1] for i in range(1, 151)]
    return files.xlsx({"Suppliers": rows})


def _products():
    """Products, keyed by Code: Name, Price and Discount."""
    rows = [["Code", "Name", "Price", "Discount"]]
    rows += [[f"P-{100 + i}", f"Part {i}", 10 * i, 5] for i in range(1, 11)]
    return files.xlsx({"Products": rows})


def _price_list():
    """New prices for P-101 to P-110, P-104's Discount left blank."""
    rows = [["Code", "Name", "Price", "Discount"]]
    rows += [[f"P-{100 + i}", f"Part {i}", 10 * i + 1, None if i == 4 else 5] for i in range(1, 11)]
    return files.xlsx({"Prices": rows})


def _price_list_bad():
    """New prices for P-101 and P-102; P-102's price isn't a number."""
    rows = [["Code", "Name", "Price", "Discount"], ["P-101", "Part 1", 11, 5], ["P-102", "Part 2", "abc", 5]]
    return files.xlsx({"Prices": rows})


def _suppliers_cities():
    rows = [["Supplier name", "Code", "City"]]
    rows += [[f"Supplier {i}", f"SUP-{i:03}", ["Chennai", "Mumbai"][i % 2]] for i in range(1, 21)]
    return files.xlsx({"Suppliers": rows})


def _suppliers_pune():
    rows = [["Supplier name", "Code", "City"]]
    rows += [[f"Supplier {i}", f"SUP-{i:03}", "Pune" if i in (22, 25) else "Chennai"] for i in range(21, 27)]
    return files.xlsx({"Suppliers": rows})


KINDS = {
    "products": _products,
    "price-list": _price_list,
    "price-list-bad": _price_list_bad,
    "suppliers-cities": _suppliers_cities,
    "suppliers-pune": _suppliers_pune,
    "many-to-fix": _many_to_fix,
    "suppliers-to-fix": _suppliers_to_fix,
    "messy-suppliers": _messy_suppliers,
    "value-types": _value_types,
    "several-sheets": _several_sheets,
    "suppliers-150": lambda: files.xlsx({"Suppliers": files.suppliers(150)}),
    "arrivals": _arrivals,
    "suppliers-40": lambda: files.xlsx({"Suppliers": files.suppliers(40)}),
    "suppliers-10000": lambda: files.xlsx({"Suppliers": files.suppliers(10_000)}),
    "suppliers-50000": lambda: files.xlsx({"Suppliers": files.suppliers(50_000)}),
    "suppliers-40-na": _suppliers_with_na,
}


def main() -> None:
    kind, path = sys.argv[1], sys.argv[2]
    with open(path, "wb") as f:
        f.write(KINDS[kind]())


if __name__ == "__main__":
    main()
