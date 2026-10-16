"""Phone numbers (reading-cell-values, "Email, URL and Phone").

A number starting with + is kept as written. One without a country code is
rewritten in international form using the reading's country: a number valid
there takes that country's international layout (libphonenumber); one that
isn't is written as "+<code> " and its digits as grouped in the file, with
one leading 0 dropped and dashes, dots and brackets as single spaces. With
no country, it is kept as written (V17).
"""

from __future__ import annotations

import re

import phonenumbers

_ALLOWED = re.compile(r"^\+?[\d\s\-().]+$")
MIN_DIGITS, MAX_DIGITS = 7, 15


def is_phone(text: str) -> bool:
    s = text.strip()
    digits = sum(ch.isdigit() for ch in s)
    return bool(_ALLOWED.match(s)) and MIN_DIGITS <= digits <= MAX_DIGITS


def tidy(text: str, country: str) -> str:
    """The number as it is stored when it isn't kept as written."""
    s = text.strip()
    if s.startswith("+") or not country:
        return s
    try:
        number = phonenumbers.parse(s, country)
        if phonenumbers.is_valid_number(number):
            return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.INTERNATIONAL)
    except phonenumbers.NumberParseException:
        pass
    grouped = re.sub(r"\s+", " ", re.sub(r"[-.()]", " ", s)).strip()
    if grouped.startswith("0"):
        grouped = grouped[1:].lstrip()
    return f"+{phonenumbers.country_code_for_region(country)} {grouped}"


def country_label(country: str) -> str:
    """India (+91)"""
    from babel import Locale

    name = Locale.parse("en").territories.get(country, country)
    return f"{name} (+{phonenumbers.country_code_for_region(country)})"
