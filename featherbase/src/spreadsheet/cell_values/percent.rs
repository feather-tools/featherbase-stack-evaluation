//! Percent: an Excel percent cell holding 0.125 is stored as 12.5. A plain
//! number or a text number is read as the percentage itself (12.5 is 12.5%),
//! unless the column is set to "Read as fractions".

use bigdecimal::BigDecimal;

use super::{numbers, Reading, ReadingChoices, Reason, Value};
use crate::spreadsheet::{
    formats::FormatKind,
    workbook::{Cell, Held},
};

fn hundred() -> BigDecimal {
    BigDecimal::from(100)
}

#[must_use]
pub fn read(cell: &Cell, how: &ReadingChoices) -> Reading {
    let value = match &cell.held {
        Held::Number(n) if matches!(cell.format.kind, FormatKind::Percent { .. }) => {
            numbers::round15(*n) * hundred()
        }
        Held::Number(n) => {
            let v = numbers::round15(*n);
            if how.percent_fractions {
                v * hundred()
            } else {
                v
            }
        }
        Held::Text(s) => {
            let t = s.trim();
            if let Some(number) = t.strip_suffix('%') {
                match numbers::parse_text(number) {
                    Some((v, None)) => v,
                    _ => return Reading::DoesNotFit(Reason::NotPercentage),
                }
            } else {
                match numbers::parse_text(t) {
                    Some((v, None)) if how.percent_fractions => v * hundred(),
                    Some((v, None)) => v,
                    _ => return Reading::DoesNotFit(Reason::NotPercentage),
                }
            }
        }
        _ => return Reading::DoesNotFit(Reason::NotPercentage),
    };
    Reading::fits(Value::Decimal(value.normalized()))
}

/// Suggesting Percent: an Excel percent cell (plain numbers suggest Number).
#[must_use]
pub fn looks_like(cell: &Cell) -> bool {
    matches!(cell.held, Held::Number(_)) && matches!(cell.format.kind, FormatKind::Percent { .. })
}

/// A plain number (not a percent cell, not "12.5%"), for the review's note.
#[must_use]
pub fn is_plain_number(cell: &Cell) -> bool {
    match &cell.held {
        Held::Number(_) => !looks_like(cell),
        Held::Text(s) => !s.trim().ends_with('%') && numbers::parse_text(s).is_some(),
        _ => false,
    }
}
