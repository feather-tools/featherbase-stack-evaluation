"""What the person chose on the wizard; the client holds it and sends it whole.

Any choice left out takes its default, so Choices() asks for every suggestion.
"""

from __future__ import annotations

from ninja import Schema


class Choices(Schema):
    sheet: str | None = None
    header_row: int | None = None  # the spreadsheet row number of the header
    no_header: bool = False
    new_table_name: str | None = None
    module_id: int | None = None
