"""One key rule (design §2.2).

Key and unique values, and table names, are compared ignoring letter case
and all whitespace. The rule is computed only here, in Python, and stored
beside the value (k_<id> columns, Table.name_key), so the database's unique
indexes and every lookup use exactly this rule and nothing can drift.
"""

from __future__ import annotations

import re

# Every character the rule treats as whitespace.
WHITESPACE = (
    " \t\n\r\x0b\x0c"
    "  "
    "           ​"
    "    　﻿"
)
_WHITESPACE = re.compile("[" + re.escape(WHITESPACE) + "]+")


def normalise_key(value) -> str:
    """The comparable form of a key: case-folded, with all whitespace removed."""
    return _WHITESPACE.sub("", str(value)).casefold()


def display_key(value) -> str:
    """For matching a link on the display column: letter case and the
    whitespace around the value are ignored, inner spaces kept."""
    return _WHITESPACE.sub(" ", str(value)).strip(" ").casefold()
