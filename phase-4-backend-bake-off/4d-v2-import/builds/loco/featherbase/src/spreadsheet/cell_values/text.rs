//! Text and Long text: the cell's text as it is. A number cell going into a
//! Text column stores the text Excel shows (42 formatted 00000 → "00042").
//! Spaces around a Text value are trimmed unless the column keeps them.

use super::{ColumnSpec, ColumnType, Reading, ReadingChoices, Reason, Tidy, Value};
use crate::spreadsheet::workbook::Cell;

/// The longest Text value; longer values need Long text.
pub const TEXT_LIMIT: usize = 255;

#[must_use]
pub fn read(cell: &Cell, column: &ColumnSpec, how: &ReadingChoices) -> Reading {
    let shown = cell.shown();
    if column.kind == ColumnType::LongText {
        return if shown.is_empty() {
            Reading::Blank
        } else {
            Reading::fits(Value::Text(shown))
        };
    }
    let (value, tidy) = if how.keep_spaces {
        (shown, None)
    } else {
        let trimmed = shown.trim();
        if trimmed.len() == shown.len() {
            (shown, None)
        } else {
            (trimmed.to_string(), Some(Tidy::TrimmedSpaces))
        }
    };
    if value.is_empty() {
        return Reading::Blank;
    }
    if value.chars().count() > TEXT_LIMIT {
        return Reading::DoesNotFit(Reason::TooLong);
    }
    Reading::Fits {
        value: Value::Text(value),
        tidy,
    }
}

/// Whether a value would need Long text: too long, or more than one line.
#[must_use]
pub fn needs_long_text(cell: &Cell) -> bool {
    let shown = cell.shown();
    shown.chars().count() > TEXT_LIMIT || shown.contains('\n') || shown.contains('\r')
}
