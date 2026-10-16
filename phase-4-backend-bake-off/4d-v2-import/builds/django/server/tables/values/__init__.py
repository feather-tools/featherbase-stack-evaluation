"""Reading and showing cell values: the rules of tables/reading-cell-values,
and only here (design §2.1).

    read(cell, column, reading) -> Fits | DoesntFit
    show_value(value, column, viewer) -> str
    settings_for(type, cells, viewer) -> Settings   a new column's format, from its cells
    suggest(cells, viewer) -> Suggestion             a new column's type, with its reason
"""

from tables.values._readers import READERS
from tables.values._settings import Settings, settings_for
from tables.values._show import show_value
from tables.values._spec import ColumnSpec, DoesntFit, Fits, Reading
from tables.values._suggest import Suggestion, suggest
from tables.values.cells import Cell


# The types that can be read, in the order the review offers them.
TYPES = tuple(READERS)


def read(cell: Cell, column: ColumnSpec, reading: Reading) -> Fits | DoesntFit:
    """Read one cell into one column. A blank cell reads as None (a blank
    stays blank; required is a table rule, checked elsewhere)."""
    if cell.is_blank:
        return Fits(None)
    keeps_spaces = column.type == "long_text" or (column.type == "text" and reading.keep_spaces)
    if cell.kind == "text" and not cell.value.strip() and not keeps_spaces:
        return Fits(None)  # only spaces: blank, unless the column keeps spaces
    return READERS[column.type].read(cell, column, reading)


__all__ = [
    "TYPES",
    "Cell", "ColumnSpec", "DoesntFit", "Fits", "Reading", "Settings", "Suggestion", "read",
    "settings_for", "show_value", "suggest",
]
