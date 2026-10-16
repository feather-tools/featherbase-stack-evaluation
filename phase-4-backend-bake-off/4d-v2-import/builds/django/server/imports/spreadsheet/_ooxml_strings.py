"""Reading .xlsx text exactly (ECMA-376 ST_Xstring escapes).

Excel writes characters XML can't hold, such as a carriage return or a NUL,
as _xHHHH_, and escapes a literal "_x" with _x005F_. Escapes are decoded
inside each text node, then the nodes are joined, so an escape can never be
formed across two rich-text runs; an escaped UTF-16 surrogate pair becomes
its one character.
"""

from __future__ import annotations

import re

from openpyxl.xml.functions import iterparse

MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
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
    run <r>) decoded on its own, then joined. Phonetic runs (<rPh>) aren't
    part of the text."""
    parts = []
    for child in node:
        if child.tag == f"{MAIN}t":
            parts.append(_decode(child.text or ""))
        elif child.tag == f"{MAIN}r":
            t = child.find(f"{MAIN}t")
            parts.append(_decode(t.text or "") if t is not None else "")
    return _join_pairs("".join(parts))


def read_string_table(xml_source, *, max_entries: int, max_characters: int, refuse) -> list[str]:
    """The workbook's shared strings, decoded exactly. Every entry, used or
    not, counts towards the budgets; refuse(kind) is called when one is
    passed. Each <si> is detached once read, so memory stays flat."""
    strings: list[str] = []
    characters = 0
    root = None
    for event, node in iterparse(xml_source, events=("start", "end")):
        if root is None:
            root = node
        if event == "end" and node.tag == f"{MAIN}si":
            text = text_of(node)
            characters += len(text)
            strings.append(text)
            if len(strings) > max_entries:
                refuse("cells")
            if characters > max_characters:
                refuse("text")
            root.clear()  # detach what was read
    return strings
