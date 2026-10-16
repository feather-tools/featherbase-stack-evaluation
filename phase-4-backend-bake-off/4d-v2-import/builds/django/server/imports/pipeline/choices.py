"""What the person chose on the wizard; the client holds it and sends it whole.

Any choice left out takes its default, so Choices() asks for every suggestion.
"""

from __future__ import annotations

from typing import Annotated, Literal

from ninja import Schema
from pydantic import Field, field_validator

from accounts.viewer import valid_time_zone
from tables.values.cells import UNSTORABLE

ColumnTypeName = Literal[
    "text", "long_text", "whole_number", "number", "currency", "percent", "yes_no", "date",
    "date_time", "single_choice", "multiple_choice", "email", "url", "phone", "link",
]


class ColumnChoice(Schema):
    """Overrides for one file column; anything left out keeps its default."""

    position: int  # 1 for the file's first column
    type: ColumnTypeName | None = None
    name: str | None = None
    skip: bool | None = None
    # None: as the cells show; "general": no fixed decimal places
    decimal_places: Annotated[int, Field(ge=0, le=15)] | Literal["general"] | None = None
    currency: Literal["₹", "$", "€", "£", "¥"] | None = None
    time_shown_to: Literal["minute", "second", "millisecond"] | None = None
    time_zone: str | None = None
    keep_spaces: bool | None = None
    date_order: Literal["day/month", "month/day"] | None = None  # how text dates are read
    percent_reading: Literal["percentages", "fractions"] | None = None  # how plain numbers are read
    phone_country: str | None = None  # "" for none: phones without a code are kept as written
    keep_links: bool | None = None
    keep_phones: bool | None = None
    keep_spellings_apart: bool | None = None
    required: bool | None = None
    unique: bool | None = None
    link_to: int | None = None  # the table a Link column links to
    maps_to: int | None = None  # into an existing table: the column this file column goes into
    add: bool | None = None  # into an existing table: added as a new column

    @field_validator("name")
    @classmethod
    def _a_storable_name(cls, value: str | None) -> str | None:
        if value is not None and UNSTORABLE.search(value):
            raise ValueError("a column name can't hold that character")
        return value

    @field_validator("type")
    @classmethod
    def _a_readable_type(cls, value: str | None) -> str | None:
        from tables.values import TYPES

        if value is not None and value not in TYPES:
            raise ValueError(f"{value} columns can't be imported yet")
        return value

    @field_validator("phone_country")
    @classmethod
    def _a_real_country(cls, value: str | None) -> str | None:
        from accounts.viewer import valid_country

        if value and valid_country(value) is None:
            raise ValueError(f"{value} isn't a country")
        return value.upper() if value else value

    @field_validator("time_zone")
    @classmethod
    def _a_real_time_zone(cls, value: str | None) -> str | None:
        if value is not None and valid_time_zone(value) is None:
            raise ValueError(f"{value} isn't a time zone")
        return value


class Choices(Schema):
    sheet: str | None = None
    header_row: int | None = None  # the spreadsheet row number of the header
    no_header: bool = False
    destination: Literal["new", "existing"] | None = None  # None: as suggested
    table_id: int | None = None  # the existing table, when destination is "existing"
    new_table_name: str | None = None
    module_id: int | None = None
    mode: Literal["add", "update", "update_and_add"] | None = None  # into an existing table
    match_column: int | None = None  # the column rows match on (a key or unique column's id)
    key_column: int | None = None  # the file column (position) that is the new table's key
    display_column: int | None = None  # the file column records show as; None: the default
    columns: list[ColumnChoice] = []

    @field_validator("new_table_name")
    @classmethod
    def _a_storable_table_name(cls, value: str | None) -> str | None:
        if value is not None and UNSTORABLE.search(value):
            raise ValueError("a table name can't hold that character")
        return value

    def column(self, position: int) -> ColumnChoice:
        return next((c for c in self.columns if c.position == position), ColumnChoice(position=position))
