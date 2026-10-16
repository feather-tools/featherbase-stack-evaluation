"""Cells as JSON for waiting rows. jsonb can hold neither NUL nor a lone
surrogate, so those (and the escape character itself) are written as the
escape character followed by four hex digits, and read back exactly
(design review item 18)."""

from __future__ import annotations

import re

from tables.values.cells import TEXT, Cell

ESC = ""
_NEEDS_ESCAPE = re.compile("[\x00\ud800-\udfff]")
_ESCAPED = re.compile(ESC + "([0-9a-f]{4})")


def escape(text: str) -> str:
    return _NEEDS_ESCAPE.sub(lambda m: f"{ESC}{ord(m.group()):04x}", text)


def unescape(text: str) -> str:
    return _ESCAPED.sub(lambda m: chr(int(m.group(1), 16)), text)


def to_json(cell: Cell) -> list:
    data = cell.to_json()
    if cell.kind == TEXT or isinstance(data[1], str):
        data[1] = escape(data[1])
    return data


def from_json(data: list) -> Cell:
    data = list(data)
    if isinstance(data[1], str):
        data[1] = unescape(data[1])
    return Cell.from_json(data)


def problem_key(escaped_value: str) -> str:
    """The key a problem is indexed by: the value's key rule, escaped like
    the value (so a NUL can be stored)."""
    from tables.keys import normalise_key

    return escape(normalise_key(unescape(escaped_value))) if escaped_value else ""
