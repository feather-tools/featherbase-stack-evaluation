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


KINDS = {
    "suppliers-40": lambda: files.xlsx({"Suppliers": files.suppliers(40)}),
    "suppliers-40-na": _suppliers_with_na,
}


def main() -> None:
    kind, path = sys.argv[1], sys.argv[2]
    with open(path, "wb") as f:
        f.write(KINDS[kind]())


if __name__ == "__main__":
    main()
