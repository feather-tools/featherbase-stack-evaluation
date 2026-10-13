"""A file into rows of cells (design §2.3).

    open_workbook(file, name) -> Workbook     raises Refused with the spec's sentence
    open_upload(upload) -> Workbook           the same, through the upload's parsed cache
    store(upload, workbook)                   fill that cache after a fresh parse
    Workbook.sheets                           [SheetInfo(name, hidden, rows)]
    Workbook.default_sheet                    the spec's choosing rule
    Workbook.rows(sheet)                      [SheetRow(number, cells)], empty rows dropped

Adapters are chosen by the file's content: .xlsx (_xlsx, one streaming pass
over the sheet XML) and .csv (_csv); an old .xls or a password-protected
workbook is refused with the spec's sentence.
The import job never uses the cache: it parses the stored original.
"""

from imports.spreadsheet._cache import open_upload, store
from imports.spreadsheet._workbook import LIMIT_ROWS, SheetInfo, SheetRow, Workbook, empty, open_workbook

__all__ = ["LIMIT_ROWS", "SheetInfo", "SheetRow", "Workbook", "empty", "open_upload", "open_workbook", "store"]
