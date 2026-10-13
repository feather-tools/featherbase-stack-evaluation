"""Reading .xlsx text exactly (ECMA-376 ST_Xstring escapes).

Excel writes characters XML can't hold, such as a carriage return or a NUL,
as _xHHHH_, and escapes a literal "_x" with _x005F_. openpyxl 3.1 leaves
these undecoded in inline strings and formula results, and in shared strings
deletes every "x005F_", which loses the original text. A value must never
be changed silently, so this module decodes them itself:

- read_string_table: openpyxl's shared-strings reader, with the escapes decoded;
- decode_cell: inline strings and formula string results, decoded.

install() hooks both into openpyxl's reader. It replaces openpyxl internals,
so openpyxl is pinned and tests/spreadsheet/test_xlsx_strings.py pins the
behaviour: if a new openpyxl changes them, those tests fail.
"""

from __future__ import annotations

import re

_ESCAPE = re.compile(r"_x([0-9A-Fa-f]{4})_")


_PAIR = re.compile("[\ud800-\udbff][\udc00-\udfff]")


def unescape(text: str) -> str:
    """Decode _xHHHH_ left to right, so _x005F_x0041_ is the literal "_x0041_".
    An escaped UTF-16 surrogate pair becomes its one character; a lone
    surrogate stays, and the readers refuse it as a character that can't be
    stored."""
    decoded = _ESCAPE.sub(lambda m: chr(int(m.group(1), 16)), text)
    return _PAIR.sub(lambda m: m.group(0).encode("utf-16-le", "surrogatepass").decode("utf-16-le"), decoded)


def read_string_table(xml_source) -> list[str]:
    from openpyxl.cell.text import Text
    from openpyxl.xml.constants import SHEET_MAIN_NS
    from openpyxl.xml.functions import iterparse

    strings = []
    tag = "{%s}si" % SHEET_MAIN_NS
    for _, node in iterparse(xml_source):
        if node.tag == tag:
            strings.append(unescape(Text.from_tree(node).content))
            node.clear()
    return strings


_installed = False


def install() -> None:
    global _installed
    if _installed:
        return
    from openpyxl.reader import excel
    from openpyxl.worksheet import _reader

    excel.read_string_table = read_string_table
    original = _reader.WorkSheetParser.parse_cell

    def parse_cell(self, element):
        data = original(self, element)
        raw_type = element.get("t")
        if raw_type in ("inlineStr", "str") and isinstance(data.get("value"), str):
            data["value"] = unescape(data["value"])
        return data

    _reader.WorkSheetParser.parse_cell = parse_cell
    _installed = True
