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


KINDS = {
    "several-sheets": _several_sheets,
    "suppliers-150": lambda: files.xlsx({"Suppliers": files.suppliers(150)}),
    "arrivals": _arrivals,
    "suppliers-40": lambda: files.xlsx({"Suppliers": files.suppliers(40)}),
    "suppliers-40-na": _suppliers_with_na,
}


def main() -> None:
    kind, path = sys.argv[1], sys.argv[2]
    with open(path, "wb") as f:
        f.write(KINDS[kind]())


if __name__ == "__main__":
    main()
