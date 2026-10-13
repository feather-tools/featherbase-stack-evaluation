"""Reading .xlsx text exactly (ECMA-376 ST_Xstring escapes).

Excel writes characters XML can't hold, such as a carriage return or a NUL,
as _xHHHH_, and escapes a literal "_x" with _x005F_. openpyxl 3.1 leaves
these undecoded in inline strings and formula results, and in shared strings
deletes every "x005F_", which loses the original text. A value must never
be changed silently, so this module decodes them itself:

- read_string_table: openpyxl's shared-strings reader, with the escapes decoded;
- decode_cell: inline strings and formula string results, decoded.

install() hooks both into openpyxl's reader, and also keeps Excel's
fictitious 29 February 1900 apart from 28 February (see Fictitious1900Date). It replaces openpyxl internals,
so openpyxl is pinned and tests/spreadsheet/test_xlsx_strings.py pins the
behaviour: if a new openpyxl changes them, those tests fail.
"""

from __future__ import annotations

import re

_ESCAPE = re.compile(r"_x([0-9A-Fa-f]{4})_")


_PAIR = re.compile("[\ud800-\udbff][\udc00-\udfff]")


def _decode(text: str) -> str:
    """_xHHHH_ escapes of one text node, left to right, so _x005F_x0041_ is
    the literal "_x0041_"."""
    return _ESCAPE.sub(lambda m: chr(int(m.group(1), 16)), text)


def _join_pairs(text: str) -> str:
    """An escaped UTF-16 surrogate pair becomes its one character; a lone
    surrogate stays, and the readers refuse it as a character that can't be
    stored."""
    return _PAIR.sub(lambda m: m.group(0).encode("utf-16-le", "surrogatepass").decode("utf-16-le"), text)


def unescape(text: str) -> str:
    """One text node's escapes decoded."""
    return _join_pairs(_decode(text))


def text_of(node) -> str:
    """The text of an <si> or <is> element: each <t> (plain, or in a rich-text
    run <r>) decoded on its own, then joined, so an escape can never be
    formed across two runs. Phonetic runs (<rPh>) aren't part of the text."""
    from openpyxl.xml.constants import SHEET_MAIN_NS

    t_tag, r_tag = "{%s}t" % SHEET_MAIN_NS, "{%s}r" % SHEET_MAIN_NS
    parts = []
    for child in node:
        if child.tag == t_tag:
            parts.append(_decode(child.text or ""))
        elif child.tag == r_tag:
            t = child.find(t_tag)
            parts.append(_decode(t.text or "") if t is not None else "")
    return _join_pairs("".join(parts))


def read_string_table(xml_source) -> list[str]:
    from openpyxl.xml.constants import SHEET_MAIN_NS
    from openpyxl.xml.functions import iterparse

    strings = []
    tag = "{%s}si" % SHEET_MAIN_NS
    for _, node in iterparse(xml_source):
        if node.tag == tag:
            strings.append(text_of(node))
            node.clear()
    return strings


class Fictitious1900Date:
    """Excel's serial 60, 29 February 1900, a day that never existed (Excel
    kept Lotus 1-2-3's leap-year bug). openpyxl turns it into 28 February,
    the same as serial 59; this marker keeps them apart."""

    text = "1900-02-29"


def _catch_serial_60(parser, element, data) -> None:
    from openpyxl.utils.datetime import WINDOWS_EPOCH
    from openpyxl.worksheet import _reader

    if getattr(parser, "epoch", None) != WINDOWS_EPOCH:
        return
    try:
        serial = float(element.findtext(_reader.VALUE_TAG) or "")
    except ValueError:
        return
    if 60 <= serial < 61:
        data["value"] = Fictitious1900Date()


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
        if data.get("data_type") == "d" and raw_type in (None, "n"):
            _catch_serial_60(self, element, data)
            return data
        if data.get("data_type") == "f":
            return data  # the formula itself (the formula pass)
        if raw_type == "str":
            # A formula's text result. An empty saved result (<v></v>) is "",
            # which openpyxl turns into None, the same as no saved value.
            saved = element.findtext(_reader.VALUE_TAG)
            if saved is not None:
                data["value"] = unescape(saved)
            return data
        if not isinstance(data.get("value"), str):
            return data
        if raw_type == "inlineStr":
            inline = element.find(_reader.INLINE_STRING)
            if inline is not None:
                data["value"] = text_of(inline)
        return data

    _reader.WorkSheetParser.parse_cell = parse_cell
    _installed = True
