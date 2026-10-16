"""The reasons a value doesn't fit that the app acts on, spelt once
(reading-cell-values, "Reasons a value doesn't fit"), each with a code.
Group fixes and rechecks select problems by code, never by matching text,
so a reworded reason can't silently switch a fix off."""

from __future__ import annotations

HAS_DECIMALS = "has decimals"
NOT_AN_OPTION = "isn't one of the options"
IS_BLANK = "is blank"
ALREADY_EXISTS = "already exists"


def more_decimals_than(currency: str) -> str:
    return f"has more decimals than {currency} allows"


def longer_than(limit: int) -> str:
    return f"is longer than {limit:,} characters"


def also_in_row(row: int) -> str:
    return f"is also in row {row}"


def matches_no_row_in(table: str) -> str:
    return f"matches no row in {table}"


def matches_more_than_one_row_in(table: str) -> str:
    return f"matches more than one row in {table}"


# Codes.
DECIMALS, BLANK, NOT_OPTION, TOO_LONG, REPEATED, EXISTS, NO_LINK = (
    "decimals", "blank", "not_option", "too_long", "repeated", "exists", "no_link")


def code_of(reason: str) -> str:
    """The kind of a reason, for fixes and rechecks; "" for the others."""
    if reason == HAS_DECIMALS or reason.startswith("has more decimals than "):
        return DECIMALS
    if reason == IS_BLANK:
        return BLANK
    if reason == NOT_AN_OPTION:
        return NOT_OPTION
    if reason.startswith("is longer than ") and reason.endswith(" characters"):
        return TOO_LONG
    if reason.startswith("is also in row "):
        return REPEATED
    if reason == ALREADY_EXISTS:
        return EXISTS
    if reason.startswith("matches no row in "):
        return NO_LINK
    return ""
